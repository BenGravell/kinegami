"""Learn fixed-five-second road-relative proposals from map-matched AV2 training windows."""

import json
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq

from src.corpus.corpus_manifest import AV2_FIRST_FRAME, AV2_FRAMES, WINDOW_STRIDE_S

ROOT = Path("data/terminal")
STARTS = range(0, AV2_FRAMES - 51 + 1, 10 * WINDOW_STRIDE_S)
U = np.linspace(0, 1, 51)
SKEWS = np.linspace(-1, 1, 101)
R = np.exp(SKEWS[:, None])
Z = R * U / (1 + (R - 1) * U)
SHAPES = Z**3 * (10 + Z * (-15 + 6 * Z))


def project(xy, line):
    delta = np.diff(line, axis=0)
    length = np.linalg.norm(delta, axis=1)
    unit = delta / np.maximum(length[:, None], 1e-8)
    diff = xy[:, None] - line[:-1]
    along = np.clip((diff * unit).sum(axis=2), 0, length)
    err = diff - along[..., None] * unit
    i = (err**2).sum(axis=2).argmin(axis=1)
    j = np.arange(len(i))
    s = np.r_[0, length.cumsum()][i] + along[j, i]
    d = (err[j, i] * unit[i, ::-1] * [-1, 1]).sum(axis=1)
    return s, d, unit[i]


def road_windows(raw, tracks):
    """Project prequalified world-frame tracks, without reflecting their headings."""
    lanes = {
        lane["id"]: lane
        for lane in raw["lane_segments"].values()
        if lane["lane_type"] == "VEHICLE" and not lane["is_intersection"]
    }
    if not lanes:
        return
    lines = {
        k: np.array([[p["x"], p["y"]] for p in lane["centerline"]]) for k, lane in lanes.items()
    }
    keys = np.repeat(list(lines), [len(line) for line in lines.values()])
    cloud = np.vstack(list(lines.values()))
    for track_id, positions, velocity in tracks:
        for start in STARTS:
            xy = positions[start : start + 51]
            vel = velocity[start : start + 51]
            if np.linalg.norm(vel[0]) < 5:
                continue
            k = keys[((cloud - xy[0]) ** 2).sum(axis=1).argmin()]
            chain = [k]
            while len(lanes[k]["successors"]) == 1:
                nxt = lanes[k]["successors"][0]
                if (
                    nxt not in lanes
                    or nxt in chain
                    or np.linalg.norm(lines[k][-1] - lines[nxt][0]) > 1
                ):
                    break
                chain.append(nxt)
                k = nxt
            line = np.vstack([lines[c] for c in chain])
            line = line[np.r_[True, np.linalg.norm(np.diff(line, axis=0), axis=1) > 0.01]]
            if len(line) < 2:
                continue
            s, d, tangent = project(xy, line)
            if np.min(np.diff(s)) <= 0 or abs(d[0]) > 0.65 or np.max(abs(d)) > 4.8:
                continue
            forward = (vel * tangent).sum(axis=1)
            lateral = (vel * tangent[:, ::-1] * [-1, 1]).sum(axis=1)
            if (
                min(forward[0], forward[-1]) < 4
                or max(abs(lateral[:3].mean()), abs(lateral[-3:].mean())) > 0.55
            ):
                continue
            shift = d[-1] - d[0]
            skew = 0.0
            if abs(shift) < 0.7 and max(abs(d)) < 1:
                change = 0
            elif 2.6 < abs(shift) < 4.4 and 2.6 < abs(d[-1]) < 4.4:
                side = "left" if shift > 0 else "right"
                neighbor = keys[((cloud - xy[-1]) ** 2).sum(axis=1).argmin()]
                if not any(lanes[c][side + "_neighbor_id"] == neighbor for c in chain):
                    continue
                error = np.mean((SHAPES * shift - (d - d[0])) ** 2, axis=1)
                if np.min(np.diff(d) * np.sign(shift)) < -0.25:
                    continue
                skew = SKEWS[error.argmin()]
                change = 1
            else:
                continue
            dv = forward[-1] - forward[0]
            residual = s[-1] - s[0] - 2.5 * (forward[-1] + forward[0])
            if abs(residual) > 10 or abs(dv) > 15:
                continue
            yield (
                track_id,
                start + AV2_FIRST_FRAME,
                change,
                dv,
                residual,
                skew,
                s - s[0] - 5 * U * forward[0],
                (d - d[0]) * np.sign(shift),
            )


def decode(pairs):
    dv, residual, k = pairs.T[:, :, None]
    # Quintic terminal position and velocity bases, with zero boundary accelerations.
    x = (2.5 * dv + residual) * SHAPES[50] + 5 * dv * U**3 * (-4 + 7 * U - 3 * U**2)
    z = np.exp(k) * U / (1 + np.expm1(k) * U)
    y = 3.4 * z**3 * (10 + z * (-15 + 6 * z))
    return np.concatenate([x, y], axis=1)


def cluster(samples, count):
    # Deterministic farthest-first seeding followed by Lloyd updates.
    # For longitudinal profiles QR preserves all path distances in two coordinates.
    if np.all(samples[:, 2] == 0):
        basis = decode(np.eye(3)[:2])[:, :51]
        features = samples[:, :2] @ np.linalg.qr(basis.T)[1].T
    else:
        features = decode(samples)[:, 51:]

    def distances(center):
        return ((features - center) ** 2).sum(axis=1)

    centers = [features.mean(axis=0)]
    gap = distances(centers[0])
    for _ in range(count - 1):
        centers.append(features[gap.argmax()])
        np.minimum(gap, distances(centers[-1]), out=gap)
    for _ in range(25):
        labels = np.argmin([distances(c) for c in centers], axis=0)
        centers = [features[labels == i].mean(axis=0) for i in range(count)]
    return np.array([samples[labels == i].mean(axis=0) for i in range(count)])


def candidate_positions(speeds, options, change):
    candidates = decode(np.array([[dv, r, k] for dv, r in speeds for k in options]))
    if not change:
        candidates[:, 51:] = 0
    return candidates


def evaluate(actual, speeds, options, change):
    candidates = candidate_positions(speeds, options, change)
    errors = []
    for start in range(0, len(actual), 1024):
        test = actual[start : start + 1024]
        error = (
            ((test[:, None, :] - candidates) ** 2)
            .reshape(len(test), len(candidates), 2, 51)
            .mean(axis=-1)
        )
        errors.append(
            np.sqrt(np.column_stack([error.sum(axis=2).min(axis=1), error[:, :, 1].min(axis=1)]))
        )
    return np.concatenate(errors).mean(axis=0).tolist()


def coverage(actual, candidates, thresholds):
    """Count windows with a single candidate strictly inside the radius at all 51 samples."""
    best = np.full(len(actual), np.inf)
    for candidate in candidates:
        delta = (actual - candidate).reshape(-1, 2, 51)
        peak = np.hypot(delta[:, 0], delta[:, 1]).max(axis=1)
        np.minimum(best, peak, out=best)
    return {
        "windows": len(actual),
        "matches": np.searchsorted(np.sort(best), thresholds).tolist(),
    }


def learn(path, coverage_path=None):
    table = pq.read_table(path)
    # All overlapping tracks and scenarios in the same AV2 source slice stay together.
    holdout = np.array([int(key[:8], 16) % 5 == 0 for key in table["slice_id"].to_pylist()])
    change = table["change"].to_numpy()
    samples = np.column_stack(
        [table[n].to_numpy() for n in ("delta_v", "residual", "skew")]
    ).astype(float)
    train = samples[~holdout]
    speeds = cluster(train * [1, 1, 0], 12)[:, :2].round(3)
    shifts = samples[~holdout & change, 2]
    centers = np.sort(cluster(np.column_stack([0 * shifts, 0 * shifts, shifts]), 3)[:, 2]).round(3)
    lower, upper = np.quantile(shifts, [0.25, 0.75]).round(3)
    skews = np.array([lower, 0.0, upper])
    result = {"longitudinal": speeds.tolist(), "skew": skews.tolist()}
    metrics = {
        "train": len(train),
        "train_shifts": len(shifts),
        "test": int(holdout.sum()),
        "test_shifts": int((holdout & change).sum()),
    }
    test = table.filter(holdout)
    actual = np.column_stack(
        [test[n].combine_chunks().values.to_numpy().reshape(-1, 51) for n in ("along", "across")]
    )
    moving = change[holdout]
    metrics["keeping"] = evaluate(actual[~moving], speeds, [0], False)
    for name, options in [
        ("neutral", [0]),
        ("manual", [-0.5, 0, 0.5]),
        ("centers", centers),
        ("learned", skews),
    ]:
        metrics[name] = evaluate(actual[moving], speeds, options, True)
    if coverage_path is not None:
        thresholds = np.arange(51) / 10
        chart = {
            "thresholds": thresholds.tolist(),
            "keeping": coverage(
                actual[~moving], candidate_positions(speeds, [0], False), thresholds
            ),
            "changing": coverage(
                actual[moving], candidate_positions(speeds, skews, True), thresholds
            ),
        }
        coverage_path.write_text(json.dumps(chart, indent=2) + "\n")
    return result, metrics


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus", type=Path, default=ROOT / "road-windows.parquet")
    parser.add_argument(
        "--output", type=Path, default=Path("web/src/features/planner/terminalStates.json")
    )
    parser.add_argument(
        "--coverage", type=Path, default=Path("web/src/features/rollout/terminalCoverage.json")
    )
    args = parser.parse_args()
    bank, metrics = learn(args.corpus, args.coverage)
    print(json.dumps(metrics, indent=2))
    print(bank)
    pairs = ",\n".join("    " + json.dumps(pair, allow_nan=False) for pair in bank["longitudinal"])
    skew = json.dumps(bank["skew"], allow_nan=False)
    output = args.output
    output.write_text(f'{{\n  "longitudinal": [\n{pairs}\n  ],\n  "skew": {skew}\n}}\n')
