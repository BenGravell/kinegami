"""Run project checks, optionally reusing successful local results."""

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".tools/checks"
PYTHON = ["pyproject.toml", "uv.lock", "scripts/pre_push.py"]
CORPUS = ["data/corpus/*.parquet", "src/corpus/**/*.py", "src/__init__.py"]
TESTS = [
    "src/**/*.py",
    "scripts/**/*.py",
    "tests/**/*.py",
    "tests/**/*.json",
    "data/models/*.py",
    "data/models/*.json",
    "web/src/assets/story-raster.json",
    "web/src/features/rollout/terminalStates.json",
    "web/src/features/rollout/dictionaries.json",
    "web/src/features/rollout/terminalCoverage.json",
    "web/src/features/rollout/trajectory-dictionaries.zip",
]
WEB = [
    "web/index.html",
    "web/vite.config.js",
    "web/storyCorpusAssets.js",
    "web/package*.json",
    "mise.toml",
    "scripts/pre_push.py",
]
STYLE = [
    *WEB,
    "web/src/**/*.js",
    "web/src/**/*.jsx",
    "web/src/**/*.css",
    "web/src/**/*.json",
    "web/src/**/*.html",
    "web/eslint.config.js",
    "web/.prettier*",
    "web/scripts/cached-tests.js",
]
BUILD = [
    *WEB,
    "web/src/**/*",
    "web/.env*",
    "assets/fonts/**/*",
    "data/models/*.json",
    "data/corpus/*.parquet",
]


def fingerprint(command, inputs):
    """Include paths so additions, renames and deletions invalidate the result."""
    settings = {
        key: value
        for key, value in os.environ.items()
        if key.startswith("VITE_") or key in ("STORY_RASTER", "NODE_OPTIONS", "PYTHONPATH")
    }
    digest = hashlib.sha256(repr((command, sys.version, sys.platform, settings)).encode())
    paths = {path for pattern in inputs for path in ROOT.glob(pattern)}
    for path in sorted(paths):
        if path.is_file():
            digest.update(path.relative_to(ROOT).as_posix().encode())
            with path.open("rb") as stream:
                digest.update(hashlib.file_digest(stream, "sha256").digest())
    return CACHE / digest.hexdigest()


def check(command, env, inputs=()):
    marker = fingerprint(command, inputs) if inputs else None
    if marker and marker.is_file():
        print(f"Cached: {' '.join(command[1:])}", flush=True)
        return
    subprocess.run(command, cwd=ROOT, env=env, check=True)
    if marker and marker == fingerprint(command, inputs):
        CACHE.mkdir(parents=True, exist_ok=True)
        marker.touch()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skip-corpus", action="store_true")
    parser.add_argument("--cached", action="store_true", help="Reuse successful local checks.")
    parser.add_argument(
        "--parallel-build", action="store_true", help="Run the web build alongside the checks."
    )
    args = parser.parse_args()
    npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
    if not npm:
        parser.error("npm not found; run this check with mise")
    python = sys.executable
    env = os.environ.copy()
    env["PYTHONPATH"] = os.pathsep.join(filter(None, [str(ROOT), env.get("PYTHONPATH")]))
    if not args.skip_corpus:
        check([python, "scripts/download_corpus.py"], env)
        check(
            [python, "scripts/check_av2_corpus.py", "data/corpus", "--require-source-velocity"],
            env,
            PYTHON + CORPUS + ["scripts/corpus-release.json"] if args.cached else (),
        )

    def run_checks():
        for tool, flags in [("ruff", ["check"]), ("black", ["--check"])]:
            check([python, "-m", tool, *flags, "src", "scripts", "tests"], env)
        check(
            [python, "-m", "unittest", "discover", "-s", "tests"],
            env,
            PYTHON + CORPUS + TESTS if args.cached else (),
        )
        web = [npm, "--prefix", "web", "run"]
        if args.cached:
            check([*web, "check:style"], env, STYLE)
            check([*web, "test:cached"], env)
        else:
            check([*web, "check"], env)

    build = [npm, "--prefix", "web", "run", "build"]
    # A push needs a successful build, while an explicit local check refreshes dist.
    build_inputs = BUILD if args.cached and not args.skip_corpus else ()
    if args.parallel_build:
        with ThreadPoolExecutor(max_workers=1) as executor:
            build_result = executor.submit(check, build, env, build_inputs)
            run_checks()
            build_result.result()
    else:
        run_checks()
        check(build, env, build_inputs)


if __name__ == "__main__":
    main()
