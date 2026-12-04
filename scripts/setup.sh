#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

if ! command -v uv >/dev/null 2>&1; then
  printf 'Install uv and make it available on PATH, then rerun this script.\n' >&2
  exit 1
fi

node_bin=''
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1 ||
   ! node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 13) ? 0 : 1)'; then
  node_version=v22.23.5
  case "$(uname -m)" in
    x86_64|amd64) arch=x64 ;;
    aarch64|arm64) arch=arm64 ;;
    *) printf 'Install Node.js 22.13 or newer with npm for this architecture.\n' >&2; exit 1 ;;
  esac
  case "$(uname -s)" in
    MINGW*|MSYS*) platform=win; extension=zip; bin_suffix='' ;;
    Darwin) platform=darwin; extension=tar.gz; bin_suffix=/bin ;;
    Linux) platform=linux; extension=tar.gz; bin_suffix=/bin ;;
    *) printf 'Install Node.js 22.13 or newer with npm for this platform.\n' >&2; exit 1 ;;
  esac

  distribution="node-$node_version-$platform-$arch"
  archive="$distribution.$extension"
  node_bin="$PWD/.tools/$distribution$bin_suffix"
  if [[ ! -x "$node_bin/npm" ]]; then
    mkdir -p .tools
    download_url="https://nodejs.org/dist/$node_version"
    curl -fsSL --retry 2 -o ".tools/$archive" "$download_url/$archive"
    checksum=$(curl -fsSL --retry 2 "$download_url/SHASUMS256.txt" |
      awk -v archive="$archive" '$2 == archive { print $1 }')
    if command -v sha256sum >/dev/null 2>&1; then
      printf '%s  %s\n' "$checksum" ".tools/$archive" | sha256sum -c -
    else
      printf '%s  %s\n' "$checksum" ".tools/$archive" | shasum -a 256 -c -
    fi
    if [[ "$extension" == zip ]]; then
      unzip -oq ".tools/$archive" -d .tools
    else
      tar -xzf ".tools/$archive" -C .tools
    fi
    rm -- ".tools/$archive"
  fi
  export PATH="$node_bin:$PATH"
fi

if [[ ! -f .venv/pyvenv.cfg ]]; then
  uv venv --python '>=3.11' .venv
fi
uv pip install --python .venv -e '.[dev,corpus,cluster]'
(cd web && npm install --prefer-offline --no-audit --no-fund)

if [[ -f .venv/Scripts/activate ]]; then
  .venv/Scripts/pre-commit.exe install --hook-type pre-commit --hook-type pre-push
else
  .venv/bin/pre-commit install --hook-type pre-commit --hook-type pre-push
fi

printf '\nStart the viewer from the repository root in Bash.\n'
if [[ -n "$node_bin" ]]; then
  printf 'export PATH=%q:"$PATH"\n' "$node_bin"
fi
printf 'npm --prefix web run dev\n'
