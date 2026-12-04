"""Validate the packed AV2 training ego corpus before publishing it."""

from pathlib import Path

import numpy as np

from .av2_actions import MAX_ACCELERATION
from .columnar import read_catalog, read_table, sample_values
from .corpus_manifest import AV2_FRAMES, AV2_TIME_START_S


def check_corpus(root: Path, *, require_source_velocity: bool = False) -> tuple[int, int]:
    """Validate the corpus and return its trajectory and group counts."""
    catalog = read_catalog(root)
    source = catalog["source"]
    model = catalog["model"]
    frames = catalog["frames"]
    count = catalog["count"]
    if (
        frames != AV2_FRAMES
        or catalog["sampleRate"] != 10
        or catalog["timeStart"] != AV2_TIME_START_S
        or (catalog["actionStart"], catalog["actionEnd"]) != (0, frames)
    ):
        raise ValueError("Expected AV2 trajectories covering 0.5–10.5 s at 10 Hz")
    if not source or (source["split"], source["track_scope"], source["complete_split"]) != (
        "train",
        "av",
        True,
    ):
        raise ValueError("Expected the complete AV2 training split with ego tracks")
    if not model or count <= 0 or model["training_windows"] != count or model["frames"] != frames:
        raise ValueError("The exemplar model does not match the corpus")
    exemplars = np.asarray(catalog["exemplars"]["positions_q"])
    if exemplars.shape != (model["count"], frames, 2):
        raise ValueError("Incorrect exemplar geometry shape")

    has_velocity = catalog["speedSource"] == "observed"
    if require_source_velocity and not has_velocity:
        raise ValueError("Missing AV2 source velocity archive")
    seen = np.zeros(count, dtype=bool)
    offset = 0
    clusters = set()
    for group in catalog["groups"]:
        cluster = group["cluster"]
        path = root / f"group-{cluster}.parquet"
        table = read_table(path)
        size = table.num_rows
        browse = np.asarray(group["browseRows"])
        if (
            cluster in clusters
            or group["start"] != offset
            or size != group["count"]
            or path.stat().st_size != group["byteLength"]
            or not 0 < len(browse) <= size
            or browse[0] < 0
            or browse[-1] >= size
            or np.any(np.diff(browse) <= 0)
        ):
            raise ValueError(f"Invalid Parquet group {cluster}")
        ids = table["trajectory_id"].to_numpy()
        if (
            ids.dtype != np.uint32
            or np.any(ids >= count)
            or len(np.unique(ids)) != size
            or seen[ids].any()
            or np.any(table["cluster"].to_numpy() != cluster)
            or np.any(table["start_time_s"].to_numpy() != AV2_TIME_START_S)
        ):
            raise ValueError(f"Invalid trajectory metadata in group {cluster}")
        actions = sample_values(table, "actions", frames)
        positions = sample_values(table, "positions_q", frames)
        if positions.dtype != np.int16 or len(positions) != size or len(actions) != size:
            raise ValueError(f"Invalid sample shape in group {cluster}")
        if has_velocity:
            velocity = sample_values(table, "velocity_xy_mps", frames)
            if (
                len(velocity) != size
                or not np.isfinite(velocity).all()
                or not np.isfinite(actions).all()
                or np.any(np.abs(actions[..., 0]) > MAX_ACCELERATION)
            ):
                raise ValueError(f"Invalid velocity or actions in group {cluster}")
        seen[ids] = True
        clusters.add(cluster)
        offset += size
    if offset != count or not seen.all():
        raise ValueError("Incomplete Parquet corpus")
    return count, len(clusters)
