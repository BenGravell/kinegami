"""Export the scikit-learn exemplar features for the corpus builder."""

import argparse
from pathlib import Path

from src.corpus.export_exemplars import export_exemplars


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("model", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    count = export_exemplars(args.model, args.output)
    print(f"Exported {count} exemplars to {args.output}")


if __name__ == "__main__":
    main()
