"""Run web npm commands with a repository-local Node installation when present."""

import os
import shutil
import subprocess
import sys
from pathlib import Path


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    windows = os.name == "nt"
    executable = "node.exe" if windows else "bin/node"
    npm_cli = "node_modules/npm/bin/npm-cli.js"
    installations = sorted((root / ".tools").glob("node-v*"), reverse=True)
    for installation in installations:
        node = installation / executable
        npm_root = installation if windows else installation / "lib"
        npm = npm_root / npm_cli
        if node.is_file() and npm.is_file():
            env = os.environ.copy()
            env["PATH"] = str(node.parent) + os.pathsep + env.get("PATH", "")
            return subprocess.call(
                [str(node), str(npm), "--prefix", str(root / "web"), *sys.argv[1:]],
                env=env,
            )

    npm = shutil.which("npm.cmd" if windows else "npm")
    if npm:
        return subprocess.call([npm, "--prefix", str(root / "web"), *sys.argv[1:]])
    print("Node/npm not found. Install Node.js or place it in .tools/node-v*.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
