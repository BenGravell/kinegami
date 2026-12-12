"""Export shared-bin position-error distributions for all corpus windows."""

import json
from pathlib import Path

import numpy as np

from src.experiments.search_primitives import sample_windows
from src.primitives import rollout

ROOT = Path(__file__).resolve().parents[1]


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
    for first in range(0, len(windows), 2048):
        batch = windows[first : first + 2048]
        actions = np.stack([w[4] for w in batch]).astype(float)
        speeds = np.array([w[3] for w in batch])
        reference = rollout(actions, speeds, rate)
        for i, terms in enumerate((2, 21, 4)):
            q = basis[:, :terms]
            fitted = np.einsum("tf,nfc->ntc", q, np.einsum("tf,ntc->nfc", q, actions))
            errors = np.linalg.norm(rollout(fitted, speeds, rate) - reference, axis=-1).mean(
                axis=-1
            )
            counts[i] += np.bincount(
                np.minimum(np.searchsorted(edges, errors, side="right") - 1, len(edges) - 1),
                minlength=len(edges),
            )
    result = {
        "windows": len(windows),
        "edges_m": edges.round(2).tolist(),
        "counts": counts.tolist(),
    }
    (ROOT / "data/models/action-error-histogram.json").write_text(
        json.dumps(result, separators=(",", ":")) + "\n"
    )
    print(f"Exported {len(windows):,} windows; counts: {counts.sum(axis=1)}")


if __name__ == "__main__":
    main()
