import json
from pathlib import Path
from unittest import TestCase

import numpy as np

from scripts.export_action_error_histogram import rms_jerk
from scripts.export_trajectory_errors import operators, path_jerk, window_metrics

MODELS = Path(__file__).resolve().parents[1] / "data/models"


class TrajectoryErrorTests(TestCase):
    def test_vehicle_frame_jerk(self):
        # At 2 m/s, a curvature change of 0.1 adds 0.4 m/s² lateral acceleration.
        actions = np.array([[[0, 0], [0.3, 0.1]], [[0, 0.1], [0, 0.1]]])
        np.testing.assert_allclose(rms_jerk(actions, [2, 2], 10), [5, 0])

    def test_jerk_histogram_covers_each_window(self):
        report = json.loads((MODELS / "action-error-histogram.json").read_text())
        for counts in report["jerk"]["counts"]:
            self.assertEqual(sum(counts), report["windows"])

    def test_batch_matches_interactive_drive_and_weights_windows_equally(self):
        report = json.loads((MODELS / "action-primitives.json").read_text())
        drive = next(w for w in report["examples"] if w["id"] == 52175)
        actions = np.array(drive["actions"])
        transforms = list(operators(len(actions), [4, 50]))
        # A stationary window contributes zero error but still gets equal weight.
        errors, jerks = window_metrics(
            np.stack([actions, np.zeros_like(actions)]),
            np.array([drive["speed"], 0]),
            report["sample_rate"],
            transforms,
        )
        means = errors.mean(axis=2)
        np.testing.assert_array_equal(jerks[:, :, 1], 0)
        np.testing.assert_allclose(jerks[1, :3, 0], jerks[1, 0, 0])
        expected = np.array([0.05067887258, 0.01568998441, 0.08533650976, 0.02506690796])
        np.testing.assert_allclose(means[0], expected / 2, atol=1e-10)
        np.testing.assert_array_equal(means[1, :3], 0)

    def test_path_jerk_matches_cubic_distance(self):
        t = np.arange(51) / 10
        path = np.column_stack((t + t**3 / 6, np.zeros_like(t)))
        np.testing.assert_allclose(path_jerk(path[None], 10), [1])

    def test_export_covers_same_windows_as_action_histogram(self):
        report = json.loads((MODELS / "trajectory-errors.json").read_text())
        histogram = json.loads((MODELS / "action-error-histogram.json").read_text())
        self.assertEqual(report["windows"], histogram["windows"])
        self.assertEqual(report["windows"], 482970)
        self.assertEqual(report["frames"], 51)
        self.assertEqual(report["rows"][-1]["bytes"], 400)
        self.assertEqual(report["histogram32"]["polynomial"], histogram["counts"][2])
        for counts in report["histogram32"].values():
            self.assertEqual(len(counts), len(histogram["edges_m"]))
            self.assertEqual(sum(counts), report["windows"])
        for row in report["rows"]:
            for key in ("positions", "xyPolynomial", "sampled", "polynomial"):
                self.assertTrue(np.isfinite(row["jerk"][key]) and row["jerk"][key] > 0)
                self.assertTrue(np.isfinite(row[key]) and row[key] >= 0)
