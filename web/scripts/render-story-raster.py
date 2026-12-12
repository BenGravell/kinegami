"""Render the packaged story windows as a transparent, plot-aligned PNG.

Run after a production build with STORY_RASTER=1: python scripts/render-story-raster.py
"""

import argparse
import gzip
import json
import struct
from pathlib import Path

import numpy as np
from PIL import (  # pyrefly: ignore [missing-import]  # Optional raster tool.
    Image,
    ImageDraw,
)

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--dist", type=Path, default=root / "dist")
args = parser.parse_args()
source = max((args.dist / "assets").glob("story-paths*.gz"), key=lambda path: path.stat().st_mtime)
with gzip.open(source, "rb") as compressed:
    data = compressed.read()
metadata_size = struct.unpack_from("<I", data)[0]
metadata = json.loads(data[4 : 4 + metadata_size])
catalog = metadata["catalog"]
scale = catalog["positionScale"]
bounds = catalog["bounds"]
longest = max((bounds[1][i] - bounds[0][i]) * scale for i in range(2))
padding = longest * 0.035
low = [min(0, bounds[0][i] * scale) - padding for i in range(2)]
high = [max(0, bounds[1][i] * scale) + padding for i in range(2)]
width = 1600
height = round(width * (high[1] - low[1]) / (high[0] - low[0]))
pixel_scale = width / (high[0] - low[0])
density = np.zeros((height, width), dtype=np.uint32)
offset = 4 + metadata_size
path_length = catalog["frames"] * 2
count = sum(group[0] for group in metadata["layout"])
if not count or count != catalog["windowCount"]:
    raise ValueError(
        f"Expected {catalog['windowCount']:,} windows, found {count:,}. Rebuild with STORY_RASTER=1."
    )
for _ in range(count):
    delta = struct.unpack_from(f"<{path_length}h", data, offset)
    offset += path_length * 2
    x = y = 0
    points = []
    for i in range(0, path_length, 2):
        x += delta[i]
        y += delta[i + 1]
        points.append(((x * scale - low[0]) * pixel_scale, (high[1] - y * scale) * pixel_scale))
    left = max(0, int(min(p[0] for p in points)) - 2)
    top = max(0, int(min(p[1] for p in points)) - 2)
    right = min(width, int(max(p[0] for p in points)) + 3)
    bottom = min(height, int(max(p[1] for p in points)) + 3)
    mask = Image.new("L", (right - left, bottom - top))
    ImageDraw.Draw(mask).line([(px - left, py - top) for px, py in points], fill=1, width=3)
    density[top:bottom, left:right] += np.asarray(mask, dtype=np.uint16)
# Composite each window with the same 35% opacity as the colored SVG paths.
alpha = Image.fromarray(np.uint8(255 * (1 - np.power(0.65, density))))
image = Image.new("RGBA", (width, height), (83, 83, 83, 0))
image.putalpha(alpha)
image.save(root / "src/assets/story-raster.png", optimize=True)
fields = ("windowCount", "windowStrideFrames", "positionScale", "bounds")
(root / "src/assets/story-raster.json").write_text(
    json.dumps({field: catalog[field] for field in fields}, separators=(",", ":")) + "\n",
    encoding="utf-8",
)
print(f"Rendered {count:,} windows to {width} x {height}")
