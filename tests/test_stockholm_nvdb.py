import unittest

from scripts.stockholm_nvdb import match


def record(wkt, width):
    return {"Geometry": {"WKT-SWEREF99TM-3D": wkt}, "Bredd": width, "Deleted": False}


class StockholmWidths(unittest.TestCase):
    def test_reversed_and_duplicate_geometry_with_crossing(self):
        road = record("LINESTRING (20 1, 0 1)", 6.5)
        crossing = record("LINESTRING (10 -20, 10 20)", 12)
        lines = [[(0, 0), (20, 0)], [(0, 9), (20, 9)]]
        self.assertEqual(match(lines, [road, road, crossing], "Bredd"), {0: 6.5})

    def test_parallel_conflict_and_partial_coverage(self):
        a = record("LINESTRING (0 1, 20 1)", 6)
        b = record("LINESTRING (0 -1, 20 -1)", 9)
        lines = [[(0, 0), (20, 0)]]
        self.assertEqual(match(lines, [a, b], "Bredd"), {})
        self.assertEqual(match([[(0, 0), (50, 0)]], [a], "Bredd"), {})

    def test_mixed_directions_do_not_become_extra_lanes(self):
        a = record("LINESTRING (0 0, 20 0)", 6)
        a["Körfältsantal"] = "2"
        a["Körfält_I_Vägens_Framriktning"] = "K1"
        a["Körfält_I_Vägens_Bakriktning"] = "K1"
        lines = [[(0, 0), (20, 0)]]
        self.assertEqual(match(lines, [a], "Körfältsantal"), {})
        del a["Körfält_I_Vägens_Bakriktning"]
        a["Körfält_I_Vägens_Framriktning"] = "K1;K2"
        self.assertEqual(match(lines, [a], "Körfältsantal"), {0: 2})
