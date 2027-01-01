"""Record atlas drawing commands in source pixels for viewport-scale Canvas rendering."""

import gzip
import json
from pathlib import Path

from shapely import LineString, Polygon, box

ROOT = Path("../journey/src/features/planner/atlas/detail")


class VectorTile:
    def __init__(self, size):
        self.size = size
        self.commands = []

    def path(self, points, fill, stroke, width):
        if not isinstance(points[0], tuple):
            points = list(zip(points[::2], points[1::2], strict=True))
        xs, ys = zip(*points, strict=True)
        bounds = min(xs), min(ys), max(xs), max(ys)
        if max(xs) < -10 or max(ys) < -10 or min(xs) > self.size + 10 or min(ys) > self.size + 10:
            return
        if len(points) > 200 and (min(bounds) < -30 or max(bounds) > self.size + 30):
            # Coastlines can span the whole city. Keep clip edges outside the gutter.
            frame = box(-30, -30, self.size + 30, self.size + 30)
            shape = Polygon(points).buffer(0) if fill else LineString(points)
            clipped = shape.intersection(frame)
            for part in getattr(clipped, "geoms", [clipped]):
                if part.is_empty:
                    continue
                if part.geom_type == "Polygon":
                    self.record(list(part.exterior.coords), fill, stroke, width)
                elif part.geom_type == "LineString" and not fill:
                    self.record(list(part.coords), fill, stroke, width)
            return
        self.record(points, fill, stroke, width)

    def record(self, points, fill, stroke, width, holes=(), roof_angle=None):
        coords = [[round(x), round(y)] for x, y in points]
        path = "M" + " ".join(f"{x} {y}" for x, y in coords) + ("Z" if fill else "")
        for ring in holes:
            path += "M" + " ".join(f"{round(x)} {round(y)}" for x, y in ring.coords) + "Z"
        self.commands.append(
            [
                min(x for x, y in coords),
                min(y for x, y in coords),
                max(x for x, y in coords),
                max(y for x, y in coords),
                fill,
                stroke,
                width,
                path,
            ]
        )
        if roof_angle is not None:
            self.commands[-1].append(roof_angle)

    def polygon(self, points, fill, outline=None, width=1):
        self.path(points, fill, outline, width)

    def line(self, points, fill, width=1, joint=None):
        if joint not in (None, "curve"):
            raise ValueError(f"Unsupported line joint {joint}")
        self.path(points, None, fill, width)

    def ellipse(self, bounds, fill, outline=None, width=1):
        a, b, c, d = map(round, bounds)
        self.commands.append([a, b, c, d, fill, outline, width])

    def save(self, name):
        target = ROOT / (name + ".vec")
        target.parent.mkdir(parents=True, exist_ok=True)
        data = json.dumps(self.commands, separators=(",", ":")).encode()
        target.write_bytes(gzip.compress(data, compresslevel=5, mtime=0))

    def split(self, count):
        side = self.size // count
        tiles = [[VectorTile(side) for _ in range(count)] for _ in range(count)]
        for row in self.commands:
            a, b, c, d = row[:4]
            for j in range(max(0, (b - 10) // side), min(count, (d + 10) // side + 1)):
                for i in range(max(0, (a - 10) // side), min(count, (c + 10) // side + 1)):
                    tiles[j][i].commands.append(row)
        for j, line in enumerate(tiles):
            for i, tile in enumerate(line):
                tile.save(f"{i}-{j}")
