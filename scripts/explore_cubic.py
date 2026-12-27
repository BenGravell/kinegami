"""Explore longitudinal cubic proposals on the pinned AV2 corpus. Run from repo root."""

import json
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq


def windows():
    for path in sorted(Path("data/corpus").glob("group-*.parquet")):
        table = pq.read_table(path, columns=["source_file", "velocity_xy_mps"])
        holdout = np.array([int(s[:8], 16) % 5 == 0 for s in table["source_file"].to_pylist()])
        v = table["velocity_xy_mps"].combine_chunks().values.to_numpy().reshape(-1, 101, 2)
        speed = np.linalg.norm(v.astype(float), axis=2)
        for start in (0, 50):
            w = speed[:, start : start + 51]
            distance = np.cumsum((w[:, :-1] + w[:, 1:]) / 20, axis=1)
            yield holdout, w[:, 0], distance - w[:, :1] * np.arange(1, 51) / 10


def fit(train, size):
    # Lloyd iterations in trajectory space, using the two orthogonal coordinates from QR.
    rng = np.random.default_rng(42)
    centers = train[rng.choice(len(train), size, replace=False)]
    for _ in range(50):
        labels = nearest(train, centers)
        centers = np.array([train[labels == i].mean(axis=0) for i in range(size)])
    return centers


def nearest(points, centers):
    distances = np.zeros((len(points), len(centers)))
    for p, c in zip(points.T, centers.T, strict=True):
        distances += (p[:, None] - c) ** 2
    return distances.argmin(axis=1)


def main():
    test, speed, motion = map(np.concatenate, zip(*windows(), strict=True))
    u = np.arange(1, 51) / 50
    # Relative to cruising, s(t) = 2.5 delta_v u² + residual (3u² - 2u³).
    basis = np.stack([2.5 * u**2, 3 * u**2 - 2 * u**3], axis=1)
    q, r = np.linalg.qr(basis)
    coords = motion @ q
    pairs = fit(coords[~test], 12) @ np.linalg.inv(r.T)
    pairs = pairs[pairs[:, 0].argsort()].round(3)
    print("Train / test", (~test).sum(), test.sum(), "pairs", json.dumps(pairs.tolist()))
    v = speed[test, None]
    low, high = np.maximum(0, v - 30), v + 15
    grid = low + (high - low) * np.arange(9) / 8
    limit = np.clip(20, low, high)
    index = np.floor(8 * (limit - low) / (high - low) + 0.5).astype(int)
    np.put_along_axis(grid, index, limit, axis=1)
    actual = motion[test]
    for mode in ("full", "thin", "learned", "hybrid", "control", "targeted", "anchors"):
        errors = np.full(len(v), np.inf)
        proposals = [(s, 0) for s in grid.T] + [(v[:, 0], 0), (0, 0)]
        if mode in ("learned", "hybrid", "targeted"):
            proposals.extend((np.maximum(0, v[:, 0] + dv), d) for dv, d in pairs)
        if mode in ("targeted", "anchors"):
            proposals.extend(
                (s, d) for s in (grid[:, 0], grid[:, 4], limit[:, 0]) for d in (-6, -3, 3, 6)
            )
        elif mode != "learned":
            indices = {"full": range(9), "control": [1, 2, 3, 5, 6, 7]}.get(mode, [2, 4, 6])
            proposals.extend((grid[:, i], d) for i in indices for d in (-6, -3, 3, 6))
        for end, d in proposals:
            dv = np.asarray(end) - v[:, 0]
            a, b = dv / 5 + 6 * d / 25, dv / 5 - 6 * d / 25
            ok = (a >= -6 - 1e-8) & (b >= -6 - 1e-8) & (a <= 3 + 1e-8) & (b <= 3 + 1e-8)
            velocity = v + 5 * a[:, None] * u + 2.5 * (b - a)[:, None] * u**2
            ok &= velocity.min(axis=1) >= -1e-6
            gap = actual - dv[:, None] * basis[:, 0] - d * basis[:, 1]
            errors = np.minimum(errors, np.where(ok, np.sqrt(np.mean(gap**2, axis=1)), np.inf))
        print(
            mode,
            "mean, median, p90, p99 RMS (m)",
            errors.mean(),
            np.quantile(errors, [0.5, 0.9, 0.99]),
        )


if __name__ == "__main__":
    main()
