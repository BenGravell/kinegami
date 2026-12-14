"""Run the same corpus and project checks used by the Pages workflow."""

import argparse
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def run_commands(commands, env):
    for command in commands:
        subprocess.run([sys.executable, *command], cwd=ROOT, env=env, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skip-corpus", action="store_true")
    parser.add_argument(
        "--parallel-build", action="store_true", help="Run the web build alongside the checks."
    )
    args = parser.parse_args()
    commands = [
        ["-m", "ruff", "check", "src", "scripts", "tests"],
        ["-m", "black", "--check", "src", "scripts", "tests"],
        ["-m", "unittest", "discover", "-s", "tests"],
        ["scripts/web_npm.py", "run", "check"],
    ]
    build = [["scripts/web_npm.py", "run", "build"]]
    env = os.environ.copy()
    env["PYTHONPATH"] = os.pathsep.join(filter(None, [str(ROOT), env.get("PYTHONPATH")]))
    if not args.skip_corpus:
        run_commands([["scripts/download_corpus.py"]], env)
        commands.insert(
            0, ["scripts/check_av2_corpus.py", "data/corpus", "--require-source-velocity"]
        )

    if args.parallel_build:
        with ThreadPoolExecutor(max_workers=1) as executor:
            build_result = executor.submit(run_commands, build, env)
            run_commands(commands, env)
            build_result.result()
    else:
        run_commands([*commands, *build], env)


if __name__ == "__main__":
    main()
