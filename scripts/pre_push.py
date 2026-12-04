"""Run the same corpus and project checks used by the Pages workflow."""

import argparse
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skip-corpus", action="store_true")
    args = parser.parse_args()
    corpus_commands = [
        ["scripts/download_corpus.py"],
        ["scripts/check_av2_corpus.py", "data/corpus", "--require-source-velocity"],
    ]
    commands = [
        ["-m", "ruff", "check", "src", "scripts", "tests"],
        ["-m", "black", "--check", "src", "scripts", "tests"],
        ["-m", "unittest", "discover", "-s", "tests"],
        ["scripts/web_npm.py", "run", "check"],
        ["scripts/web_npm.py", "run", "build"],
    ]
    env = os.environ.copy()
    env["PYTHONPATH"] = os.pathsep.join(filter(None, [str(ROOT), env.get("PYTHONPATH")]))
    for command in ([] if args.skip_corpus else corpus_commands) + commands:
        subprocess.run([sys.executable, *command], cwd=ROOT, env=env, check=True)


if __name__ == "__main__":
    main()
