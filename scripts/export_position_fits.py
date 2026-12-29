"""Build the position comparison charts from the five-second corpus windows."""

import json
from pathlib import Path

import numpy as np

from scripts.export_trajectory_errors import path_jerk, polynomial_basis
from src.experiments.search_primitives import sample_windows
from src.primitives import rollout

ROOT = Path(__file__).resolve().parents[1]
FRAMES = 51
DEGREES = (3, 5, 21)


def main():
    windows, rate, _ = sample_windows(
        ROOT / "data/corpus", FRAMES, None, 42, consecutive=6, stride_frames=10
    )
    time = np.arange(FRAMES) / rate
    basis = polynomial_basis(FRAMES, max(DEGREES) - 1, 2)
    projections = {}
    for degree in DEGREES:
        modes = basis[:, : degree - 1]
        projections[str(degree)] = modes @ modes.T
    edges = [0, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1]
    jerk_edges = [i / 2 for i in range(8)]
    metrics = {
        key: dict(error=0.0, jerk=0.0, counts=np.zeros(8, int), jerkCounts=np.zeros(8, int))
        for key in ("samples", *projections)
    }
    examples = json.loads((ROOT / "data/models/action-primitives.json").read_text())["examples"]
    drive = next(item for item in examples if item["id"] == 52175)
    path = rollout(np.array([drive["actions"]]), np.array([drive["speed"]]), rate)[0]
    example = dict(speed=drive["speed"], actions=drive["actions"], path=path.tolist())
    knots = np.floor(np.linspace(0, FRAMES - 1, 5) + 0.5).astype(int)
    weights = np.array([np.interp(time, time[knots], row) for row in np.eye(5)]).T
    for first in range(0, len(windows), 4096):
        batch = windows[first : first + 4096]
        speeds = np.array([window[3] for window in batch])
        reference = rollout(np.stack([window[4] for window in batch]).astype(float), speeds, rate)
        residual = reference.copy()
        residual[:, :, 0] -= speeds[:, None] * time
        paths = {"samples": weights @ reference[:, knots]}
        for degree, projection in projections.items():
            path = projection @ residual
            path[:, :, 0] += speeds[:, None] * time
            paths[degree] = path
        for key, path in paths.items():
            error = np.linalg.norm(path - reference, axis=-1).mean(axis=-1)
            jerk = path_jerk(path, rate)
            row = metrics[key]
            row["error"] += error.sum()
            row["jerk"] += jerk.sum()
            row["counts"] += np.histogram(error, [*edges, np.inf])[0]
            row["jerkCounts"] += np.histogram(jerk, [*jerk_edges, np.inf])[0]
    summary = {
        key: dict(
            error=row["error"] / len(windows),
            jerk=row["jerk"] / len(windows),
            counts=row["counts"].tolist(),
            jerkCounts=row["jerkCounts"].tolist(),
        )
        for key, row in metrics.items()
    }
    report = dict(
        windows=len(windows),
        rate=rate,
        example=example,
        edges=edges,
        jerkEdges=jerk_edges,
        metrics=summary,
    )
    (ROOT / "data/models/position-fits.json").write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    main()
