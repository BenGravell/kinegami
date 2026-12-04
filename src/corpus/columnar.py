"""Write and read the Parquet corpus shared by Python tools and the web viewer."""

from collections import defaultdict
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from .corpus_geometry import (
    footprint_grid,
    grid_cells,
    trace_footprint,
)
from .corpus_manifest import action_frame_range

BROWSE_ROWS = 720
ROW_GROUP_SIZE = 512
STAGING_ROWS = 1024


def read_table(path: Path, columns=None):
    return pq.read_table(path, columns=columns)


def read_catalog(root):
    table = read_table(root / "catalog.parquet")
    if table.num_rows != 1 or table["version"][0].as_py() != 2:
        raise ValueError("Invalid Parquet corpus catalog")
    return table.to_pylist()[0]


def sample_values(table, name, frames):
    return table[name].combine_chunks().flatten().to_numpy().reshape(-1, frames, 2)


def _samples(values, dtype):
    return pa.FixedSizeListArray.from_arrays(
        pa.array(values.ravel(), type=dtype), values.shape[1] * 2
    )


def group_table(cluster, ids, distances, positions, actions, records, *, velocity=None):
    source, track, start = zip(*records, strict=True)
    data = {
        "trajectory_id": pa.array(ids, type=pa.uint32()),
        "cluster": np.full(len(ids), cluster, dtype=np.int32),
        "distance": pa.array(distances, type=pa.float32()),
        "positions_q": _samples(positions, pa.int16()),
        "actions": _samples(actions, pa.float32()),
        "source_file": pa.array(source, type=pa.string()),
        "track_id": pa.array(track, type=pa.string()),
        "start_time_s": pa.array([float(value) for value in start], type=pa.float64()),
    }
    if velocity is not None:
        data["velocity_xy_mps"] = _samples(velocity, pa.float32())
    return pa.table(data)


def _group_writer(path, schema):
    return pq.ParquetWriter(
        path,
        schema,
        compression="zstd",
        use_dictionary=["source_file", "track_id", "cluster"],
        use_byte_stream_split=[
            f"{name}.list.element"
            for name in ("positions_q", "actions", "velocity_xy_mps")
            if name in schema.names
        ],
    )


def _stage(path, batches, frames):
    row_groups = defaultdict(list)
    counts = defaultdict(int)
    bounds = np.array([[32767, 32767], [-32768, -32768]], dtype=np.int16)
    row_group = 0
    with ExitStack() as stack:
        writer = None
        for cluster, table in batches:
            if writer is None:
                writer = stack.enter_context(
                    pq.ParquetWriter(path, table.schema, compression="zstd")
                )
            positions = sample_values(table, "positions_q", frames)
            bounds[0] = np.minimum(bounds[0], positions.min(axis=(0, 1)))
            bounds[1] = np.maximum(bounds[1], positions.max(axis=(0, 1)))
            writer.write_table(table, row_group_size=STAGING_ROWS)
            size = table.num_rows
            counts[cluster] += size
            end = row_group + (size + STAGING_ROWS - 1) // STAGING_ROWS
            row_groups[cluster].extend(range(row_group, end))
            row_group = end
    if not counts:
        raise ValueError("Cannot pack an empty corpus")
    return row_groups, counts, bounds


def _profile(table, row, frames, first_action, end_action):
    sample = table.slice(row, 1)
    actions = sample_values(sample, "actions", frames)[0, first_action:end_action]
    profile = {}
    for i, metric in enumerate(("acceleration", "curvature")):
        values = actions[:, i]
        finite = values[np.isfinite(values)]
        if finite.size:
            profile[metric] = dict(
                mean=float(finite.mean()), min=float(finite.min()), max=float(finite.max())
            )
    if "velocity_xy_mps" in table.column_names:
        velocity = sample_values(sample, "velocity_xy_mps", frames)[0]
        speed = np.hypot(velocity[:, 0], velocity[:, 1])
        if np.isfinite(speed).all():
            profile["speed"] = dict(
                start=float(speed[0]), end=float(speed[-1]), mean=float(speed.mean())
            )
    return profile


def _write_group(
    path,
    staged,
    row_groups,
    group,
    grid,
    origin,
    frames,
    scale,
    action_range,
    exemplar,
):
    size = group["count"]
    take = min(BROWSE_ROWS, size)
    browse = (2 * np.arange(take) + 1) * size // (2 * take)
    group["browseRows"] = browse.tolist()
    previews = []
    position_chunks = []
    offset = 0
    for index in row_groups:
        table = staged.read_row_group(index)
        positions = sample_values(table, "positions_q", frames)
        position_chunks.append(positions)
        cells = grid_cells(positions, scale) - origin
        grid[cells[:, 0], cells[:, 1]] = True

        if exemplar is not None and "exemplarRow" not in group:
            matches = np.flatnonzero(np.all(positions == exemplar, axis=(1, 2)))
            if len(matches):
                row = int(matches[0])
                group["exemplarRow"] = offset + row
                profile = _profile(table, row, frames, *action_range)
                if profile:
                    group["profile"] = profile

        end = offset + table.num_rows
        first, last = browse.searchsorted([offset, end])
        if first < last:
            previews.append(table.take(browse[first:last] - offset))
        offset = end

    positions = np.concatenate(position_chunks)
    position_chunks.clear()
    group["medianPositions_q"] = np.median(positions, axis=0, overwrite_input=True).tolist()

    # Keep the Parquet row groups full across staging batches, including the
    # boundary between the browse sample and the rest of the group.
    pending = pa.concat_tables(previews)
    offset = 0
    with _group_writer(path, staged.schema_arrow) as writer:
        for index in row_groups:
            table = staged.read_row_group(index)
            end = offset + table.num_rows
            first, last = browse.searchsorted([offset, end])
            if first < last:
                keep = np.ones(table.num_rows, dtype=bool)
                keep[browse[first:last] - offset] = False
                table = table.filter(keep)
            pending = pa.concat_tables([pending, table])
            while pending.num_rows >= ROW_GROUP_SIZE:
                writer.write_table(pending.slice(0, ROW_GROUP_SIZE))
                pending = pending.slice(ROW_GROUP_SIZE)
            offset = end
        if pending.num_rows:
            writer.write_table(pending)
    group["byteLength"] = path.stat().st_size


def write_parquet_corpus(
    output, batches, manifest, *, source_metadata=None, model=None, exemplars=None
):
    """Stage typed batches and publish viewer-ordered Parquet groups."""
    if output.exists():
        raise FileExistsError(output)
    frames = manifest["frames"]
    scale = manifest["position_scale_m"]
    action_range = action_frame_range(manifest)
    model = model or {}
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output.parent) as temporary:
        staging = Path(temporary)
        staged_path = staging / "batches.parquet"
        row_groups, counts, bounds = _stage(staged_path, batches, frames)
        source = source_metadata() if source_metadata is not None else {}
        final = staging / "corpus"
        final.mkdir()
        grid, origin = footprint_grid(bounds, scale)
        groups = []
        count = 0
        with pq.ParquetFile(staged_path) as staged:
            for cluster in sorted(counts):
                group = dict(cluster=cluster, start=count, count=counts[cluster])
                exemplar = (
                    exemplars[cluster]
                    if exemplars is not None and 0 <= cluster < len(exemplars)
                    else None
                )
                _write_group(
                    final / f"group-{cluster}.parquet",
                    staged,
                    row_groups[cluster],
                    group,
                    grid,
                    origin,
                    frames,
                    scale,
                    action_range,
                    exemplar,
                )
                groups.append(group)
                count += group["count"]
            has_velocity = "velocity_xy_mps" in staged.schema_arrow.names
        catalog = dict(
            version=2,
            dataset=source.get("dataset", "Indexed trajectories"),
            source=source or None,
            model=model or None,
            trainingWindows=model.get("training_windows"),
            frames=frames,
            sampleRate=manifest["sample_rate_hz"],
            timeStart=manifest.get("time_start_s", 0),
            positionScale=scale,
            count=count,
            speedSource="observed" if has_velocity else "unavailable",
            bounds=bounds.tolist(),
            groups=groups,
            footprint=trace_footprint(grid, origin),
            actionStart=action_range[0],
            actionEnd=action_range[1],
        )
        if exemplars is not None:
            xy = exemplars.reshape(-1, 2)
            catalog["exemplars"] = dict(
                count=len(exemplars),
                bounds=[xy.min(axis=0).tolist(), xy.max(axis=0).tolist()],
                positionScale=model.get("position_scale_m", scale),
                positions_q=exemplars.tolist(),
            )
        pq.write_table(
            pa.Table.from_pylist([catalog]), final / "catalog.parquet", compression="zstd"
        )
        final.rename(output)
    print(f"Wrote {count:,} trajectories in {len(groups)} Parquet groups to {output}")
