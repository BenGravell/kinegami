"""Search compact action representations on scenario-disjoint AV2 windows."""

import argparse
import json
from pathlib import Path

from src.experiments.search_primitives import search

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus", type=Path, default=ROOT / "data/corpus")
    parser.add_argument("--output", type=Path, default=ROOT / "data/models/action-primitives.json")
    parser.add_argument("--frames", type=int, help="Override the default five-second horizon")
    parser.add_argument("--limit", type=int, default=8192)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    report = search(args.corpus, args.frames, args.limit, args.seed)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, separators=(",", ":"), allow_nan=False) + "\n")
    print(
        report["candidates"][report["selected_index"]]["family"],
        report["candidates"][report["selected_index"]]["dimensions"],
        report["winner_test"],
    )


if __name__ == "__main__":
    main()
