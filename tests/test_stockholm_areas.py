import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageDraw
from shapely import box

from scripts.stockholm_areas import draw_polygon, map_areas, polygon_pixels
from scripts.stockholm_vectors import VectorTile


class StockholmAreas(unittest.TestCase):
    def test_plaza_relation_with_hole_and_small_street_features(self):
        # A pedestrian multipolygon can omit area=yes. Its two outer ways
        # join around a courtyard, while a nearby small pier stays unfilled.
        points = [(1, 1), (21, 1), (21, 21), (1, 21), (5, 5), (10, 5), (10, 10), (5, 10)]
        nodes = [f'<node id="{i}" lon="{x}" lat="{y}"/>' for i, (x, y) in enumerate(points, 1)]
        ways = [
            '<way id="1"><nd ref="1"/><nd ref="2"/><nd ref="3"/></way>',
            '<way id="2"><nd ref="3"/><nd ref="4"/><nd ref="1"/></way>',
            '<way id="3"><nd ref="5"/><nd ref="6"/><nd ref="7"/><nd ref="8"/><nd ref="5"/>'
            '<tag k="man_made" v="pier"/></way>',
            '<way id="4"><nd ref="1"/><nd ref="2"/><nd ref="3"/><nd ref="4"/><nd ref="1"/>'
            '<tag k="highway" v="footway"/></way>',
        ]
        relation = (
            '<relation id="1"><member type="way" ref="1" role="outer"/>'
            '<member type="way" ref="2" role="outer"/><member type="way" ref="3" role="inner"/>'
            '<tag k="type" v="multipolygon"/><tag k="highway" v="pedestrian"/></relation>'
        )
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "plaza.osm"
            path.write_text('<osm version="0.6">' + "".join(nodes + ways) + relation + "</osm>")
            layers = map_areas([path], box(0, 0, 30, 30), [], lambda x, y: (x, y))
        self.assertEqual(len(layers["paving"]), 1)
        self.assertEqual(layers["deck"], [])
        shape = polygon_pixels(layers["paving"][0], lambda points: list(points))
        image = Image.new("L", (30, 30))
        draw_polygon(ImageDraw.Draw(image), shape, 255)
        self.assertEqual(image.getpixel((3, 3)), 255)
        self.assertEqual(image.getpixel((7, 7)), 0)
        tile = VectorTile(30)
        draw_polygon(tile, shape, "#efede9")
        self.assertEqual(tile.commands[0][7].count("M"), 2)
