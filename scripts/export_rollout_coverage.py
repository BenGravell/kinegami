"""Verify corpus coverage and export a display sample of reference endpoints."""

import argparse
import json
from pathlib import Path

import numpy as np

from src.experiments.rollout_metrics import nearest_rollouts
from src.experiments.search_primitives import sample_windows
from src.primitives import ActionBasis, coefficients_for_size, curvature_at_speed, rollout

ROOT = Path(__file__).resolve().parents[1]
DISPLAY_LIMIT = 2000


def export(corpus, bank):
    windows, rate, _ = sample_windows(
        corpus,
        bank["frames"],
        None,
        bank["seed"],
        consecutive=bank.get("windows_per_trajectory", 1),
    )
    if rate != bank["sample_rate_hz"] or len(windows) != bank["corpus_windows"]:
        raise ValueError("Corpus does not reproduce the bank's fit windows")

    actions = np.stack([window[4] for window in windows])
    speeds = np.array([window[3] for window in windows])
    banks = {size: np.asarray(coefficients_for_size(bank, size)) for size in bank["levels"]}
    basis = ActionBasis.from_record(bank["decoder"], len(bank["coefficient_order"]))
    model = bank["speed_model"]

    def decode(rows, speed):
        return basis.decode(curvature_at_speed(rows, model, speed, bank["decoder"]))

    _, errors, _ = nearest_rollouts(
        banks,
        actions,
        speeds,
        rate,
        decode,
        bank["max_path_error_threshold_m"],
    )
    matches = errors < 1
    bands = np.searchsorted(bank["diagnostic_speed_thresholds_mps"], speeds, side="right")
    for level, covered in zip(banks, matches, strict=True):
        score = bank["coverage_scores"][str(level)]
        if np.count_nonzero(covered) != score["covered"]:
            raise ValueError(f"Replayed coverage disagrees at {level} candidates")
        for band, breakdown in score["by_speed_band"].items():
            members = bands == int(band)
            if members.sum() != breakdown["count"] or np.count_nonzero(covered & members) != (
                breakdown["covered"]
            ):
                raise ValueError(f"Replayed coverage disagrees in speed band {band} at {level}")

    # Window order is already randomized by the build seed.
    display = slice(DISPLAY_LIMIT)
    endpoints = rollout(actions[display], speeds[display], rate)[:, -1]
    return [
        [round(float(x), 2), round(float(y), 2), matched]
        for (x, y), matched in zip(endpoints, matches[:, display].T.tolist(), strict=True)
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus", type=Path, default=ROOT / "data/corpus")
    parser.add_argument("--models", type=Path, default=ROOT / "data/models")
    args = parser.parse_args()
    bank = json.loads((args.models / "continuous-speed-bank.json").read_text())
    windows = export(args.corpus, bank)
    output = args.models / "continuous-speed-coverage.json"
    output.write_text(json.dumps(windows, separators=(",", ":"), allow_nan=False) + "\n")
    print(
        f"Verified {bank['corpus_windows']:,} corpus windows and wrote {len(windows):,} to {output}"
    )


if __name__ == "__main__":
    main()
