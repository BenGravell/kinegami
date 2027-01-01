"""Run from repo root with python -m work.station_study (needs corpus extras)."""

import json
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq

from data.models.trajectory_decoder import U, decode_lateral, decode_station

out = Path(".tools/station-study")
out.mkdir(parents=True, exist_ok=True)
models = json.loads(Path("web/src/features/rollout/dictionaries.json").read_text())
sizes = (12, 24, 48)
B = decode_station(np.eye(2), 0)
V = np.array([U**2 * (3 - 2 * U), 6 * U**2 * (1 - U) ** 2])
t = pq.read_table("data/terminal/road-windows.parquet")
h = np.array([int(k[:8], 16) % 5 == 0 for k in t["slice_id"].to_pylist()])
x = np.column_stack([t[k].to_numpy() for k in ("delta_v", "residual")]).astype(float)
m = t["change"].to_numpy()
s, across_data = [
    t[k].combine_chunks().values.to_numpy().reshape(-1, 51) for k in ("along", "across")
]
tr = x[~h]
# Bin nearly identical samples for faster Lloyd iterations, keeping exact bin means.
_, ids, w = np.unique(
    np.round(tr * 10).astype(int), axis=0, return_inverse=True, return_counts=True
)
ids = ids.ravel()
bins = np.array([np.bincount(ids, a) / w for a in tr.T]).T


def cluster(basis, n):
    z = (bins @ np.linalg.qr(basis.T)[1].T).T.copy()

    def distance(c):
        return (z[0] - c[0]) ** 2 + (z[1] - c[1]) ** 2

    centers = [np.average(z, axis=1, weights=w)]
    gap = distance(centers[0])
    for _ in range(n - 1):
        centers.append(z[:, gap.argmax()])
        np.minimum(gap, distance(centers[-1]), out=gap)
    for _ in range(25):
        labels = np.argmin([distance(c) for c in centers], axis=0)
        counts = np.bincount(labels, w)
        centers = np.array([np.bincount(labels, a * w) / counts for a in z]).T
    return np.array([np.bincount(labels, a * w) / counts for a in bins.T]).T.round(3)


def learn():
    banks = {}
    for n in sizes:
        banks[n] = {
            "published": np.array(
                next(j["longitudinal"] for j in models if len(j["longitudinal"]) == n)
            )
        }
        for name, basis in [
            ("position", B),
            ("standard", np.diag(1 / tr.std(0))),
            ("pv1", np.hstack([B, V])),
            ("pv2", np.hstack([B, 2 * V])),
            ("pv4", np.hstack([B, 4 * V])),
        ]:
            banks[n][name] = cluster(basis, n)
        print("fitted", n, flush=True)
    pool = np.unique(
        np.vstack(
            [a for group in banks.values() for a in group.values()]
            + [np.array(j["longitudinal"]) for j in models]
        ),
        axis=0,
    )
    rng = np.random.default_rng(42)
    rows = rng.choice(np.flatnonzero(~h & ~m), 12000, replace=False)
    along, across = s[rows], across_data[rows] ** 2
    hits = np.array([(((along - y) ** 2 + across).max(1) < 4) for y in (pool @ B).astype("f")])
    joint = hits & (abs(pool[:, 0, None] - x[rows, 0]) < 1)
    # Greedy maximum coverage, then one-for-one swaps.
    for name, mat in [("cover", hits), ("joint", joint), ("blend", np.hstack([hits, joint]))]:
        for n in sizes:
            chosen: list[int] = []
            count = np.zeros(mat.shape[1], dtype=int)
            for i in range(n * 5):
                if i >= n:
                    count -= mat[chosen.pop(0)]
                gains = np.sum(mat & (count == 0), axis=1)
                gains[chosen] = -1
                j = int(gains.argmax())
                count += mat[j]
                chosen.append(j)
            banks[n][name] = pool[chosen]
        print(name, flush=True)
    (out / "banks.json").write_text(json.dumps(banks, default=lambda a: a.tolist()))
    return banks


def evaluate():
    banks = json.loads((out / "banks.json").read_text())
    v, r = x[h].T
    shift = m[h]
    lat = decode_lateral(models[2]["skew"])
    along = s[h]
    across = across_data[h] ** 2
    lateral = (across_data[h][shift, None] - lat) ** 2
    cache = {}

    def error(pair):
        key = tuple(pair)
        if key not in cache:
            delta = (along - (pair @ B).astype("f")) ** 2
            peak = (delta + across).max(1)
            peak[shift] = (delta[shift, None] + lateral).max(2).min(1)
            cache[key] = np.sqrt(peak)
        return cache[key]

    results = []
    for size, group in banks.items():
        for name, bank in group.items():
            p = np.array(bank)
            e = np.array([error(a) for a in p])
            dv = abs(p[:, 0, None] - v)
            best = e.min(0)
            speed = dv[e.argmin(0), np.arange(len(v))]
            joint = ((e < 2) & (dv < 1)).any(0)
            a = np.gradient(p @ V, 0.1, axis=1, edge_order=2)
            jerk = np.gradient(a, 0.1, axis=1, edge_order=2)

            def pct(b):
                return np.round(100 * b.mean(), 2)

            row = dict(
                size=size,
                name=name,
                keep=pct(best[~shift] < 2),
                change=pct(best[shift] < 2),
                joint=pct(joint),
                tight=pct(((e < 2) & (dv < 0.5)).any(0)),
                loose=pct(((e < 2) & (dv < 2)).any(0)),
                tail=pct(joint[abs(r) > 3]),
                brake=pct(joint[v < -4]),
                accel=pct(joint[v > 3]),
                fine=pct(best < 1),
                peak=best.mean(),
                p95=np.percentile(best, 95),
                mae=speed.mean(),
                speed=pct(dv.min(0) < 0.5),
                a90=np.percentile(abs(a).max(1), 90),
                j90=np.percentile(abs(jerk).max(1), 90),
            )
            results.append(row)
            print(
                *[round(float(z), 3) if isinstance(z, np.floating) else z for z in row.values()],
                flush=True,
            )
    (out / "results.json").write_text(json.dumps(results, default=float, indent=2))


if __name__ == "__main__":
    learn()
    evaluate()
