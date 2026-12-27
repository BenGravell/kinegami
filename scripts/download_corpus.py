"""Download the pinned AV2 corpus release and verify each file."""

import argparse
import hashlib
import json
import tempfile
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--terminal", action="store_true", help="Fetch the optional planner corpus")
    name = "terminal" if parser.parse_args().terminal else "corpus"
    manifest = ROOT / "scripts" / f"{name}-release.json"
    download(json.loads(manifest.read_text(encoding="utf-8")), ROOT / "data" / name)


def download(manifest, directory):
    directory.mkdir(parents=True, exist_ok=True)
    for name, expected in manifest["files"].items():
        target = directory / name
        if target.exists():
            with target.open("rb") as existing:
                if hashlib.file_digest(existing, "sha256").hexdigest() == expected:
                    print(f"Verified {name}")
                    continue
        url = f'https://github.com/BenGravell/kinegami/releases/download/{manifest["tag"]}/{name}'
        print(f"Downloading {name}...", flush=True)
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(dir=directory, delete=False) as temp:
                temporary = Path(temp.name)
                digest = hashlib.sha256()
                with urlopen(url) as response:
                    while chunk := response.read(1024 * 1024):
                        digest.update(chunk)
                        temp.write(chunk)
                if digest.hexdigest() != expected:
                    raise ValueError(f"Checksum mismatch for {name}")
            temporary.replace(target)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
