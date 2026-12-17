import json
from pathlib import Path
from unittest import TestCase

import numpy as np

from scripts.export_trajectory_errors import operators, window_errors

MODELS = Path(__file__).resolve().parents[1] / "data/models"


class TrajectoryErrorTests(TestCase):
    def test_batch_matches_interactive_drive_and_weights_windows_equally(self):
        report = json.loads((MODELS / "action-primitives.json").read_text())
        drive = next(w for w in report["examples"] if w["id"] == 52175)
        actions = np.array(drive["actions"])
        transforms = list(operators(len(actions), [4, 50]))
        # A stationary window contributes zero error but still gets equal weight.
        means = window_errors(
            np.stack([actions, np.zeros_like(actions)]),
            np.array([drive["speed"], 0]),
            report["sample_rate"],
            transforms,
        ).mean(axis=2)
        expected = np.array([0.05067887258, 0.01568998441, 0.08533650976, 0.02506690796])
        np.testing.assert_allclose(means[0], expected / 2, atol=1e-10)
        np.testing.assert_array_equal(means[1, :3], 0)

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
                self.assertTrue(np.isfinite(row[key]) and row[key] >= 0)
