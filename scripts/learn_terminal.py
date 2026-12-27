"""Learn fixed-five-second road-relative proposals from the local AV2 map pilot."""

import json
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq

ROOT = Path("data/frenet")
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


def windows(path):
    key = path.stem.removeprefix("scenario_")
    raw = json.loads((ROOT / f"log_map_archive_{key}.json").read_bytes())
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
    table = pq.read_table(
        path,
        columns=[
            "track_id",
            "object_type",
            "timestep",
            "position_x",
            "position_y",
            "velocity_x",
            "velocity_y",
        ],
    )
    ids, kinds, ticks, x, y, vx, vy = [c.to_numpy() for c in table.columns]
    order = np.lexsort((ticks, ids))
    holdout = int(key[:8], 16) % 5 == 0
    for ix in np.split(order, np.flatnonzero(ids[order][1:] != ids[order][:-1]) + 1):
        if len(ix) < 51 or kinds[ix[0]] != "vehicle":
            continue
        for start in range(0, len(ix) - 50, 10):
            j = ix[start : start + 51]
            if ticks[j[-1]] - ticks[j[0]] != 50 or np.hypot(vx[j[0]], vy[j[0]]) < 5:
                continue
            xy = np.column_stack([x[j], y[j]])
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
            vel = np.column_stack([vx[j], vy[j]])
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
            yield [
                holdout,
                change,
                dv,
                residual,
                skew,
                *list(s - s[0] - 5 * U * forward[0]),
                *list((d - d[0]) * np.sign(shift)),
            ]


def decode(pairs):
    dv, residual, k = pairs.T[:, :, None]
    # Quintic terminal position and velocity bases, with zero boundary accelerations.
    x = (2.5 * dv + residual) * SHAPES[50] + 5 * dv * U**3 * (-4 + 7 * U - 3 * U**2)
    z = np.exp(k) * U / (1 + np.expm1(k) * U)
    y = 3.4 * z**3 * (10 + z * (-15 + 6 * z))
    return np.concatenate([x, y], axis=1)


def cluster(samples, count):
    # Deterministic farthest-first seeding followed by Lloyd updates.
    features = decode(samples)
    centers = [features.mean(axis=0)]
    for _ in range(count - 1):
        gap = np.min([((features - c) ** 2).sum(axis=1) for c in centers], axis=0)
        centers.append(features[gap.argmax()])
    for _ in range(25):
        labels = np.argmin([((features - c) ** 2).sum(axis=1) for c in centers], axis=0)
        centers = [features[labels == i].mean(axis=0) for i in range(count)]
    return np.array([samples[labels == i].mean(axis=0) for i in range(count)])


def learn(rows):
    train = rows[rows[:, 0] == 0]
    speeds = cluster(train[:, 2:5] * [1, 1, 0], 12)[:, :2].round(3)
    shifts = train[train[:, 1] == 1, 4]
    skews = np.sort(cluster(np.column_stack([0 * shifts, 0 * shifts, shifts]), 3)[:, 2]).round(3)
    result = {"longitudinal": speeds.tolist(), "skew": skews.tolist()}
    print("training windows", len(train), "shifts", len(shifts), "skews", skews)
    for change in (0, 1):
        test = rows[(rows[:, 0] == 1) & (rows[:, 1] == change), 5:]
        for options in ([[0], [-0.5, 0, 0.5], skews] if change else [[0]]):
            candidates = decode(np.array([[dv, r, k] for dv, r in speeds for k in options]))
            if not change:
                candidates[:, 51:] = 0
            error = (
                ((test[:, None, :] - candidates) ** 2)
                .reshape(len(test), len(candidates), 2, 51)
                .mean(axis=-1)
            )
            print(
                len(test),
                options,
                "mean best joint and lateral RMS (m)",
                np.sqrt(error.sum(axis=2).min(axis=1)).mean(),
                np.sqrt(error[:, :, 1].min(axis=1)).mean(),
            )
    return result


if __name__ == "__main__":
    import sys

    cache = ROOT / "fixed_skew_windows.npy"
    if "--cached" in sys.argv:
        rows = np.load(cache)
    else:
        files = sorted(ROOT.glob("scenario_*.parquet"))
        if not files:
            raise SystemExit("Local AV2 map pilot required in data/frenet")
        rows = np.array([row for path in files for row in windows(path)])
        np.save(cache, rows)
    bank = learn(rows)
    pairs = ",\n".join("    " + json.dumps(pair, allow_nan=False) for pair in bank["longitudinal"])
    skew = json.dumps(bank["skew"], allow_nan=False)
    output = Path("web/src/features/planner/terminalStates.json")
    output.write_text(f'{{\n  "longitudinal": [\n{pairs}\n  ],\n  "skew": {skew}\n}}\n')
