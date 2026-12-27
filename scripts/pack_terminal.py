"""Verify every terminal-state shard before publishing a compact local training artifact."""

import hashlib
import json
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq

from scripts.stream_terminal import ROOT, SCHEMA, SIZE, source_index


def pack(pairs, directory: Path):
    target = directory / "road-windows.parquet"
    temporary = target.with_suffix(".tmp")
    totals = np.zeros(4, dtype=np.int64)
    scenarios = set()
    changed = set()
    slices = set()
    metadata = {
        "source": "AV2 Motion Forecasting train, © 2021 Argo AI, LLC, CC BY-NC-SA 4.0",
        "scenarios": str(len(pairs)),
        "frames": "51",
        "stride_frames": "10",
        "sample_rate_hz": "10",
        "start_frames": "5,15,25,35,45,55",
    }
    with pq.ParquetWriter(temporary, SCHEMA.with_metadata(metadata), compression="zstd") as writer:
        for i, j in enumerate(range(0, len(pairs), SIZE)):
            subset = pairs[j : j + SIZE]
            path = directory / f"part-{i:04}.parquet"
            table = pq.read_table(path)
            meta = table.schema.metadata
            expected = hashlib.sha256(json.dumps(subset).encode()).hexdigest()
            if meta[b"index"].decode() != expected or not SCHEMA.equals(table.schema):
                raise ValueError(f"Unexpected source or schema in {path}")
            stats = json.loads(meta[b"stats"])
            if (
                stats[0] != len(subset)
                or stats[2] != len(table)
                or stats[3] != sum(table["change"].to_pylist())
            ):
                raise ValueError(f"Wrong counts in {path}")
            totals += stats
            sources = dict(subset)
            seen = set()
            for key, source, track, start, change in zip(
                *(table[n].to_pylist() for n in SCHEMA.names[:5]), strict=True
            ):
                item = (key, track, start)
                if sources.get(key) != source or start not in range(5, 56, 10) or item in seen:
                    raise ValueError(f"Invalid track window {item}")
                seen.add(item)
                scenarios.add(key)
                slices.add(source)
                if change:
                    changed.add((key, track))
            for n in SCHEMA.names[5:]:
                values = table[n].combine_chunks()
                if n in ("along", "across"):
                    values = values.values
                if not np.isfinite(values.to_numpy()).all():
                    raise ValueError(f"Invalid {n} in {path}")
            writer.write_table(table)
    if pq.ParquetFile(temporary).metadata.num_rows != totals[2]:
        raise ValueError("Incomplete packed file")
    temporary.replace(target)
    with target.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    result = dict(
        metadata,
        **dict(
            zip(["scenarios", "eligible_tracks", "windows", "shifts"], totals.tolist(), strict=True)
        ),
        scenarios_with_windows=len(scenarios),
        slices_with_windows=len(slices),
        tracks_with_shifts=len(changed),
        sha256=digest,
        bytes=target.stat().st_size,
    )
    target.with_suffix(".json").write_text(
        json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    return result


if __name__ == "__main__":
    print(pack(source_index(), ROOT))
