"""Stream public Argoverse 2 scenario Parquet files into a feature store or corpus."""

from __future__ import annotations

import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from http.client import IncompleteRead
from pathlib import Path

import pyarrow as pa
import pyarrow.csv as pacsv
import pyarrow.parquet as pq

BUCKET = "https://argoverse.s3.amazonaws.com/"
PREFIX = "datasets/av2/motion-forecasting/"
COLUMNS = [
    "track_id",
    "object_type",
    "timestep",
    "position_x",
    "position_y",
    "heading",
    "velocity_x",
    "velocity_y",
    "scenario_id",
    "city",
]


def read_public(url, *, timeout=60):
    """Retry transient S3/network failures during a long corpus extraction."""
    request = urllib.request.Request(url, headers={"User-Agent": "trajalyzer/0.3"})
    for attempt in range(6):
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return response.read()
        except (OSError, IncompleteRead) as error:
            if isinstance(error, urllib.error.HTTPError) and error.code not in (
                429,
                500,
                502,
                503,
                504,
            ):
                raise
            if attempt == 5:
                raise
            time.sleep(min(2**attempt, 16))
    raise RuntimeError("Exhausted retries while reading public data")


def scenario_keys(split, *, limit=None, start_after=None):
    """List source Parquet objects with S3 continuation; no AWS account needed."""
    prefix = f"{PREFIX}{split}/"
    token = None
    yielded = 0
    while True:
        query = {"list-type": "2", "prefix": prefix, "max-keys": "1000"}
        if token:
            query["continuation-token"] = token
        if start_after and not token:
            query["start-after"] = start_after
        tree = ET.fromstring(read_public(BUCKET + "?" + urllib.parse.urlencode(query)))
        for item in tree.findall("{*}Contents"):
            key = item.findtext("{*}Key")
            if key and Path(key).name.startswith("scenario_") and key.endswith(".parquet"):
                yield key
                yielded += 1
                if limit is not None and yielded >= limit:
                    return
        if tree.findtext("{*}IsTruncated") != "true":
            return
        token = tree.findtext("{*}NextContinuationToken")
        if not token:
            raise ValueError("Truncated S3 listing lacks continuation token")


def fetch_scenario(key, tracks):
    payload = read_public(BUCKET + key)
    table = pq.read_table(pa.BufferReader(payload), columns=COLUMNS)
    rows = table.to_pydict()
    scenario_id = rows["scenario_id"][0]
    if not all(value == scenario_id for value in rows["scenario_id"]):
        raise ValueError(f"Mixed scenario IDs in {key}")
    selected = []
    for i, track in enumerate(rows["track_id"]):
        if tracks == "av" and track != "AV":
            continue
        if (
            tracks == "vehicles"
            and track != "AV"
            and rows["object_type"][i]
            not in (
                "vehicle",
                "bus",
            )
        ):
            continue
        selected.append(
            (
                track,
                int(rows["timestep"][i]) * 100,
                rows["position_x"][i],
                rows["position_y"][i],
                value_or_nan(rows["velocity_x"][i]),
                value_or_nan(rows["velocity_y"][i]),
                value_or_nan(rows["heading"][i]),
            )
        )
    return key, rows["city"][0], scenario_id, selected


def value_or_nan(value):
    return float("nan") if value is None else value


def stream_scenarios(keys, *, tracks, workers):
    """Ordered, bounded prefetch keeps adjacent scenario rows together."""
    keys = iter(keys)
    pending = deque()
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for _ in range(workers * 2):
            key = next(keys, None)
            if key is None:
                break
            pending.append(pool.submit(fetch_scenario, key, tracks))
        while pending:
            yield pending.popleft().result()
            key = next(keys, None)
            if key is not None:
                pending.append(pool.submit(fetch_scenario, key, tracks))


def write_scenario_slice_map(output: Path, *, as_parquet: bool) -> None:
    """Export the public training scenario-to-source-slice map."""
    mapping = BUCKET + PREFIX + "av2_mf_train_scenario_to_slice.csv"
    content = read_public(mapping, timeout=120)
    if as_parquet:
        pq.write_table(pacsv.read_csv(pa.BufferReader(content)), output / "scenario-slices.parquet")
    else:
        (output / "av2_mf_train_scenario_to_slice.csv").write_bytes(content)
