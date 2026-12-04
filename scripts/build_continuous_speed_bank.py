"""Build continuous-speed dictionaries from speed-adjusted XY centroids."""

import argparse
import json
from pathlib import Path

from src.experiments.build_continuous_speed_bank import build

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus", type=Path, default=ROOT / "data/corpus")
    parser.add_argument("--models", type=Path, default=ROOT / "data/models")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--size", type=int, default=1024)
    args = parser.parse_args()
    bank = build(args.corpus, args.seed, args.size)
    args.models.mkdir(parents=True, exist_ok=True)
    output = args.models / "continuous-speed-bank.json"
    output.write_text(json.dumps(bank, separators=(",", ":"), allow_nan=False) + "\n")
    print(f"Wrote {len(bank['levels'])} dictionaries up to {args.size} actions to {output}")


if __name__ == "__main__":
    main()
