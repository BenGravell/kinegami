"""Build the city atlas with osmium, shapely, rasterio, numpy and Pillow.
Use --scenery-only to skip writing the road network.
Append --vectors to generate the driving-scale vector tiles instead.

python -m scripts.stockholm_city .tools/city.osm.pbf
Source https://download.bbbike.org/osm/bbbike/Stockholm/Stockholm.osm.pbf
"""

import json
import math
import random
import sys
from pathlib import Path

import numpy as np
import osmium
import rasterio
from PIL import Image, ImageDraw
from shapely import (
    LineString,
    Point,
    Polygon,
    box,
    contains_xy,
    get_parts,
    orient_polygons,
    prepare,
)
from shapely.ops import linemerge, polygonize

from scripts.stockholm_areas import (
    SURFACES,
    draw_polygon,
    draw_shadow,
    lake_lines,
    map_areas,
    polygon_pixels,
)
from scripts.stockholm_map import ESA, OUT
from scripts.stockholm_vectors import ROOT, VectorTile

vector = "--vectors" in sys.argv

LEFT, TOP, SIZE = -3840, -8960, 13056
FRAME = box(LEFT, TOP, LEFT + SIZE, TOP + SIZE)


def xy(lon, lat):
    return round((lon - 18.03) * 56800, 1), round((59.3 - lat) * 111000, 1)


def extract(source, cache):
    ways = (
        osmium.FileProcessor(source)
        .with_locations()
        .with_filter(
            osmium.filter.KeyFilter(
                "highway",
                "natural",
                "building",
                "leisure",
                "landuse",
                "railway",
                "barrier",
                "amenity",
                "water",
            )
        )
    )
    with cache.open("w", encoding="utf8") as file:
        for w in ways:
            if isinstance(w, osmium.osm.Node):
                if w.tags.get("natural") != "tree" and w.tags.get("highway") != "crossing":
                    continue
                points = [(w.id, *xy(w.lon, w.lat))]
            elif isinstance(w, osmium.osm.Way) and len(w.nodes) > 1:
                if not w.nodes[0].location.valid():
                    continue
                a, b = xy(w.nodes[0].lon, w.nodes[0].lat)
                if not (-6000 < a < 11500 and -11000 < b < 6500) and not w.tags.get("natural"):
                    continue
                points = [(n.ref, *xy(n.lon, n.lat)) for n in w.nodes if n.location.valid()]
            elif isinstance(w, osmium.osm.Relation) and w.id == 1433877:
                print(json.dumps(["lake", {}, [m.ref for m in w.members]]), file=file)
                continue
            else:
                continue
            if any(
                LEFT - 500 < x < LEFT + SIZE + 500 and TOP - 500 < y < TOP + SIZE + 500
                for _, x, y in points
            ):
                print(json.dumps([w.id, dict(w.tags), points], ensure_ascii=False), file=file)


source = Path(sys.argv[1])
cache = source.with_suffix(".jsonl")
if not cache.exists() or cache.stat().st_mtime < source.stat().st_mtime:
    extract(source, cache)
print("extracted", flush=True)


def ground():
    path = source.with_suffix(".npy")
    if not path.exists():
        strips = []
        for west, east, tile in [(LEFT, -1704, "017"), (-1704, LEFT + SIZE, "018")]:
            with rasterio.open(ESA.replace("E018", "E" + tile)) as src:
                window = rasterio.windows.from_bounds(
                    18.03 + west / 56800,
                    59.3 - (TOP + SIZE) / 111000,
                    18.03 + east / 56800,
                    59.3 - TOP / 111000,
                    src.transform,
                )
                strips.append(
                    src.read(
                        [1, 2, 3],
                        window=window,
                        out_shape=(3, SIZE // 6, (east - west) // 6),
                        resampling=rasterio.enums.Resampling.bilinear,
                    )
                )
        np.save(path, np.concatenate(strips, axis=2))
    tone = np.clip((np.load(path).mean(axis=0) - 650) / 50, -15, 14)
    return Image.fromarray((226 + tone).astype("uint8"))


base = ground()


lake_ids = next(p for k, t, p in map(json.loads, cache.open(encoding="utf8")) if k == "lake")
shore = list(lake_lines(source, lake_ids, xy))
for _, t, p in map(json.loads, cache.open(encoding="utf8")):
    if t.get("natural") == "coastline" and len(p) > 1:
        shore.append(LineString([a[1:] for a in p]))
polys = list(polygonize(linemerge(shore).intersection(FRAME).union(FRAME.boundary)))
# Rounded up from the smallest circle enclosing the mapped ring and its
# 1.65 km buffer, including the approximate eastern link through Djurgården.
cx, cy, radius = 2000, -2650, 5750
area = Point(cx, cy).buffer(radius, quad_segs=256)
prepare(area)
N = 17
T = SIZE // N
tiles = [[] for _ in range(N * N)]


def add(layer, p, holes=()):
    xs, ys = zip(*p, strict=False)
    for j in range(
        max(0, int((min(ys) - TOP - 10) // T)), min(N, 1 + int((max(ys) - TOP + 10) // T))
    ):
        for i in range(
            max(0, int((min(xs) - LEFT - 10) // T)), min(N, 1 + int((max(xs) - LEFT + 10) // T))
        ):
            tiles[j * N + i].append((layer, p, holes))


for poly in polys:
    if any(poly.contains(Point(*seed)) for seed in [(-2195, -3311), (6802, -4628), (8126, -7343)]):
        add("sea", list(poly.exterior.coords))
        for hole in poly.interiors:
            add("island", list(hole.coords))
nodes = {}
ways: list[tuple[str, str, int, list[int], int | None, float | None]] = []
crossings = set()
outlines = []
for k, t, pts in map(json.loads, cache.open(encoding="utf8")):
    if k == "lake" or not pts:
        continue
    p = [(x, y) for _, x, y in pts]
    h = t.get("highway", "")
    nature = t.get("natural")
    if len(p) == 1:
        if nature == "tree":
            add("tree", p)
        if h == "crossing":
            crossings.add(k)
        continue
    # Draw every mapped crossing, including unmarked ones. Some are tagged
    # only on a pedestrian way, so also match its interior nodes to the roads.
    pedestrian_crossing = t.get("footway") == "crossing" or (
        t.get("cycleway") == "crossing" and t.get("foot") in ("yes", "designated")
    )
    if pedestrian_crossing:
        crossings.update(ref for ref, _, _ in pts[1:-1])
    # A track can also be tagged as a service road. Its drawing must
    # survive access and connectivity checks on the driving graph.
    if (
        t.get("railway") in ("rail", "light_rail", "tram", "subway")
        and t.get("location") != "underground"
        and t.get("tunnel") != "yes"
    ):
        add("rail", p)
    if (
        h.split("_")[0]
        in [
            "motorway",
            "trunk",
            "primary",
            "secondary",
            "tertiary",
            "residential",
            "unclassified",
            "living",
            "service",
        ]
        and t.get("area") != "yes"
    ):
        access = t.get("motorcar", t.get("motor_vehicle", t.get("vehicle", t.get("access"))))
        if (
            access in ("no", "private", "emergency", "agricultural", "forestry")
            or t.get("service") == "parking_aisle"
        ):
            continue
        if not any((x - cx) ** 2 + (y - cy) ** 2 <= radius**2 for x, y in p):
            continue
        ids = []
        for ref, x, y in pts:
            if ids and nodes[ids[-1]] == (x, y):
                continue
            nodes[ref] = (x, y)
            ids.append(ref)
        if len(ids) < 2:
            continue
        direction = t.get("oneway")
        if direction == "-1":
            ids.reverse()
        one = direction in ("yes", "true", "1", "-1") or (
            direction != "no" and (h == "motorway" or t.get("junction") == "roundabout")
        )
        lanes = t.get("lanes", "")
        try:
            width = float(t.get("width", "").removesuffix("m").strip())
        except ValueError:
            width = None
        # Split ways at the circumference. Preserve boundary stubs on two-way
        # roads without connecting separate excursions outside the map.
        runs = []
        run = []
        for a, b in zip(ids, ids[1:], strict=False):
            x, y = nodes[a]
            u, v = nodes[b]
            inside = (x - cx) ** 2 + (y - cy) ** 2 <= radius**2
            next_inside = (u - cx) ** 2 + (v - cy) ** 2 <= radius**2
            if inside and not run:
                run.append(a)
            if inside != next_inside:
                dx, dy = u - x, v - y
                q = dx * dx + dy * dy
                dot = (x - cx) * dx + (y - cy) * dy
                disc = max(0, dot * dot - q * ((x - cx) ** 2 + (y - cy) ** 2 - radius**2))
                f = (-dot + (1 if inside else -1) * math.sqrt(disc)) / q
                cut = (round(x + f * dx, 2), round(y + f * dy, 2))
                if cut not in (nodes[a], nodes[b]):
                    edge = -len(nodes)
                    nodes[edge] = cut
                    run.append(edge)
            if next_inside:
                run.append(b)
            elif run:
                if len(run) > 1:
                    runs.append(run)
                run = []
        if len(run) > 1:
            runs.append(run)
        for part in runs:
            ways.append(
                (
                    h,
                    t.get("name") or t.get("ref", ""),
                    int(one),
                    part,
                    int(lanes) if lanes.isdigit() and 0 < int(lanes) <= 6 and one else None,
                    width,
                )
            )
    elif t.get("location") == "underground" or t.get("tunnel") == "yes":
        continue
    elif t.get("building") not in (None, "no") and len(p) > 3 and p[0] == p[-1]:
        outlines.append(p)
        name = t.get("name")
        add(name if name in ("Avicii Arena", "3Arena") else "roof", p)
    elif h in ("path", "footway", "pedestrian", "cycleway", "steps") and t.get("area") != "yes":
        add("path", p)
    elif t.get("barrier") in ("wall", "fence", "hedge", "retaining_wall", "kerb"):
        add("fence", p)


# Only draw roads reachable from the demo and with a way back for subsequent trips.
def reachable(reverse):
    graph = {n: [] for n in nodes}
    for _, _, one, ids, _, _ in ways:
        for a, b in zip(ids, ids[1:], strict=False):
            if reverse:
                a, b = b, a
            graph[a].append(b)
            if not one:
                graph[b].append(a)
    seen = set()
    stack = [245574814]
    while stack:
        n = stack.pop()
        if n not in seen:
            seen.add(n)
            stack.extend(graph[n])
    return seen


connected = reachable(False) & reachable(True)
idx = {n: i for i, n in enumerate(n for n in nodes if n in connected)}
roads = []
widths = {}
marks = []
for h, name, one, ids, lanes, width in ways:
    run = []
    for j, n in enumerate(ids + [None]):
        if n not in idx:
            if len(run) > 1:
                if width and 2 <= width <= 40:
                    widths[len(roads)] = width
                roads.append([h, name, one, run] + ([lanes] if lanes else []))
            run = []
            continue
        run.append(idx[n])
        if n in crossings:
            a, b = nodes[ids[max(0, j - 1)]], nodes[ids[min(len(ids) - 1, j + 1)]]
            marks.append([*nodes[n], round(math.atan2(b[1] - a[1], b[0] - a[0]), 3)])
            crossings.remove(n)
out = OUT / "city"
out.mkdir(exist_ok=True)
data = dict(
    bounds=[cx, cy, radius],
    crossings=marks,
    attribution="© OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright",
    nodes=[nodes[n] for n in idx],
    ways=roads,
    widths=widths,
)
if not vector and "--scenery-only" not in sys.argv:
    (out / "roads.json").write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8"
    )
print(len(nodes), len(idx), len(roads), flush=True)

if "--roads-only" in sys.argv:
    sys.exit()
areas = map_areas([source], FRAME, outlines, xy)
for roof in areas.pop("extra_roofs"):
    add("roof", roof.exterior.coords, roof.interiors)
for name, shapes in areas.items():
    for shape in shapes:
        add(name, shape.exterior.coords, shape.interiors)


def forest_trees():
    # Sample each patch once, in world coordinates. Distribute the same
    # crowns to every tile they touch, including its gutter and shadows.
    rng = np.random.default_rng(75)
    for shape in areas["wood"]:
        a, b, c, d = shape.bounds
        # Match the original journey's density of one crown per 180 source pixels.
        count = int((c - a) * (d - b) * 9 / 180)
        if not count:
            continue
        u, v = rng.uniform([a, b], [c, d], (count, 2)).T
        mask = contains_xy(shape, u, v)
        for point in zip(u[mask].tolist(), v[mask].tolist(), strict=True):
            add("tree", [point])


def parking_marks(draw, shape):
    # Measure from the full footprint so the stripe phase survives clipping.
    points = list(shape.exterior.coords)
    a, b = max(zip(points, points[1:], strict=False), key=lambda pair: math.dist(*pair))
    length = math.dist(a, b)
    sign = 1 if shape.exterior.is_ccw else -1
    dx, dy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
    for offset in range(8, int(length) - 8, 8):
        x, y = a[0] + dx * offset, a[1] + dy * offset
        draw.line((x, y, x - dy * sign * 12, y + dx * sign * 12), "#eaeaea")


forest_trees()
if vector:
    ROOT.mkdir(exist_ok=True)
    base.save(ROOT / "ground.webp", lossless=True)
overview = Image.new("RGB", (N * 192, N * 192))
for index, features in enumerate(tiles):
    i, j = index % N, index // N
    x, y = LEFT + i * T, TOP + j * T
    if not area.intersects(box(x - 180, y - 180, x + T + 180, y + T + 180)):
        continue
    target = out / f"{i}-{j}.webp"
    if "--reuse-tiles" in sys.argv and target.exists():
        with Image.open(target) as tile:
            overview.paste(
                tile.crop((6, 6, 2310, 2310)).resize((192, 192), Image.Resampling.BOX),
                (192 * i, 192 * j),
            )
        continue
    size = T * 3 + 12
    image = (
        base.crop((i * 128 - 1, j * 128 - 1, i * 128 + 129, j * 128 + 129))
        .resize((size + 24, size + 24), Image.Resampling.BICUBIC)
        .crop((12, 12, size + 12, size + 12))
        .convert("RGB")
    )
    d = VectorTile(size) if vector else ImageDraw.Draw(image)
    layers = {}

    def pixels(points, x=x, y=y):
        return [(round((u - x) * 3) + 6, round((v - y) * 3) + 6) for u, v in points]

    surfaces = {name: [] for name in SURFACES}
    roofs = []
    for layer, p, holes in features:
        if layer in ("roof", "Avicii Arena", "3Arena"):
            roofs.append((Polygon(pixels(p), [pixels(ring.coords) for ring in holes]), layer))
        elif layer in surfaces:
            surfaces[layer].append(Polygon(p, holes))
        else:
            layers.setdefault(layer, []).append(pixels(p))
    for layer, color, edge in [
        ("sea", "#9bc6d3", "#6496a5"),
        ("island", "#dedede", "#6496a5"),
    ]:
        for p in layers.get(layer, []):
            d.polygon(p, color)
            d.line(p, edge, 2)
    # Keep artificial clip edges outside the gutter and preserve islands and clearings.
    clip = box(x - 10, y - 10, x + T + 10, y + T + 10)
    for name, (color, edge) in SURFACES.items():
        for shape in surfaces[name]:
            for part in get_parts(shape.intersection(clip)):
                if part.geom_type != "Polygon" or part.is_empty:
                    continue
                poly = polygon_pixels(part, pixels)
                draw_polygon(d, poly, color)
                for ring in [poly.exterior, *poly.interiors]:
                    d.line(list(ring.coords), edge, 2)
            if name == "parking":
                parking_marks(d, polygon_pixels(shape, pixels))
    for layer, color, width in [
        ("path", "#c4c4c4", 7),
        ("path", "#f5f5f5", 5),
        ("fence", "#a7a7a7", 1),
        ("rail", "#989898", 6),
        ("rail", "#cfcfcf", 3),
    ]:
        for p in layers.get(layer, []):
            d.line(p, color, width)
    for p in layers.get("rail", []):
        line = LineString(p)
        for offset in range(0, int(line.length), 5):
            u, v = line.interpolate(offset).coords[0]
            a, b = line.interpolate(offset + 1).coords[0]
            d.line((u - (b - v) * 4, v + (a - u) * 4, u + (b - v) * 4, v - (a - u) * 4), "#878787")
    # Keep the arena artwork on the same roof geometry at every zoom.
    roofs.sort(key=lambda item: item[1] != "roof")
    for roof, _ in roofs:
        draw_shadow(d, roof)
    for roof, name in roofs:
        a, b = roof.exterior.coords[0]
        rng = random.Random(str((int(a) + x * 3, int(b) + y * 3)))
        fill = rng.choice(["#f3f3f3", "#e9e9e9", "#d6d6d6", "#e1e1e1", "#f8f8f8"])
        if isinstance(d, VectorTile) and name == "roof" and roof.area >= 45 * 9:
            outline = orient_polygons(roof)
            points = list(outline.exterior.coords)
            p, q = max(zip(points, points[1:], strict=False), key=lambda pair: math.dist(*pair))
            angle = round(math.atan2(q[1] - p[1], q[0] - p[0]), 3)
            d.record(points, fill, "#939393", 2, outline.interiors, angle)
        else:
            draw_polygon(d, roof, fill, "#939393", 2)
        if name == "Avicii Arena":
            u, v = roof.centroid.coords[0]
            for r in range(165, 0, -12):
                d.ellipse((u - r, v - r, u + r, v + r), "#f7f7f7", "#cecece", 2)
            continue
        if name == "3Arena":
            field = roof.buffer(-68)
            if field.geom_type == "Polygon" and not field.is_empty:
                d.polygon(list(field.exterior.coords), "#bacba7", "#b2b2b2", 6)
            continue
        inner = roof.buffer(-5)
        if inner.geom_type == "Polygon" and not inner.is_empty:
            for ring in [inner.exterior, *inner.interiors]:
                d.line(list(ring.coords), "#c2c2c2", 2)
    trees = [p[0] for p in layers.get("tree", [])]
    for u, v in trees:
        rng = random.Random(str((u + x * 3, v + y * 3)))
        r = rng.randint(6, 13)
        d.ellipse((u - r + 3, v - r + 4, u + r + 3, v + r + 4), "#999999")
        d.ellipse(
            (u - r, v - r, u + r, v + r), rng.choice(["#97b487", "#a5bd90", "#b2c796"]), "#7a9973"
        )
        d.ellipse((u - r * 0.75, v - r * 0.75, u + r * 0.35, v + r * 0.35), "#c1d3a4")
    if isinstance(d, VectorTile):
        d.save(f"city/{i}-{j}")
        continue
    overview.paste(
        image.crop((6, 6, size - 6, size - 6)).resize((192, 192), Image.Resampling.BOX),
        (192 * i, 192 * j),
    )
    image.save(target, quality=84, method=2)
    print(index, end=" ", flush=True)
if not vector:
    overview.save(out / "overview.webp", quality=90)
    overview.resize((N * 64, N * 64), Image.Resampling.BOX).save(out / "wide.webp", quality=90)
