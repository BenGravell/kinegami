"""Bake the Stockholm Canvas basemap. Run from repo root with Pillow, rasterio, shapely, numpy.
Append --vectors to generate the driving-scale vector tiles instead.

python -m scripts.stockholm_map .tools/city.osm.pbf --rgb .tools/stockholm-rgb.npy
Use the city extract or overlapping OSM files covering the entire sheet
(lon,lat bounds 18.057,59.285,18.098,59.306). The optional --rgb cache holds the ESA crop.
Map coordinates match stockholm.json. Keep OSM and ESA credits in HighwayAbout.
"""

import argparse
import json
import math
import random
from pathlib import Path

import numpy as np
import osmium
import rasterio
from PIL import Image, ImageDraw
from rasterio.windows import from_bounds
from shapely import LineString, Point, Polygon, box, orient_polygons
from shapely.ops import linemerge, polygonize

from scripts.stockholm_areas import (
    SURFACES,
    draw_polygon,
    draw_shadow,
    lake_lines,
    map_areas,
    polygon_pixels,
)

OUT = Path("../journey/src/features/planner/atlas")
S = 3
SIZE = 2304 * S
ESA = "https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/N59/ESA_WorldCover_10m_2021_v200_N59E018_S2RGBNIR.tif"


def satellite(cache):
    if cache and cache.exists():
        a = np.load(cache)
    else:
        with rasterio.open(ESA) as src:
            window = from_bounds(
                18.03 + 1536 / 56800,
                59.3 - 1664 / 111000,
                18.03 + 3840 / 56800,
                59.3 + 640 / 111000,
                src.transform,
            )
            a = src.read(
                [1, 2, 3],
                window=window,
                out_shape=(3, 384, 384),
                resampling=rasterio.enums.Resampling.bilinear,
            )
        if cache:
            np.save(cache, a)
    rgb = a.transpose(1, 2, 0).astype(float)
    tone = np.clip((rgb.mean(axis=2) - 650) / 50, -15, 14)
    # Only mapped vegetation and water carry color. Keep satellite variation as lightness.
    ground = Image.fromarray((226 + tone).astype("uint8"))
    return ground.resize((SIZE, SIZE), Image.Resampling.BICUBIC).convert("RGB")


def xy(lon, lat):
    return (lon - 18.03) * 56800, (59.3 - lat) * 111000


def features(files):
    frame = box(1536, -640, 3840, 1664)
    nodes, ways, trees, crossings, water = {}, {}, set(), set(), set()
    for file in files:
        features = (
            osmium.FileProcessor(file)
            .with_locations()
            .with_filter(
                osmium.filter.KeyFilter(
                    "natural", "highway", "building", "barrier", "railway", "water"
                )
            )
        )
        for obj in features:
            if isinstance(obj, osmium.osm.Node):
                if obj.tags.get("natural") == "tree":
                    trees.add(obj.id)
                    nodes[obj.id] = xy(obj.lon, obj.lat)
                if obj.tags.get("highway") == "crossing" and obj.tags.get("crossing") != "unmarked":
                    crossings.add(obj.id)
            elif isinstance(obj, osmium.osm.Way):
                points = [(n.ref, xy(n.lon, n.lat)) for n in obj.nodes if n.location.valid()]
                if len(points) < 2:
                    continue
                if not any(1400 < x < 4000 and -800 < y < 1800 for _, (x, y) in points):
                    continue
                nodes.update(points)
                ways[obj.id] = (dict(obj.tags), [ref for ref, _ in points])
            elif isinstance(obj, osmium.osm.Relation) and obj.id == 1433877:
                water.update(member.ref for member in obj.members)
    layers = {
        k: []
        for k in [
            "shore",
            "path",
            "fence",
            "rail",
            "roof",
            "trees",
            "crossing",
        ]
    }
    layers["trees"] = [nodes[i] for i in sorted(trees) if frame.contains(Point(nodes[i]))]
    for t, ids in ways.values():
        p = [nodes[i] for i in ids]
        if len(p) < 2 or t.get("location") == "underground":
            continue
        h = t.get("highway")
        if t.get("natural") == "coastline":
            layers["shore"].append(LineString(p))
        elif t.get("building") not in (None, "no") and ids[0] == ids[-1]:
            layers["roof"].append((Polygon(p), t.get("name")))
        elif t.get("tunnel") == "yes":
            continue
        elif t.get("railway") in ("rail", "light_rail", "tram", "subway"):
            layers["rail"].append(p)
        elif h in ("path", "footway", "pedestrian", "cycleway", "steps") and t.get("area") != "yes":
            layers["path"].append(p)
        elif t.get("barrier") in ("wall", "fence", "hedge", "retaining_wall", "kerb"):
            layers["fence"].append(p)
        elif h in (
            "residential",
            "service",
            "tertiary",
            "secondary",
            "primary",
            "unclassified",
            "living_street",
        ):
            for j, i in enumerate(ids):
                if i in crossings and 1536 < nodes[i][0] < 3840 and -640 < nodes[i][1] < 1664:
                    x, y = p[max(0, j - 1)]
                    u, v = p[min(j + 1, len(p) - 1)]
                    layers["crossing"].append(
                        [*map(lambda a: round(a, 1), p[j]), round(math.atan2(v - y, u - x), 3)]
                    )
                    crossings.remove(i)
    # Close lake and Baltic shorelines at the edge of the printed sheet.
    outlines = [shape.exterior.coords for shape, _ in layers["roof"]]
    layers.update(map_areas(files, frame, outlines, xy))
    if water:
        for file in files:
            layers["shore"].extend(lake_lines(file, water, xy))
    lines = linemerge(layers["shore"]).intersection(frame)
    for poly in polygonize(lines.union(frame.boundary)):
        if poly.contains(Point(2600, -315)) or poly.contains(Point(3000, -450)):
            layers["water"].insert(0, poly)
    return layers


def pixels(points):
    return [(round((x - 1536) * S), round((y + 640) * S)) for x, y in points]


def write_details(layers):
    # Keep roof seams crisp at driving scale without loading larger image tiles.
    roofs = []
    for shape, name in layers["roof"] + [(p, None) for p in layers["extra_roofs"]]:
        if name in ("Avicii Arena", "3Arena"):
            continue
        if shape.area < 45 or not shape.intersects(box(1536, -640, 3840, 1664)):
            continue
        if shape.interiors:
            shape = orient_polygons(shape)
        points = list(shape.exterior.coords)
        a, b = max(zip(points, points[1:], strict=False), key=lambda pair: math.dist(*pair))
        angle = math.atan2(b[1] - a[1], b[0] - a[0])
        path = "".join(
            "M" + " ".join(f"{x:.1f},{y:.1f}" for x, y in list(ring.coords)[:-1]) + "Z"
            for ring in [shape.exterior, *shape.interiors]
        )
        roofs.append([*[round(v) for v in shape.bounds], round(angle, 3), path])
    OUT.mkdir(exist_ok=True)
    for name, rows in [("roofs", roofs), ("crossings", layers["crossing"])]:
        (OUT / f"{name}.json").write_text(json.dumps(rows, indent=2) + "\n", newline="\n")


def bake(layers, image, vector=False):
    rng = random.Random(75)
    detail = None
    if vector:
        from scripts.stockholm_vectors import ROOT, VectorTile

        ROOT.mkdir(exist_ok=True)
        image.resize((384, 384), Image.Resampling.BOX).save(ROOT / "local.webp", lossless=True)
        detail = VectorTile(SIZE)
        d = detail
    else:
        d = ImageDraw.Draw(image)
    for name, (color, edge) in SURFACES.items():
        for surface in layers[name]:
            poly = polygon_pixels(surface, pixels)
            q = list(poly.exterior.coords)
            draw_polygon(d, poly, color)
            for ring in [poly.exterior, *poly.interiors]:
                d.line(list(ring.coords), edge, width=2)
            if name == "parking":
                a, b = max(zip(q, q[1:], strict=False), key=lambda pair: math.dist(*pair))
                length = math.dist(a, b)
                for i in range(8, int(length) - 8, 8):
                    x, y = (b[0] - a[0]) / length, (b[1] - a[1]) / length
                    sign = 1 if Polygon(q).exterior.is_ccw else -1
                    u, v = a[0] + x * i, a[1] + y * i
                    d.line((u, v, u - y * sign * 12, v + x * sign * 12), "#eaeaea", 1)
            if name == "water":
                poly = poly.buffer(-6)
                for _ in range(4000):
                    x, y = rng.randrange(SIZE), rng.randrange(1400)
                    if poly.contains(Point(x, y)):
                        d.line((x, y, x + rng.randrange(4, 21), y), "#b2d5dd")
    for layer, color, width in [
        ("path", "#c4c4c4", 7),
        ("path", "#f5f5f5", 5),
        ("fence", "#a7a7a7", 1),
        ("rail", "#989898", 6),
        ("rail", "#cfcfcf", 3),
    ]:
        for p in layers[layer]:
            d.line(pixels(p), color, width, joint="curve")
    for p in layers["rail"]:
        line = LineString(pixels(p))
        for i in range(0, int(line.length), 5):
            x, y = line.interpolate(i).coords[0]
            a, b = line.interpolate(i + 1).coords[0]
            d.line((x - (b - y) * 4, y + (a - x) * 4, x + (b - y) * 4, y - (a - x) * 4), "#878787")
    roofs = [(polygon_pixels(shape, pixels), name) for shape, name in layers["roof"]]
    roofs.sort(key=lambda item: item[1] == "Avicii Arena")
    roofs.extend((polygon_pixels(shape, pixels), None) for shape in layers["extra_roofs"])
    for poly, _ in roofs:
        draw_shadow(d, poly)
    # Keep the existing tree positions and colors when the number of roofs changes.
    extra_rng = random.Random(75)
    for index, (poly, name) in enumerate(roofs):
        palette = rng if index < len(layers["roof"]) else extra_rng
        draw_polygon(
            d,
            poly,
            palette.choice(["#f3f3f3", "#e9e9e9", "#d6d6d6", "#e1e1e1", "#f8f8f8"]),
        )
        for ring in [poly.exterior, *poly.interiors]:
            d.line(list(ring.coords), "#939393", width=2)
        if name == "Avicii Arena":
            x, y = poly.centroid.coords[0]
            for r in range(165, 0, -12):
                d.ellipse((x - r, y - r, x + r, y + r), "#f7f7f7", "#cecece", 2)
        elif name == "3Arena":
            d.polygon(list(poly.buffer(-68).exterior.coords), "#bacba7", "#b2b2b2", 6)
        elif poly.area > 180:
            inner = poly.buffer(-4)
            if inner.geom_type == "Polygon" and not inner.is_empty:
                for ring in [inner.exterior, *inner.interiors]:
                    d.line(list(ring.coords), "#c2c2c2", 1)
    trees = pixels(layers["trees"])
    for shape in layers["wood"]:
        forest = polygon_pixels(shape, pixels).buffer(0).intersection(box(0, 0, SIZE, SIZE))
        if forest.is_empty:
            continue
        a, b, c, e = forest.bounds
        for _ in range(int((c - a) * (e - b) / 180)):
            x, y = rng.uniform(a, c), rng.uniform(b, e)
            if forest.contains(Point(x, y)):
                trees.append((x, y))
    for x, y in trees:
        r = rng.randint(6, 13)
        d.ellipse((x - r + 3, y - r + 4, x + r + 3, y + r + 4), "#999999")
        d.ellipse(
            (x - r, y - r, x + r, y + r), rng.choice(["#97b487", "#a5bd90", "#b2c796"]), "#7a9973"
        )
        d.ellipse((x - r * 0.75, y - r * 0.75, x + r * 0.35, y + r * 0.35), "#c1d3a4")
    if detail is not None:
        detail.split(6)
        return
    # Lossless WebP keeps grey pixels neutral beside green and blue features.
    OUT.mkdir(exist_ok=True)
    image.resize((1024, 1024), Image.Resampling.BOX).save(OUT / "overview.webp", lossless=True)
    for j in range(6):
        for i in range(6):
            x, y = i * 384 * S, j * 384 * S
            image.crop((x - 2, y - 2, x + 384 * S + 2, y + 384 * S + 2)).save(
                OUT / f"{i}-{j}.webp", lossless=True
            )
    write_details(layers)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("osm", type=Path, nargs="+")
    parser.add_argument("--rgb", type=Path)
    parser.add_argument("--vectors", action="store_true")
    args = parser.parse_args()
    bake(features(args.osm), satellite(args.rgb), args.vectors)
