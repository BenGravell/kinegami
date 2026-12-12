"""Verify corpus coverage and render all reference endpoints as raster images."""

import argparse
import json
import struct
import zlib
from pathlib import Path

import numpy as np

from src.experiments.rollout_metrics import coverage_matches
from src.experiments.search_primitives import sample_windows
from src.primitives import ActionBasis, coefficients_for_size, curvature_at_speed, rollout

ROOT = Path(__file__).resolve().parents[1]
SCALE = 3
WIDTH, HEIGHT = 453 * SCALE, 249 * SCALE


def export(corpus, bank):
    windows, rate, _ = sample_windows(
        corpus,
        bank["frames"],
        None,
        bank["seed"],
        consecutive=bank.get("windows_per_trajectory", 1),
        stride_frames=bank.get("window_stride_frames"),
    )
    if rate != bank["sample_rate_hz"] or len(windows) != bank["corpus_windows"]:
        raise ValueError("Corpus does not reproduce the bank's fit windows")

    actions = np.stack([window[4] for window in windows])
    speeds = np.array([window[3] for window in windows])
    del windows
    banks = {size: np.asarray(coefficients_for_size(bank, size)) for size in bank["levels"]}
    basis = ActionBasis.from_record(bank["decoder"], len(bank["coefficient_order"]))
    model = bank["speed_model"]

    def decode(rows, speed):
        return basis.decode(curvature_at_speed(rows, model, speed, bank["decoder"]))

    references = rollout(actions, speeds, rate)
    matches = coverage_matches(
        banks,
        references,
        speeds,
        rate,
        decode,
        bank["max_path_error_threshold_m"],
    )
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

    return references[:, -1].copy(), matches


def write_png(path, pixels):
    """Write a transparent RGBA PNG without an additional imaging dependency."""

    def chunk(kind, data):
        return (
            struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
        )

    raw = b"".join(b"\0" + row.tobytes() for row in pixels)
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", WIDTH, HEIGHT, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def render(endpoints, matches, path):
    pixels = np.zeros((HEIGHT, WIDTH, 4), dtype=np.uint8)
    cx = np.rint((38 + endpoints[:, 0] * 4.5) * SCALE).astype(int)
    cy = np.rint((169 - endpoints[:, 1] * 4.5) * SCALE).astype(int)
    radius = 1.1 * SCALE
    # Draw misses first so that matches retain the same visual priority as the SVG chart.
    for mask, color in ((~matches, (82, 82, 82, 102)), (matches, (236, 66, 1, 255))):
        x, y = cx[mask], cy[mask]
        for dy in range(-int(radius), int(radius) + 1):
            for dx in range(-int(radius), int(radius) + 1):
                if dx * dx + dy * dy > radius * radius:
                    continue
                xx, yy = x + dx, y + dy
                visible = (xx >= 0) & (xx < WIDTH) & (yy >= 0) & (yy < HEIGHT)
                pixels[yy[visible], xx[visible]] = color
    write_png(path, pixels)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus", type=Path, default=ROOT / "data/corpus")
    parser.add_argument("--models", type=Path, default=ROOT / "data/models")
    args = parser.parse_args()
    bank = json.loads((args.models / "continuous-speed-bank.json").read_text())
    endpoints, matches = export(args.corpus, bank)
    output = ROOT / "web/src/assets/coverage"
    output.mkdir(parents=True, exist_ok=True)
    for level, covered in zip(bank["levels"], matches, strict=True):
        render(endpoints, covered, output / f"{level}.png")
    print(f"Verified and rendered {len(endpoints):,} corpus windows to {output}")


if __name__ == "__main__":
    main()
