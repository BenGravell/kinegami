"""Validate the packed AV2 training ego corpus before publishing it."""

import argparse
from pathlib import Path

from src.corpus.check_av2_corpus import check_corpus


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("corpus", type=Path)
    parser.add_argument("--require-source-velocity", action="store_true")
    args = parser.parse_args()
    count, group_count = check_corpus(
        args.corpus, require_source_velocity=args.require_source_velocity
    )
    print(f"Verified {count:,} AV2 ego trajectories across {group_count} Parquet groups")


if __name__ == "__main__":
    main()
