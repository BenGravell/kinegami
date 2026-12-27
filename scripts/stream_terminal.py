"""Stream the AV2 training split into resumable road-relative Parquet shards."""

import argparse
import csv
import hashlib
import json
import random
import threading
import time
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from http.client import HTTPException, HTTPSConnection
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from scripts.learn_terminal import road_windows
from src.corpus.av2_actions import infer_av2_motion
from src.corpus.build_corpus import MAX_POSITION_SPEED, RATE
from src.corpus.corpus_manifest import AV2_FIRST_FRAME, AV2_STOP_FRAME
from src.corpus.stream_av2 import BUCKET, PREFIX, read_public

INDEX = "av2_mf_train_scenario_to_slice.csv"
COUNT = 199908
SIZE = 256
ROOT = Path("data/terminal")
CACHE = Path("data/frenet")
LOCAL = threading.local()
COLUMNS = [
    "track_id",
    "object_type",
    "timestep",
    "position_x",
    "position_y",
    "velocity_x",
    "velocity_y",
    "scenario_id",
]
SCHEMA = pa.schema(
    [
        ("scenario_id", pa.string()),
        ("slice_id", pa.string()),
        ("track_id", pa.string()),
        ("start_frame", pa.int16()),
        ("change", pa.bool_()),
        ("delta_v", pa.float32()),
        ("residual", pa.float32()),
        ("skew", pa.float32()),
        ("along", pa.list_(pa.float32(), 51)),
        ("across", pa.list_(pa.float32(), 51)),
    ]
)


def source_index():
    path = CACHE / INDEX
    if not path.exists():
        path.parent.mkdir(exist_ok=True, parents=True)
        payload = read_public(BUCKET + PREFIX + INDEX, timeout=120)
        if len(payload.splitlines()) != COUNT + 1:
            raise ValueError("Incomplete source index")
        path.write_bytes(payload)
    with path.open() as f:
        rows = sorted((r["scenario_id"], r["slice_id"]) for r in csv.DictReader(f))
    if len(rows) != COUNT or len({k for k, _ in rows}) != COUNT:
        raise ValueError("Wrong training split")
    return rows


def fetch(key, name):
    cached = CACHE / name
    if cached.exists():
        return cached.read_bytes()
    for attempt in range(8):
        if getattr(LOCAL, "connection", None) is None:
            LOCAL.connection = HTTPSConnection("argoverse.s3.amazonaws.com", timeout=40)
        try:
            LOCAL.connection.request("GET", f"/{PREFIX}train/{key}/{name}")
            response = LOCAL.connection.getresponse()
            body = response.read()
            if response.status == 200:
                return body
            raise OSError(f"{response.status} for {name}")
        except (OSError, HTTPException):
            LOCAL.connection.close()
            LOCAL.connection = None
            if attempt == 7:
                raise
            time.sleep(min(2**attempt, 20) + random.random())
    raise RuntimeError(f"Exhausted retries for {name}")


def eligible(payload, key):
    table = pq.ParquetFile(pa.BufferReader(payload)).read(columns=COLUMNS, use_threads=False)
    ids, kinds, ticks, x, y, vx, vy, scenario = [c.to_numpy() for c in table.columns]
    if not (scenario == key).all():
        raise ValueError(key)
    keep = np.flatnonzero(
        (ticks >= AV2_FIRST_FRAME)
        & (ticks < AV2_STOP_FRAME)
        & ((ids == "AV") | (kinds == "vehicle") | (kinds == "bus"))
    )
    order = keep[np.lexsort((ticks[keep], ids[keep]))]
    expected = np.arange(AV2_FIRST_FRAME, AV2_STOP_FRAME)
    indices = [
        i
        for i in np.split(order, np.flatnonzero(ids[order][1:] != ids[order][:-1]) + 1)
        if np.array_equal(ticks[i], expected)
    ]
    if not indices:
        return []
    positions = np.stack([x[indices], y[indices]], axis=2)
    velocity = np.stack([vx[indices], vy[indices]], axis=2).astype("f4")
    ok = infer_av2_motion(velocity)[2]
    ok &= np.isfinite(positions).all(axis=(1, 2))
    ok &= (np.linalg.norm(np.diff(positions, axis=1), axis=2) <= MAX_POSITION_SPEED / RATE).all(
        axis=1
    )
    return [(ids[indices[i][0]], positions[i], velocity[i]) for i in np.flatnonzero(ok)]


def scenario(pair):
    key, source = pair
    tracks = eligible(fetch(key, f"scenario_{key}.parquet"), key)
    if not tracks:
        return 0, []
    raw = json.loads(fetch(key, f"log_map_archive_{key}.json"))
    rows = [
        (key, source, track, start, bool(change), dv, r, k, s, d)
        for track, start, change, dv, r, k, s, d in road_windows(raw, tracks)
    ]
    return len(tracks), rows


def shard(args):
    i, pairs, threads = args
    output = ROOT / f"part-{i:04}.parquet"
    digest = hashlib.sha256(json.dumps(pairs).encode()).hexdigest()
    if output.exists():
        meta = pq.read_schema(output).metadata
        if meta[b"index"].decode() != digest:
            raise ValueError(output)
        return json.loads(meta[b"stats"])
    if not hasattr(LOCAL, "pool"):
        LOCAL.pool = ThreadPoolExecutor(threads)
    tracks = 0
    rows = []
    for n, windows in LOCAL.pool.map(scenario, pairs):
        tracks += n
        rows.extend(windows)
    stats = [len(pairs), tracks, len(rows), sum(int(r[4]) for r in rows)]
    table = pa.Table.from_arrays(
        [pa.array([r[j] for r in rows], type=f.type) for j, f in enumerate(SCHEMA)], schema=SCHEMA
    )
    table = table.replace_schema_metadata(
        {
            "index": digest,
            "stats": json.dumps(stats),
            "source": "AV2 Motion Forecasting train, © 2021 Argo AI, LLC, CC BY-NC-SA 4.0",
        }
    )
    tmp = output.with_suffix(".tmp")
    pq.write_table(table, tmp, compression="zstd")
    tmp.replace(output)
    return stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--threads", type=int, default=10)
    parser.add_argument("--shard", type=int, default=0)
    parser.add_argument("--shards", type=int, default=1)
    parser.add_argument("--limit-parts", type=int)
    args = parser.parse_args()
    ROOT.mkdir(exist_ok=True, parents=True)
    rows = source_index()
    jobs = [
        (i, rows[j : j + SIZE], args.threads)
        for i, j in enumerate(range(0, len(rows), SIZE))
        if i % args.shards == args.shard
    ][: args.limit_parts]
    print("Parts", len(jobs), "scenarios / tracks / windows / shifts", flush=True)
    totals = np.zeros(4, dtype=int)
    start = time.monotonic()
    with ProcessPoolExecutor(args.workers) as pool:
        for i, stats in enumerate(pool.map(shard, jobs)):
            totals += stats
            print(i + 1, totals.tolist(), round(time.monotonic() - start, 1), flush=True)


if __name__ == "__main__":
    main()
