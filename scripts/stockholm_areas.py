"""Assemble and paint OSM polygons for both Stockholm sheets."""

import osmium
from PIL import Image, ImageDraw
from shapely import (
    LineString,
    Polygon,
    STRtree,
    get_parts,
    orient_polygons,
    set_precision,
    union_all,
)

from scripts.stockholm_vectors import VectorTile

SURFACES = {
    "green": ("#cdd9b9", "#bbc9ac"),
    "wood": ("#b6cba8", "#a7bda0"),
    "rock": ("#d5d2cd", "#c5c2bc"),
    "beach": ("#e9dfc3", "#d9cdb1"),
    "water": ("#9bc6d3", "#6496a5"),
    "paving": ("#efede9", "#c9c7c3"),
    "parking": ("#cccccc", "#b5b5b5"),
    "deck": ("#d8d2c8", "#b5afa6"),
    "platform": ("#d9d7d4", "#aca9a6"),
}
MIN_AREA = 45  # Square metres, matching the minimum for detailed roof seams.


def lake_lines(source, ids, xy):
    # Mälaren extends beyond the extract. Its untagged member ways still
    # delimit the visible water when closed against the frame.
    for w in (
        osmium.FileProcessor(source)
        .with_locations()
        .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
        .with_filter(osmium.filter.IdFilter(ids))
    ):
        if not isinstance(w, osmium.osm.Way):
            continue
        p = [xy(n.lon, n.lat) for n in w.nodes if n.location.valid()]
        if len(p) > 1:
            yield LineString(p)


def surface(tags, *, relation=False):
    natural = tags.get("natural")
    land = tags.get("landuse")
    leisure = tags.get("leisure")
    amenity = tags.get("amenity")
    highway = tags.get("highway")
    man_made = tags.get("man_made")
    if natural == "water" or tags.get("waterway") in ("riverbank", "dock"):
        return "water"
    if land == "forest" or natural == "wood":
        return "wood"
    if (
        natural in ("scrub", "grassland", "shrubbery", "wetland")
        or leisure in ("park", "garden", "pitch", "playground", "dog_park")
        or land
        in ("grass", "meadow", "recreation_ground", "village_green", "cemetery", "allotments")
        or amenity == "grave_yard"
    ):
        return "green"
    if natural in ("bare_rock", "rock", "scree"):
        return "rock"
    if natural in ("beach", "sand"):
        return "beach"
    if leisure in ("swimming_pool", "paddling_pool") or amenity == "fountain":
        return "water"
    if man_made in ("pier", "bridge", "quay", "quai", "breakwater"):
        return "deck"
    if tags.get("railway") == "platform" or highway == "platform":
        return "platform"
    if amenity in ("parking", "parking_space") and tags.get("parking") != "underground":
        return "parking"
    if (
        tags.get("place") == "square"
        or amenity == "marketplace"
        or man_made == "courtyard"
        or (
            highway in ("pedestrian", "footway", "cycleway", "path")
            and (relation or tags.get("area") == "yes")
        )
        or tags.get("area:highway") in ("pedestrian", "footway", "cycleway", "path")
    ):
        return "paving"
    return None


def map_areas(files, frame, outlines, xy):
    # Osmium stitches split ways and associates each courtyard with its outer ring.
    relations = {}
    parts = {}
    surfaces = {name: {} for name in SURFACES}
    for source in files:
        areas = (
            osmium.FileProcessor(source)
            .with_locations()
            .with_areas()
            .with_filter(osmium.filter.EntityFilter(osmium.osm.AREA))
            .with_filter(
                osmium.filter.KeyFilter(
                    "building",
                    "building:part",
                    "natural",
                    "landuse",
                    "leisure",
                    "amenity",
                    "highway",
                    "area:highway",
                    "man_made",
                    "railway",
                    "place",
                    "waterway",
                )
            )
        )
        for area in areas:
            if not isinstance(area, osmium.osm.Area):
                continue
            tags = area.tags
            if tags.get("location") == "underground" or tags.get("tunnel") == "yes":
                continue
            building = tags.get("building")
            if building and building != "no":
                if area.from_way():
                    continue
                target = relations
            elif tags.get("building:part") not in (None, "no"):
                target = parts
            else:
                layer = surface(tags, relation=not area.from_way())
                if layer is None or tags.get("area") == "no":
                    continue
                target = surfaces[layer]
            for index, outer in enumerate(area.outer_rings()):
                rings = [
                    [xy(n.lon, n.lat) for n in ring] for ring in [outer, *area.inner_rings(outer)]
                ]
                shape = Polygon(rings[0], rings[1:])
                if not shape.intersects(frame):
                    continue
                if not shape.is_valid:
                    shape = shape.buffer(0)
                for part_index, polygon in enumerate(get_parts(shape)):
                    if polygon.is_empty:
                        continue
                    if target is not relations and target is not parts and polygon.area < MIN_AREA:
                        continue
                    target[area.id, index, part_index] = polygon

    layers = {name: list(features.values()) for name, features in surfaces.items()}
    layers["extra_roofs"] = list(extra_roofs(outlines, relations.values(), parts.values()))
    return layers


def extra_roofs(outlines, relations, parts):
    # Overlapping extracts and tagged outer ways can supply the same building twice.
    covered = [Polygon(p).buffer(0) for p in outlines]
    tree = STRtree(covered)
    for shape in relations:
        if not len(tree.query(shape, predicate="within")):
            yield shape
            covered.append(shape)

    # Parts usually describe different heights of an existing roof. Only paint
    # their uncovered footprint, including parts that have no parent outline.
    tree = STRtree(covered)
    for part in parts:
        neighbors = tree.query(part, predicate="intersects")
        if len(neighbors):
            part = part.difference(union_all(tree.geometries[neighbors]))
        # Subtraction can leave slivers that collapse when snapped to the 3 px/m grid.
        for shape in get_parts(part):
            if shape.geom_type != "Polygon" or shape.area < 1:
                continue
            snapped = polygon_pixels(
                shape, lambda points: [(round(x * 3), round(y * 3)) for x, y in points]
            )
            if not snapped.is_valid or not set_precision(shape, 1 / 3, mode="pointwise").is_valid:
                shape = set_precision(shape, 1 / 3)
            for polygon in get_parts(shape):
                if polygon.geom_type == "Polygon" and polygon.area >= 1:
                    yield polygon


def polygon_pixels(shape, pixels):
    return Polygon(pixels(shape.exterior.coords), [pixels(ring.coords) for ring in shape.interiors])


def draw_shadow(draw, shape):
    shadow = polygon_pixels(shape, lambda points: [(x + 5, y + 8) for x, y in points])
    draw_polygon(draw, shadow, "#ababab")


def draw_polygon(draw, shape, fill, outline=None, width=1):
    if not shape.interiors:
        draw.polygon(list(shape.exterior.coords), fill, outline, width)
        return
    if isinstance(draw, VectorTile):
        # Canvas uses nonzero winding. Reverse the holes relative to the shell.
        shape = orient_polygons(shape)
        draw.record(list(shape.exterior.coords), fill, outline, width, shape.interiors)
        return
    left, top, right, bottom = map(round, shape.bounds)
    mask = Image.new("1", (right - left + 1, bottom - top + 1))
    stencil = ImageDraw.Draw(mask)
    for index, ring in enumerate([shape.exterior, *shape.interiors]):
        stencil.polygon([(x - left, y - top) for x, y in ring.coords], index == 0)
    draw.bitmap((left, top), mask, fill)
    if outline:
        for ring in [shape.exterior, *shape.interiors]:
            draw.line(list(ring.coords), outline, width)
