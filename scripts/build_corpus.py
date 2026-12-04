"""Build feature stores and Parquet corpora from trajectory samples."""

import argparse
import sys
from pathlib import Path

from src.corpus.build_corpus import (
    csv_files,
    pack_store,
    pack_windows,
    stream_csv,
    window_batches,
    write_av2_actions,
    write_feature_store,
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--pack", action="store_true")
    mode.add_argument("--extract", action="store_true")
    mode.add_argument("--extract-av2", action="store_true")
    mode.add_argument("--stream", action="store_true")
    mode.add_argument("--stream-av2", action="store_true")
    mode.add_argument("--av2-actions", action="store_true")
    parser.add_argument("paths", nargs="+", type=Path, metavar="PATH")
    args = parser.parse_args()
    if args.av2_actions and len(args.paths) == 2:
        write_av2_actions(*args.paths)
    elif args.pack and len(args.paths) == 3:
        pack_store(*args.paths)
    elif (args.extract or args.extract_av2) and len(args.paths) == 1:
        batches = window_batches(stream_csv(sys.stdin), av2=args.extract_av2)
        write_feature_store(batches, args.paths[0], av2=args.extract_av2)
    elif (args.stream or args.stream_av2) and len(args.paths) == 2:
        batches = window_batches(stream_csv(sys.stdin), av2=args.stream_av2)
        pack_windows(batches, *args.paths, av2=args.stream_av2)
    elif (
        not any(
            (
                args.pack,
                args.extract,
                args.extract_av2,
                args.stream,
                args.stream_av2,
                args.av2_actions,
            )
        )
        and len(args.paths) == 3
    ):
        source, model, output = args.paths
        pack_windows(window_batches(csv_files(source)), model, output, av2=False)
    else:
        parser.error(
            "Expected --pack STORE MODEL OUTPUT, --extract[-av2] STORE, "
            "--stream[-av2] MODEL OUTPUT, --av2-actions VELOCITIES OUTPUT, or INPUT_CSV MODEL OUTPUT"
        )


if __name__ == "__main__":
    main()
