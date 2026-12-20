"""Export position error and vehicle-frame jerk for all corpus windows."""

import json
from pathlib import Path

import numpy as np

from src.experiments.search_primitives import sample_windows
from src.primitives import rollout

ROOT = Path(__file__).resolve().parents[1]


def rms_jerk(actions, initial_speed, rate):
    """RMS change per second in longitudinal and lateral acceleration (m/s³)."""
    accel, curvature = actions.transpose(2, 0, 1)
    speed = np.empty_like(accel, dtype=float)
    speed[:, 0] = initial_speed
    for t in range(actions.shape[1] - 1):
        speed[:, t + 1] = np.maximum(0, speed[:, t] + accel[:, t] / rate)
    lateral = speed**2 * curvature
    changes = np.diff(accel, axis=1) ** 2 + np.diff(lateral, axis=1) ** 2
    return rate * np.sqrt(changes.mean(axis=1))


def main():
    bank = json.loads((ROOT / "data/models/continuous-speed-bank.json").read_text())
    windows, rate, _ = sample_windows(
        ROOT / "data/corpus",
        bank["frames"],
        None,
        bank["seed"],
        consecutive=bank["windows_per_trajectory"],
        stride_frames=bank.get("window_stride_frames"),
    )
    if len(windows) != bank["corpus_windows"] or rate != bank["sample_rate_hz"]:
        raise ValueError("Corpus does not reproduce the full window dataset")
    frames = bank["frames"]
    # QR gives the same least-squares polynomial subspaces as the interactive fits.
    x = np.linspace(-1, 1, frames)
    basis, _ = np.linalg.qr(np.polynomial.legendre.legvander(x, 20))
    edges = np.array([0, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1])
    counts = np.zeros((3, len(edges)), dtype=np.int64)
    jerk = np.empty((3, len(windows)))
    for first in range(0, len(windows), 2048):
        batch = windows[first : first + 2048]
        actions = np.stack([w[4] for w in batch]).astype(float)
        speeds = np.array([w[3] for w in batch])
        reference = rollout(actions, speeds, rate)
        for i, terms in enumerate((2, 21, 4)):
            q = basis[:, :terms]
            fitted = np.einsum("tf,nfc->ntc", q, np.einsum("tf,ntc->nfc", q, actions))
            jerk[i, first : first + len(batch)] = rms_jerk(fitted, speeds, rate)
            errors = np.linalg.norm(rollout(fitted, speeds, rate) - reference, axis=-1).mean(
                axis=-1
            )
            counts[i] += np.bincount(
                np.minimum(np.searchsorted(edges, errors, side="right") - 1, len(edges) - 1),
                minlength=len(edges),
            )
    jerk_edges = np.arange(8) * 0.5
    result = {
        "windows": len(windows),
        "edges_m": edges.round(2).tolist(),
        "counts": counts.tolist(),
        "jerk": {
            "edges": jerk_edges.tolist(),
            "counts": [np.histogram(row, np.r_[jerk_edges, np.inf])[0].tolist() for row in jerk],
            "median": np.median(jerk, axis=1).round(4).tolist(),
            "mean": jerk.mean(axis=1).tolist(),
            "smoother_cubic_windows": int((jerk[2] < jerk[1]).sum()),
        },
    }
    (ROOT / "data/models/action-error-histogram.json").write_text(
        json.dumps(result, separators=(",", ":")) + "\n"
    )
    print(f"Exported {len(windows):,} windows; counts: {counts.sum(axis=1)}")


if __name__ == "__main__":
    main()
