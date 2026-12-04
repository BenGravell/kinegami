"""Stream public Argoverse 2 scenario Parquet files into a feature store or corpus."""

import argparse
import json
import sys
from pathlib import Path

from src.corpus.build_corpus import pack_windows, window_batches, write_feature_store
from src.corpus.stream_av2 import (
    BUCKET,
    PREFIX,
    scenario_keys,
    stream_scenarios,
    write_scenario_slice_map,
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", choices=("train", "val", "test"), default="train")
    parser.add_argument("--tracks", choices=("av", "vehicles"), default="av")
    parser.add_argument("--limit-scenarios", type=int, default=1000)
    parser.add_argument("--all", action="store_true", help="Process the entire selected split")
    parser.add_argument("--start-after", help="Resume listing after an exact S3 object key")
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument(
        "--save-slice-map", action="store_true", help="Save the train scenario-to-source-slice map"
    )
    parser.add_argument("--model", type=Path, help="Optional prefit AV2 model for direct packing")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.limit_scenarios < 1 or args.workers < 1:
        parser.error("limit-scenarios and workers must be positive")
    if args.split == "test":
        parser.error("Use train or val: test track annotations require separate handling")
    if args.save_slice_map and args.split != "train":
        parser.error("The published source-slice map covers the train split only")
    keys = scenario_keys(
        args.split, limit=None if args.all else args.limit_scenarios, start_after=args.start_after
    )
    count = 0
    cities = {}

    def scenarios():
        nonlocal count
        for key, city, scenario, rows in stream_scenarios(
            keys, tracks=args.tracks, workers=args.workers
        ):
            count += 1
            cities[city] = cities.get(city, 0) + 1
            if count % 1000 == 0:
                print(f"Streamed {count:,} scenarios; latest {key}", file=sys.stderr)
            yield scenario, rows

    def source_metadata():
        return {
            "dataset": "Argoverse 2 Motion Forecasting",
            "split": args.split,
            "track_scope": args.tracks,
            "scenarios": count,
            "complete_split": args.all and args.start_after is None,
            "cities": cities,
            "source": BUCKET + PREFIX,
            "license": "CC BY-NC-SA 4.0",
            "attribution": "© 2021 Argo AI, LLC",
        }

    batches = window_batches(scenarios(), av2=True)
    if args.model:
        pack_windows(batches, args.model, args.output, av2=True, source_metadata=source_metadata)
    else:
        write_feature_store(batches, args.output, av2=True)
        (args.output / "source.json").write_text(
            json.dumps(source_metadata(), indent=2) + "\n", encoding="utf-8"
        )
    if args.save_slice_map:
        write_scenario_slice_map(args.output, as_parquet=args.model is not None)
    print(f"Streamed {count:,} scenarios into {args.output}")


if __name__ == "__main__":
    main()
