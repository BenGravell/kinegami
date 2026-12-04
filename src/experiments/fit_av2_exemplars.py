"""Cluster normalized XY paths with Faiss and export an observed exemplar per group."""

from __future__ import annotations

import json
from pathlib import Path
from time import perf_counter

import numpy as np

DEFAULT_CLUSTERS = 6
KMEANS_ITERATIONS = 25
KMEANS_RESTARTS = 3
POSITION_SCALE_M = 0.05


def _fit_labels(features, clusters, seed):
    try:
        import faiss  # pyrefly: ignore [missing-import]  # Optional cluster dependency.
    except ImportError as error:
        raise ValueError("Install the cluster extra to fit browse groups") from error
    previous_threads = faiss.omp_get_max_threads()
    faiss.omp_set_num_threads(1)
    try:
        fit = faiss.Kmeans(
            features.shape[1],
            clusters,
            niter=KMEANS_ITERATIONS,
            nredo=KMEANS_RESTARTS,
            seed=seed,
            min_points_per_centroid=1,
            max_points_per_centroid=(len(features) + clusters - 1) // clusters,
        )
        fit.train(features)
        _, labels = fit.assign(features)
        return labels.astype(np.int32)
    finally:
        faiss.omp_set_num_threads(previous_threads)


def _observed_exemplars(features, labels, batch_size):
    """Choose each group's observed member closest to its mean feature vector."""
    grouped = np.argsort(labels, kind="stable")
    sizes = np.bincount(labels)
    picked = []
    offset = 0
    for size in sizes:
        if size == 0:
            raise ValueError("Cluster labels must be contiguous")
        rows = grouped[offset : offset + size]
        offset += size
        batches = [rows[start : start + batch_size] for start in range(0, size, batch_size)]
        centroid = sum(features[batch].sum(axis=0, dtype=np.float64) for batch in batches) / size
        best_distance = np.inf
        best_row = rows[0]
        for batch in batches:
            delta = features[batch] - centroid
            squared = np.einsum("ij,ij->i", delta, delta)
            nearest = squared.argmin()
            if squared[nearest] < best_distance:
                best_distance = squared[nearest]
                best_row = batch[nearest]
        picked.append(best_row)
    return np.asarray(picked, dtype=np.int64), sizes


def fit_store(
    store: Path,
    output: Path,
    *,
    batch_size: int = 4096,
    seed: int = 42,
    clusters: int = DEFAULT_CLUSTERS,
):
    info = json.loads((store / "store.json").read_text())
    count, frames = info["count"], info["frames"]
    if count < 2 or frames < 1 or batch_size < 1:
        raise ValueError("Require at least two nonempty trajectories and a positive batch size")
    if not 1 <= clusters <= count:
        raise ValueError("Cluster count must be between one and the number of trajectories")
    if not 0 <= seed <= np.iinfo(np.int32).max:
        raise ValueError("Seed must be a nonnegative 32-bit integer")
    if (store / "positions.f32").stat().st_size != count * frames * 2 * 4:
        raise ValueError("Position store length mismatch")
    positions = np.memmap(store / "positions.f32", dtype="<f4", mode="r", shape=(count, frames, 2))
    features = positions.reshape(count, frames * 2)
    if not np.isfinite(features).all():
        raise ValueError("Position store contains non-finite samples")

    start = perf_counter()
    labels = _fit_labels(features, clusters, seed)
    print(f"Faiss fit took {perf_counter() - start:.2f}s on {count:,} windows", flush=True)
    if len(np.unique(labels)) != clusters:
        raise ValueError("Faiss returned an empty browse group; request fewer clusters")
    picked, sizes = _observed_exemplars(features, labels, batch_size)
    observed = np.asarray(positions[picked], dtype=np.float32)
    scaled = np.rint(observed / POSITION_SCALE_M)
    if np.max(np.abs(scaled)) > 32767:
        raise ValueError("Observed exemplar exceeds int16 display range")

    output.mkdir(parents=True, exist_ok=True)
    (output / "model.json").write_text(
        json.dumps(
            {
                "feature_kind": "xy",
                "features": observed.reshape(len(picked), -1).tolist(),
                "memberships": labels.tolist(),
            },
            separators=(",", ":"),
        )
        + "\n",
        encoding="utf-8",
    )
    (output / "exemplars.bin").write_bytes(scaled.astype("<i2").tobytes())
    (output / "model-meta.json").write_text(
        json.dumps(
            {
                "dataset": "Argoverse 2 Motion Forecasting",
                "training_windows": count,
                "count": len(picked),
                "frames": frames,
                "feature_kind": "xy",
                "feature_dim": frames * 2,
                "backend": "faiss_kmeans",
                "selection": "observed member nearest each group's mean XY trajectory",
                "cluster_sizes": sizes.tolist(),
                "position_scale_m": POSITION_SCALE_M,
                "kmeans": {
                    "seed": seed,
                    "iterations": KMEANS_ITERATIONS,
                    "restarts": KMEANS_RESTARTS,
                },
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"Selected {len(picked)} observed exemplars for {count:,} windows", flush=True)
    return picked
