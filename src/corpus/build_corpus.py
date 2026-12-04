"""Build feature stores and Parquet corpora from trajectory samples."""

from __future__ import annotations

import csv
import json
import math
import tempfile
import zlib
from collections import defaultdict
from contextlib import ExitStack
from itertools import groupby
from pathlib import Path

import numpy as np

from src.kinematics import _derivative_weights

from .av2_actions import infer_av2_actions, infer_av2_motion
from .corpus_manifest import (
    AV2_FIRST_FRAME,
    AV2_FRAMES,
    AV2_STOP_FRAME,
    AV2_TIME_START_S,
    VELOCITY_BATCH_SIZE,
)

FRAMES = 110
RATE = 10
FRAME_MS = 1000 // RATE
WINDOW_SPAN_MS = (FRAMES - 1) * FRAME_MS
MIN_SPEED = 1.0
MAX_POSITION_SPEED = 70
POSITION_SCALE = 0.05
BATCH_SIZE = VELOCITY_BATCH_SIZE
INDEX_HEADER = ("trajectory_id", "source_file", "track_id", "start_time_s")
SAMPLE_COLUMNS = ("timestamp_ms", "x", "y", "vx", "vy", "psi_rad")
AV2_TIMESTAMPS_MS = list(range(AV2_FIRST_FRAME * FRAME_MS, AV2_STOP_FRAME * FRAME_MS, FRAME_MS))


def _heading(sample):
    return sample[4] if math.isfinite(sample[4]) else math.atan2(sample[3], sample[2])


def _track_windows(samples):
    ordered = sorted(samples, key=lambda row: row[0])
    times = np.array([row[0] for row in ordered], dtype=np.int64)
    if len(times) < 2 or times[-1] - times[0] < WINDOW_SPAN_MS:
        return
    values = np.array([row[1:] for row in ordered], dtype=np.float64)
    steps = np.diff(times)
    dx, dy = np.diff(values[:, :2], axis=0).T
    with np.errstate(divide="ignore", invalid="ignore"):
        speed = np.hypot(dx, dy) / (steps / 1000)
    cuts = (
        np.flatnonzero(
            (steps <= 0) | (steps > 300) | ~np.isfinite(speed) | (speed > MAX_POSITION_SPEED)
        )
        + 1
    )
    for lo, hi in zip(np.r_[0, cuts], np.r_[cuts, len(times)], strict=True):
        if times[hi - 1] - times[lo] < WINDOW_SPAN_MS:
            continue
        if hi - lo == FRAMES and (steps[lo : hi - 1] == FRAME_MS).all():
            yield times[lo] / 1000, values[lo:hi, :4], _heading(values[lo])
            continue
        segment = times[lo:hi]
        for start in range(int(segment[0]), int(segment[-1]) - WINDOW_SPAN_MS + 1, 1000):
            targets = start + FRAME_MS * np.arange(FRAMES)
            right = np.searchsorted(segment, targets).clip(1, len(segment) - 1)
            left = right - 1
            before, after = values[lo + left, :4], values[lo + right, :4]
            alpha = (targets - segment[left]) / (segment[right] - segment[left])
            with np.errstate(invalid="ignore"):
                world = before + alpha[:, None] * (after - before)
            world[alpha == 0] = before[alpha == 0]
            world[alpha == 1] = after[alpha == 1]
            yield start / 1000, world, _heading(values[lo + np.searchsorted(segment, start)])


def _position_motion(positions):
    starts, weights = _derivative_weights(FRAMES, 7, 3, RATE)
    first, second = np.moveaxis(np.asarray(weights), 1, 0)
    data = positions.astype(np.float64)
    offsets = np.asarray(starts)[:, None] + np.arange(7)
    samples = data[:, offsets]
    vx, vy = np.einsum("btja,tj->abt", samples, first)
    ax, ay = np.einsum("btja,tj->abt", samples, second)
    speed = np.hypot(vx, vy)
    eligible = (np.isfinite(speed) & (speed >= MIN_SPEED)).all(axis=1)
    with np.errstate(divide="ignore", invalid="ignore"):
        actions = np.stack(((vx * ax + vy * ay) / speed, (vx * ay - vy * ax) / speed**3), axis=2)
    return speed, actions.astype("<f4"), eligible


def _local_positions(world, headings):
    heading = np.asarray(headings)
    c, s = np.cos(heading)[:, None], np.sin(heading)[:, None]
    dx, dy = (world - world[:, :1]).transpose(2, 0, 1)
    return np.stack((c * dx + s * dy, -s * dx + c * dy), axis=2).astype("<f4")


def _feature_batch(positions, velocity, speed, actions, index):
    features = np.column_stack(
        (
            positions[:, ::2, 0] / 20,
            positions[:, ::2, 1] / 10,
            (speed[:, ::2] / 8).astype("<f4"),
            np.clip(actions[:, ::2, 0], -5, 5) / 3,
            np.clip(actions[:, ::2, 1], -1, 1) / np.float32(0.2),
        )
    ).astype("<f4", copy=False)
    return (
        positions,
        features,
        actions,
        velocity.astype("<f4", copy=False),
        index,
    )


def _normalize(windows, headings, index):
    world = np.asarray(windows)
    positions = _local_positions(world[..., :2], headings)
    positions[positions[:, -1, 1] < 0, :, 1] *= -1
    speed, actions, eligible = _position_motion(positions)
    return _feature_batch(
        positions[eligible],
        world[eligible, :, 2:4],
        speed[eligible],
        actions[eligible],
        [index[i] for i in np.flatnonzero(eligible)],
    )


def normalize_av2_batch(positions, velocity, index):
    """Check cropped source samples before assembling any AV2 features."""
    velocity = np.asarray(velocity, dtype="<f4")
    speed, actions, eligible = infer_av2_motion(velocity)
    positions = np.asarray(positions, dtype=np.float64)
    eligible &= np.isfinite(positions).all(axis=(1, 2))
    with np.errstate(invalid="ignore"):
        steps = np.diff(positions, axis=1)
        eligible &= (np.hypot(steps[..., 0], steps[..., 1]) <= MAX_POSITION_SPEED / RATE).all(
            axis=1
        )
    positions, velocity, speed, actions, index = (
        positions[eligible],
        velocity[eligible],
        speed[eligible],
        actions[eligible],
        [index[i] for i in np.flatnonzero(eligible)],
    )
    # A short initial chord gives the cropped path a heading in its own coordinate frame.
    dx, dy = (positions[:, RATE // 2] - positions[:, 0]).T
    headings = np.arctan2(dy, dx)
    local = _local_positions(positions, headings)
    mirrored = local[:, -1, 1] < 0
    local[mirrored, :, 1] *= -1
    # Reflect the source-frame velocity about the same initial heading so that
    # actions recomputed from the archived vectors retain the reflected curvature.
    c, s = np.cos(2 * headings[mirrored])[:, None], np.sin(2 * headings[mirrored])[:, None]
    vx, vy = velocity[mirrored, :, 0].copy(), velocity[mirrored, :, 1].copy()
    velocity[mirrored, :, 0] = c * vx + s * vy
    velocity[mirrored, :, 1] = s * vx - c * vy
    actions[mirrored, :, 1] *= -1
    return _feature_batch(local, velocity, speed, actions, index)


def _av2_window(samples):
    first, last = AV2_TIMESTAMPS_MS[0], AV2_TIMESTAMPS_MS[-1]
    cropped = sorted((row for row in samples if first <= row[0] <= last), key=lambda row: row[0])
    if [row[0] for row in cropped] == AV2_TIMESTAMPS_MS:
        yield AV2_TIME_START_S, np.asarray(cropped, dtype=np.float64)[:, 1:5], None


def window_batches(scenarios, *, av2=False):
    """Group and resample one scenario at a time, then normalize in batches."""
    windows, headings, index = [], [], []
    track_windows = _av2_window if av2 else _track_windows

    def normalize():
        if av2:
            world = np.asarray(windows)
            return normalize_av2_batch(world[..., :2], world[..., 2:4], index)
        return _normalize(windows, headings, index)

    for source, samples in scenarios:
        tracks = defaultdict(list)
        for track, *sample in samples:
            tracks[track].append(sample)
        for track in sorted(tracks):
            for start, window, heading in track_windows(tracks[track]):
                windows.append(window)
                headings.append(heading)
                index.append((str(source), track, f"{start:.3f}"))
                if len(windows) == BATCH_SIZE:
                    yield normalize()
                    windows, headings, index = [], [], []
    if windows:
        yield normalize()


def _write_json(path, content):
    path.write_text(json.dumps(content, separators=(",", ":")), encoding="utf-8")


def write_feature_store(batches, output, *, av2):
    frames = AV2_FRAMES if av2 else FRAMES
    output.mkdir(parents=True, exist_ok=True)
    count = 0
    with ExitStack() as files:
        positions = files.enter_context((output / "positions.f32").open("wb"))
        features = files.enter_context((output / "features.f32").open("wb"))
        velocity = files.enter_context((output / "velocity.f32").open("wb")) if av2 else None
        index = files.enter_context((output / "index.csv").open("w", encoding="utf-8", newline=""))
        writer = csv.writer(index, lineterminator="\n")
        writer.writerow(INDEX_HEADER)
        for p, f, _, v, rows in batches:
            p.tofile(positions)
            f.tofile(features)
            if velocity is not None:
                v.tofile(velocity)
            writer.writerows((i, *row) for i, row in enumerate(rows, count))
            count += len(rows)
    _write_json(
        output / "store.json",
        dict(
            version=1,
            count=count,
            frames=frames,
            feature_dim=5 * ((frames + 1) // 2),
            sample_rate_hz=RATE,
            min_speed_mps=MIN_SPEED,
            has_source_velocity=av2,
            **({"time_start_s": AV2_TIME_START_S} if av2 else {}),
        ),
    )
    description = "quality-assured AV2" if av2 else "moving"
    print(f"Extracted {count:,} {description} windows to feature store")


def _load_model(path, frames):
    model = json.loads(path.read_text(encoding="utf-8"))
    kind = model.get("feature_kind", "kinematics")
    feats = np.asarray(model["features"], dtype=np.float32)
    dims = {"xy": frames * 2, "kinematics": 5 * ((frames + 1) // 2)}
    if kind not in dims or feats.ndim != 2 or feats.shape[1] != dims[kind] or not len(feats):
        raise ValueError("Model has incompatible exemplar features")
    if not np.isfinite(feats).all():
        raise ValueError("Model exemplar features must be finite")
    return kind, feats, model.get("memberships")


def _assign(features, exemplars, precise, norms, labels):
    unknown = np.flatnonzero(labels == -1)
    if len(unknown):
        scores = norms - 2 * (features[unknown].astype(np.float64) @ precise.T)
        nearest = scores.argmin(axis=1)
        # Recheck close calls using the original float32 accumulation order.
        best = scores[np.arange(len(unknown)), nearest]
        scale = np.einsum("ij,ij->i", features[unknown], features[unknown])[:, None] + norms
        close = scores - best[:, None] <= (4 * features.shape[1] * np.finfo(np.float32).eps) * scale
        for row in np.flatnonzero(close.sum(axis=1) > 1):
            candidates = np.flatnonzero(close[row])
            delta = features[unknown[row]] - exemplars[candidates]
            nearest[row] = candidates[np.cumsum(delta**2, axis=1)[:, -1].argmin()]
        labels[unknown] = nearest
    delta = features - exemplars[labels]
    return np.sqrt(np.cumsum(delta**2, axis=1)[:, -1])


def _group_batches(batches, model, *, av2, memberships=None):
    from .columnar import group_table

    kind, exemplars, _ = model
    precise = exemplars.astype(np.float64)
    norms = np.einsum("ij,ij->i", precise, precise)
    count = 0
    for positions, features, actions, velocity, records in batches:
        if not records:
            continue
        if av2 and velocity is None:
            raise ValueError("Missing AV2 source velocity")
        end = count + len(records)
        if end > 2**32:
            raise ValueError("Trajectory ID exceeds uint32 range")
        clusters = np.full(len(records), -1, dtype=np.int32)
        if memberships is not None:
            clusters[:] = memberships[count:end]
        if kind == "xy":
            features = positions.reshape(len(records), -1)
        distances = _assign(features, exemplars, precise, norms, clusters)
        scaled = positions.astype(np.float64) / POSITION_SCALE
        rounded = np.copysign(np.floor(np.abs(scaled) + 0.5), scaled)
        if not np.isfinite(rounded).all() or np.abs(rounded).max() > 32767:
            raise ValueError("Position exceeds int16 display range")
        quantized = rounded.astype(np.int16)
        rows = [(Path(source).name, track, time) for source, track, time in records]
        order = np.argsort(clusters, kind="stable")
        for selected in np.split(order, np.flatnonzero(np.diff(clusters[order])) + 1):
            cluster = clusters[selected[0]]
            yield int(cluster), group_table(
                cluster,
                count + selected,
                distances[selected],
                quantized[selected],
                actions[selected],
                [rows[i] for i in selected],
                velocity=velocity[selected] if av2 else None,
            )
        count = end


def _manifest(av2):
    return dict(
        frames=AV2_FRAMES if av2 else FRAMES,
        sample_rate_hz=RATE,
        time_start_s=AV2_TIME_START_S if av2 else 0,
        position_scale_m=POSITION_SCALE,
    )


def pack_windows(batches, model_path, output, *, av2, source_metadata=None):
    from .columnar import write_parquet_corpus

    manifest = _manifest(av2)
    model = _load_model(model_path, manifest["frames"])
    write_parquet_corpus(
        output, _group_batches(batches, model, av2=av2), manifest, source_metadata=source_metadata
    )


def _store_array(path, count, record_shape):
    if path.stat().st_size != count * math.prod(record_shape) * 4:
        raise ValueError(f"Invalid feature store length for {path.name}")
    if count == 0:
        return np.empty((0, *record_shape), dtype="<f4")
    return np.memmap(path, mode="r", dtype="<f4", shape=(count, *record_shape))


def _store_batches(store, description, kind):
    count = description["count"]
    frames = description["frames"]
    feature_dim = 5 * ((frames + 1) // 2)
    positions = _store_array(store / "positions.f32", count, (frames, 2))
    features = None
    if kind == "kinematics":
        if description.get("feature_dim") != feature_dim:
            raise ValueError("Feature store has incompatible kinematic dimensions")
        features = _store_array(store / "features.f32", count, (feature_dim,))
    velocity = actions = None
    if description.get("has_source_velocity"):
        velocity = _store_array(store / "velocity.f32", count, (frames, 2))
    elif description.get("has_actions"):
        actions = _store_array(store / "actions.f32", count, (frames, 2))
    with (store / "index.csv").open(encoding="utf-8", newline="") as index:
        reader = csv.DictReader(index)
        for first in range(0, count, BATCH_SIZE):
            last = min(first + BATCH_SIZE, count)
            batch = slice(first, last)
            p = positions[batch]
            rows = []
            for trajectory_id in range(first, last):
                row = next(reader, None)
                if row is None or int(row["trajectory_id"]) != trajectory_id:
                    raise ValueError(
                        "Feature store index is missing a trajectory or is out of order"
                    )
                rows.append(
                    (row["source_file"], row["track_id"], f'{float(row["start_time_s"]):.3f}')
                )
            a = None
            if velocity is not None:
                a = infer_av2_actions(velocity[batch])
            elif actions is not None:
                a = actions[batch]
            elif velocity is None:
                _, a, eligible = _position_motion(p)
                if not eligible.all():
                    raise ValueError("Invalid stored motion")
            yield p, None if features is None else features[batch], a, (
                None if velocity is None else velocity[batch]
            ), rows
        if next(reader, None) is not None:
            raise ValueError("Feature store index count differs from data")


def pack_store(store, model_path, output):
    from .columnar import write_parquet_corpus
    from .corpus_geometry import read_exemplars

    if output.exists():
        raise FileExistsError(output)
    description = json.loads((store / "store.json").read_text(encoding="utf-8"))
    count = description["count"]
    av2 = bool(description.get("has_source_velocity"))
    frames = AV2_FRAMES if av2 else FRAMES
    source_path = store / "source.json"
    source = json.loads(source_path.read_text(encoding="utf-8")) if source_path.is_file() else {}
    if (av2 and description.get("time_start_s", AV2_TIME_START_S) != AV2_TIME_START_S) or (
        not av2 and source.get("dataset") == "Argoverse 2 Motion Forecasting"
    ):
        raise ValueError("Extract an AV2 store on the 0.5–10.5 s quality-assured grid")
    if type(count) is not int or count < 0 or description.get("frames") != frames:
        raise ValueError("Feature store has incompatible dimensions")
    model = _load_model(model_path, frames)
    kind, exemplars, memberships = model
    if memberships is not None and (
        len(memberships) != count
        or any(type(label) is not int or not -1 <= label < len(exemplars) for label in memberships)
    ):
        raise ValueError("Model memberships do not match the feature store")
    meta_path = model_path.with_name("model-meta.json")
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.is_file() else {}
    geometry = read_exemplars(model_path.with_name("exemplars.bin"), meta, frames)
    groups = _group_batches(
        _store_batches(store, description, kind),
        model,
        av2=av2,
        memberships=memberships,
    )
    write_parquet_corpus(
        output,
        groups,
        _manifest(av2),
        source_metadata=lambda: source,
        model=meta,
        exemplars=geometry,
    )


def _csv_samples(rows):
    for row in rows:
        millis, *values = (row[key] for key in SAMPLE_COLUMNS)
        yield row["track_id"], int(millis), *(float(value) for value in values)


def stream_csv(stream):
    """Decode CSV samples grouped by consecutive scenario ID."""
    for scenario, rows in groupby(csv.DictReader(stream), key=lambda row: row["scenario_id"]):
        yield scenario, _csv_samples(rows)


def csv_files(path):
    files = sorted(path.rglob("*.csv")) if path.is_dir() else [path]
    for source in files:
        partitions = min(256, max(1, math.ceil(source.stat().st_size / (16 * 1024 * 1024))))
        with source.open(encoding="utf-8", newline="") as stream:
            reader = csv.DictReader(stream)
            if reader.fieldnames is None:
                raise ValueError(f"Missing CSV header: {source}")
            if partitions == 1:
                yield source, _csv_samples(reader)
                continue
            # Partition large files by track so each stage only retains part of the file.
            with tempfile.TemporaryDirectory() as temporary:
                paths = [Path(temporary) / f"{i}.csv" for i in range(partitions)]
                with ExitStack() as stack:
                    writers = [
                        csv.DictWriter(
                            stack.enter_context(path.open("w", encoding="utf-8", newline="")),
                            fieldnames=reader.fieldnames,
                        )
                        for path in paths
                    ]
                    for writer in writers:
                        writer.writeheader()
                    for row in reader:
                        writers[zlib.crc32(row["track_id"].encode()) % partitions].writerow(row)
                for part in paths:
                    with part.open(encoding="utf-8", newline="") as stream:
                        yield source, _csv_samples(csv.DictReader(stream))


def write_av2_actions(source: Path, output: Path) -> None:
    """Convert packed AV2 velocities to packed action records."""
    records, remainder = divmod(source.stat().st_size, AV2_FRAMES * 2 * 4)
    if not records or remainder:
        raise ValueError("Velocity file has an incomplete trajectory record")
    velocities = _store_array(source, records, (AV2_FRAMES, 2))
    with output.open("xb") as file:
        for first in range(0, records, BATCH_SIZE):
            infer_av2_actions(velocities[first : first + BATCH_SIZE]).tofile(file)
