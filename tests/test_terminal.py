"""Check map pairing, the common AV2 grid and completeness before fitting."""

import hashlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from data.models.trajectory_decoder import (
    DURATION,
    compose_trajectories,
    decode_lateral,
    decode_station,
    decode_trajectories,
    load_lateral,
    load_station,
)
from scripts import stream_terminal
from scripts.download_corpus import download
from scripts.learn_terminal import (
    SHAPES,
    U,
    coverage,
    fit_lateral_skews,
    road_windows,
    station_features,
)
from scripts.pack_terminal import pack
from scripts.stream_terminal import eligible, shard


class LateralFitTest(unittest.TestCase):
    def test_three_skews_use_the_training_median(self):
        np.testing.assert_array_equal(
            fit_lateral_skews(np.array([-0.4, 0.1, 0.2, 0.3, 0.6]), 3),
            [0.1, 0.2, 0.3],
        )


def sample(missing=False):
    ticks = np.arange(110)
    if missing:
        ticks[53] = 52
    speed = np.full(110, 10.0)
    speed[[0, 109]] = 0
    table = pa.table(
        dict(
            track_id=["car"] * 110,
            object_type=["vehicle"] * 110,
            timestep=ticks,
            position_x=np.arange(110, dtype=float),
            position_y=np.zeros(110),
            velocity_x=speed,
            velocity_y=np.zeros(110),
            scenario_id=["example"] * 110,
        )
    )
    sink = pa.BufferOutputStream()
    pq.write_table(table, sink)
    return sink.getvalue()


def lane(k):
    return dict(
        id=k,
        lane_type="VEHICLE",
        is_intersection=False,
        successors=[],
        left_neighbor_id=1 if k == 0 else None,
        right_neighbor_id=None if k == 0 else 0,
        centerline=[dict(x=x, y=3.4 * k) for x in range(120)],
    )


class TerminalTests(unittest.TestCase):
    def test_station_features_preserve_weighted_curve_distances(self):
        offsets = np.array([[0, 0], [3, 0], [0, -2], [-4, 1.5]])
        features = station_features(offsets)
        self.assertEqual(features.shape, offsets.shape)
        station = decode_station(offsets, initial_speed=10)
        time = U * DURATION
        # Differentiate the decoded quintics independently of the training basis.
        velocity = np.array(
            [np.polynomial.Polynomial.fit(time, row, 5).deriv()(time) for row in station]
        )
        for i in range(len(offsets)):
            expected = (station - station[i]) ** 2 + 3 * DURATION**2 / 20 * (
                velocity - velocity[i]
            ) ** 2
            np.testing.assert_allclose(
                ((features - features[i]) ** 2).sum(axis=1), expected.sum(axis=1)
            )

    def test_download_matches_chart_and_planner(self):
        features = Path(__file__).resolve().parents[1] / "web/src/features"
        rollout = features / "rollout"
        chart = json.loads((rollout / "terminalCoverage.json").read_text())
        dictionaries = json.loads((rollout / "dictionaries.json").read_text())
        planner = json.loads((features / "planner/terminalStates.json").read_text())
        self.assertEqual(chart["threshold_m"], 2)
        with ZipFile(rollout / "trajectory-dictionaries.zip") as archive:
            schema = json.loads(archive.read("schema.json"))
            self.assertEqual(json.loads(archive.read("metadata.json"))["coverage"], chart)
            self.assertEqual(schema["station_sizes"], chart["sizes"])
            self.assertEqual(schema["lateral_sizes"], chart["timing_counts"])
            with tempfile.TemporaryDirectory() as tmp:
                archive.extractall(tmp)
                default = schema["default"]
                for model, size, count in zip(
                    dictionaries, chart["sizes"], chart["timing_counts"], strict=True
                ):
                    np.testing.assert_array_equal(model["longitudinal"], load_station(size, tmp))
                    np.testing.assert_array_equal(model["skew"], load_lateral(count, tmp))
                np.testing.assert_array_equal(
                    load_station(default["station"], tmp), planner["longitudinal"]
                )
                np.testing.assert_array_equal(
                    load_lateral(default["lateral"], tmp), planner["skew"]
                )
                for size in schema["station_sizes"]:
                    patterns = load_station(size, tmp)
                    station = decode_station(patterns, 12)
                    straight = decode_trajectories(patterns, 12)
                    self.assertEqual(straight.shape, (size, 51, 2))
                    dv, residual = patterns.T
                    np.testing.assert_allclose(station[:, -1], 5 * (12 + dv / 2) + residual)
                    for count in schema["lateral_sizes"]:
                        skews = load_lateral(count, tmp)
                        offset = decode_lateral(skews)
                        left = decode_trajectories(patterns, 12, skews)
                        right = decode_trajectories(patterns, 12, skews, -3.4)
                        self.assertEqual(left.shape, (size * count, 51, 2))
                        np.testing.assert_allclose(left, compose_trajectories(station, offset))
                        np.testing.assert_allclose(right, left * [1, -1])
                        np.testing.assert_allclose(left[:, -1, 1], 3.4)
                        np.testing.assert_allclose(left[::count, :, 0], straight[:, :, 0])

    def test_coverage_requires_one_candidate_within_the_radius_at_every_sample(self):
        actual = np.zeros((1, 102))
        candidates = np.zeros((2, 102))
        candidates[0, 10] = 2
        candidates[1, 51 + 30] = 3
        self.assertEqual(coverage(actual, candidates, [1, 2, 2.1])["matches"], [0, 0, 1])

    def test_verified_cache_skips_network_and_failed_refresh_preserves_local_file(self):
        manifest = {"tag": "terminal-v1", "files": {"windows": hashlib.sha256(b"ok").hexdigest()}}
        with tempfile.TemporaryDirectory() as tmp, patch("scripts.download_corpus.urlopen") as get:
            path = Path(tmp) / "windows"
            get.return_value = io.BytesIO(b"ok")
            download(manifest, path.parent)
            download(manifest, path.parent)
            get.assert_called_once()
            path.write_bytes(b"old")
            get.return_value = io.BytesIO(b"incomplete")
            with self.assertRaisesRegex(ValueError, "Checksum mismatch"):
                download(manifest, path.parent)
            self.assertEqual(path.read_bytes(), b"old")

    def test_exact_cropped_grid(self):
        tracks = eligible(sample(), "example")
        self.assertEqual(len(tracks), 1)
        self.assertEqual(eligible(sample(True), "example"), [])
        rows = list(road_windows({"lane_segments": {"0": lane(0)}}, tracks))
        self.assertEqual([r[1] for r in rows], [5, 15, 25, 35, 45, 55])
        for row in rows:
            self.assertEqual(row[2], 0)
            np.testing.assert_allclose(row[-2], 0, atol=1e-10)
            self.assertEqual(len(row[-1]), 51)

    def test_shift_requires_adjacent_lane_and_recovers_skew(self):
        tracks = eligible(sample(), "example")
        _, xy, vel = tracks[0]
        xy[:51, 1] = 3.4 * SHAPES[80]
        xy[51:, 1] = 3.4
        vel[:, 1] = np.gradient(xy[:, 1], 0.1)
        raw = {"lane_segments": {"0": lane(0), "1": lane(1)}}
        shift = next(road_windows(raw, tracks))
        self.assertEqual(shift[2], 1)
        self.assertAlmostEqual(shift[5], 0.6)
        raw["lane_segments"]["0"]["left_neighbor_id"] = None
        self.assertFalse(any(row[2] for row in road_windows(raw, tracks)))

    def test_resume_and_reject_wrong_index(self):
        pairs = [("example", "source")]
        row = ("example", "source", "car", 5, False, 0, 0, 0, U, U)
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(stream_terminal, "ROOT", Path(tmp)),
            patch.object(stream_terminal, "scenario", return_value=(1, [row])) as fetch,
        ):
            self.assertEqual(shard((0, pairs, 1)), [1, 1, 1, 0])
            self.assertEqual(shard((0, pairs, 1)), [1, 1, 1, 0])
            fetch.assert_called_once()
            self.assertEqual(pack(pairs, Path(tmp))["windows"], 1)
            with self.assertRaises(ValueError):
                pack([("example", "other")], Path(tmp))
            self.assertEqual(pq.read_table(Path(tmp) / "road-windows.parquet").num_rows, 1)
