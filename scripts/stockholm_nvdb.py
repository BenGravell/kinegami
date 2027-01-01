"""Build the Stockholm atlas overlay from Trafikverket's NVDB open API."""

import hashlib
import json
import math
import sys
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

import numpy as np
import requests
import shapely
from rasterio.warp import transform

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".tools" / "nvdb"
SERVICE = "https://api.trafikinfo.trafikverket.se/v2/data.json"
ATLAS = ROOT / "../journey/src/features/planner/atlas/city"


def fetch(name, bounds):
    path = CACHE / f"{name}.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf8"))
    if "--download" not in sys.argv:
        raise FileNotFoundError("Run with --download to cache NVDB data")
    key = (ROOT / ".tools/trafikverket.key").read_text(encoding="utf-8-sig").strip()
    x, y, radius = bounds
    rows = []
    while True:
        root = ET.Element("REQUEST")
        ET.SubElement(root, "LOGIN", authenticationkey=key)
        q = ET.SubElement(
            root,
            "QUERY",
            objecttype=name,
            namespace="Vägdata.NVDB_DK_O",
            schemaversion="1.2",
            orderby="GID",
            limit="5000",
            skip=str(len(rows)),
        )
        f = ET.SubElement(q, "FILTER")
        ET.SubElement(
            f,
            "INTERSECTS",
            shape="center",
            name="Geometry.WKT-WGS84-3D",
            value=f"{18.03+x/56800} {59.3-y/111000}",
            radius=f"{radius+350}m",
        )
        ET.SubElement(q, "EXCLUDE").text = "Geometry.WKT-WGS84-3D"
        r = requests.post(
            SERVICE,
            data=ET.tostring(root, encoding="utf-8"),
            headers={"Content-Type": "text/xml; charset=utf-8"},
            timeout=90,
            allow_redirects=False,
        )
        r.raise_for_status()
        result = r.json()["RESPONSE"]["RESULT"][0]
        if "ERROR" in result:
            raise RuntimeError(f"NVDB rejected the {name} query")
        batch = result[name]
        if not batch:
            break
        if rows and rows[-1]["GID"] >= batch[0]["GID"]:
            raise ValueError("NVDB pagination did not advance")
        rows.extend(batch)
        print(name, len(rows), flush=True)
    if not rows:
        raise ValueError("Empty NVDB response")
    CACHE.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf8")
    return rows


def samples(line):
    for (x, y), (u, v) in zip(line, line[1:], strict=False):
        length = math.hypot(u - x, v - y)
        if not length:
            continue
        dx, dy = (u - x) / length, (v - y) / length
        count = math.ceil(length / 5)
        for j in range(count):
            t = (j + 0.5) / count
            yield x + (u - x) * t, y + (v - y) * t, length / count, dx, dy


def project(points):
    return list(
        zip(
            *transform(
                4326,
                3006,
                [18.03 + x / 56800 for x, y in points],
                [59.3 - y / 111000 for x, y in points],
            ),
            strict=True,
        )
    )


def match(lines, features, field):
    """Match by distance and undirected tangent. Reject conflicting parallel roads."""
    segments = []
    widths = []
    for feature in features:
        if feature["Deleted"]:
            continue
        if field == "Körfältsantal":
            # Use only ordinary lanes or ramps belonging to one carriageway.
            forward = feature.get("Körfält_I_Vägens_Framriktning")
            reverse = feature.get("Körfält_I_Vägens_Bakriktning")
            if bool(forward) == bool(reverse):
                continue
            codes = (forward or reverse).split(";")
            if len(codes) != int(feature[field]) or any(c[:1] not in ("K", "R") for c in codes):
                continue
        geometry = shapely.from_wkt(feature["Geometry"]["WKT-SWEREF99TM-3D"])
        coordinates = shapely.get_coordinates(geometry)
        for a, b in zip(coordinates, coordinates[1:], strict=False):
            if math.dist(a, b) > 0.01:
                segments.append([a, b])
                widths.append(round(float(feature[field]), 1))
    records = [(i, *sample) for i, line in enumerate(lines) for sample in samples(line)]
    way, x, y, length, dx, dy = np.array(records).T
    way = way.astype(int)
    points = shapely.points(x, y)
    candidates = np.zeros(len(points))
    if segments:
        edges = shapely.linestrings(segments)
        ids, idx = shapely.STRtree(edges).query(points, predicate="dwithin", distance=4)
        delta = np.array(segments)[:, 1] - np.array(segments)[:, 0]
        tx, ty = (delta / np.linalg.norm(delta, axis=1)[:, None]).T
        aligned = np.abs(dx[ids] * tx[idx] + dy[ids] * ty[idx]) >= math.cos(math.radians(20))
        ids, idx = ids[aligned], idx[aligned]
        distances = shapely.distance(points[ids], edges[idx])
        nearest = np.full(len(points), np.inf)
        np.minimum.at(nearest, ids, distances)
        close = distances <= nearest[ids] + 1
        ids = ids[close]
        values = np.array(widths)[idx[close]]
        lower = np.full(len(points), np.inf)
        np.minimum.at(lower, ids, values)
        np.maximum.at(candidates, ids, values)
        candidates[lower != candidates] = 0

    votes = [Counter() for line in lines]
    for i, w, distance in zip(way, candidates, length, strict=True):
        if w > 0:
            votes[i][float(w)] += distance
    totals = np.bincount(way, weights=length, minlength=len(lines))
    result = {}
    for i, counts in enumerate(votes):
        if counts:
            width, support = counts.most_common(1)[0]
            if support >= max(8, totals[i] * 0.8):
                result[i] = width
    print(f"Matched samples: {length[candidates>0].sum()/length.sum():.1%} by length")
    print(
        f"Consistent {field}: {len(result)}/{len(lines)} ways, {totals[list(result)].sum()/totals.sum():.1%} by length"
    )
    return result


if __name__ == "__main__":
    atlas = json.loads((ATLAS / "roads.json").read_text(encoding="utf8"))
    nodes = project(atlas["nodes"])
    lines = [[nodes[i] for i in way[3]] for way in atlas["ways"]]
    widths = match(lines, fetch("Vägbredd", atlas["bounds"]), "Bredd")
    lanes = match(lines, fetch("AntalKörfält2", atlas["bounds"]), "Körfältsantal")
    lanes = {
        i: int(v) for i, v in lanes.items() if atlas["ways"][i][2] and len(atlas["ways"][i]) < 5
    }
    data = {
        "source": "Trafikverket NVDB, Vägbredd + AntalKörfält2 (CC0), matched to © OpenStreetMap contributors (ODbL 1.0)",
        "atlas": hashlib.sha256(
            (ATLAS / "roads.json").read_bytes().replace(b"\r\n", b"\n")
        ).hexdigest(),
        "widths": widths,
        "lanes": lanes,
    }
    (ATLAS / "nvdb.json").write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8"
    )
