import json
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

import numpy as np

from src.corpus.columnar import read_catalog
from src.experiments.build_continuous_speed_bank import (
    _centroid_actions,
    _xy_features,
    build,
)
from src.experiments.rollout_metrics import coverage_matches, nearest_rollouts, rollout_errors
from src.experiments.search_primitives import orient_windows_left, sample_windows
from src.primitives import (
    ActionBasis,
    continuous_speed_coefficients,
    rollout,
    speed_conditioned_coefficients,
)

ROOT = Path(__file__).resolve().parents[1]


class RolloutDictionaryTests(TestCase):
    def test_xy_features_remove_zero_action_motion_at_each_starting_speed(self):
        speeds = np.array([2.0, 8.0, 0.0])
        time = np.arange(6) / 10
        origins = np.array([[10.0, 4.0], [3.0, 10.0], [0.0, 2.0]])
        paths = np.repeat(origins[:, None, :], len(time), axis=1)
        paths[0, :, 0] += speeds[0] * time
        paths[1, :, 1] += speeds[1] * time
        np.testing.assert_allclose(_xy_features(paths, speeds, 10), 0, atol=1e-12)

    def test_centroid_conversion_restores_starting_speed_and_recovers_actions(self):
        speeds = np.array([4.0, 8.0])
        time = np.arange(51) / 10
        curvature = 0.03
        heading = speeds[1] * curvature * time
        residuals = np.zeros((2, 51, 2))
        residuals[0, :, 0] = time**2
        residuals[1, :, 0] = np.sin(heading) / curvature - speeds[1] * time
        residuals[1, :, 1] = (1 - np.cos(heading)) / curvature
        actions = _centroid_actions(residuals, speeds, 10)
        np.testing.assert_allclose(actions[0, :, 0], 2, atol=1e-9)
        np.testing.assert_allclose(actions[0, :, 1], 0, atol=1e-9)
        np.testing.assert_allclose(actions[1, :, 0], 0, atol=1e-3)
        np.testing.assert_allclose(actions[1, :, 1], curvature, atol=1e-4)

    def test_curvature_reflection_preserves_forward_and_flips_lateral_position(self):
        actions = np.array([[0.1, 0.04], [-0.2, -0.02], [0.0, 0.03], [0.0, 0.0]])
        reflected = actions.copy()
        reflected[:, 1] *= -1
        path = rollout(actions, 3, 1)
        reflected_path = rollout(reflected, 3, 1)
        np.testing.assert_allclose(reflected_path[:, 0], path[:, 0])
        np.testing.assert_allclose(reflected_path[:, 1], -path[:, 1])

    def test_window_orientation_matches_shared_parity_cases(self):
        cases = json.loads((ROOT / "tests/window_orientation_cases.json").read_text())
        for case in cases:
            with self.subTest(case=case["name"]):
                actions = np.array(case["actions"], dtype=float)
                windows = [(0, 0, 0, case["speed"], actions, None)]
                orient_windows_left(windows, case["rate"])
                np.testing.assert_allclose(actions, case["expected_actions"], atol=1e-12)
                np.testing.assert_allclose(
                    rollout(actions, case["speed"], case["rate"]),
                    case["expected_path"],
                    atol=1e-12,
                )

    def test_window_orientation_reflects_actions_and_positions_together(self):
        right = np.array([[0.0, -0.1]] * 6)
        left = np.array([[0.0, 0.1]] * 6)
        positions = np.array([[2.0, 3.0], [2.0, 4.0], [3.0, 5.0]])
        windows = [(0, 0, 0, 1.0, right, positions), (1, 1, 0, 1.0, left, None)]
        orient_windows_left(windows, 1)
        np.testing.assert_array_equal(right, left)
        np.testing.assert_allclose(positions, [[2, 3], [2, 4], [1, 5]])
        self.assertTrue(all(rollout(w[4], w[3], 1)[-1, 1] > 0 for w in windows))

    def test_dictionary_maximum_must_be_at_least_sixteen(self):
        for size in (1, 2, 4, 8):
            with self.assertRaisesRegex(ValueError, "at least 16"):
                build(ROOT / "data/corpus", size=size)

    def test_consecutive_windows_share_boundary_and_use_local_starting_speed(self):
        windows, rate, _ = sample_windows(
            ROOT / "data/corpus", 51, 1, 42, consecutive=2, include_positions=True
        )
        first, second = windows
        self.assertEqual(first[1], second[1])
        self.assertEqual([first[2], second[2]], [0, 50])
        self.assertEqual(first[4][-1, 0], second[4][0, 0])
        self.assertEqual(abs(first[4][-1, 1]), abs(second[4][0, 1]))
        for _, _, _, speed, actions, positions in windows:
            assert positions is not None
            self.assertEqual(len(positions), 51)
            self.assertAlmostEqual(speed, np.linalg.norm(positions[1] - positions[0]) * rate)
            self.assertGreaterEqual(rollout(actions, speed, rate)[-1, 1], 0)

    def test_sliding_windows_include_last_start_and_align_overlapping_samples(self):
        windows, rate, _ = sample_windows(
            ROOT / "data/corpus", 51, 1, 42, consecutive=6, stride_frames=10, include_positions=True
        )
        self.assertEqual(len({window[1] for window in windows}), 1)
        self.assertEqual([window[2] for window in windows], [0, 10, 20, 30, 40, 50])
        for _, _, _, speed, actions, positions in windows:
            assert positions is not None
            self.assertEqual(len(actions), 51)
            self.assertAlmostEqual(speed, np.linalg.norm(positions[1] - positions[0]) * rate)
            self.assertGreaterEqual(rollout(actions, speed, rate)[-1, 1], 0)
        for first, later in zip(windows[:-1], windows[1:], strict=True):
            np.testing.assert_array_equal(np.abs(first[4][10:]), np.abs(later[4][:-10]))

    def test_continuous_bank_scales_curvature_by_inverse_square(self):
        bank = json.loads((ROOT / "data/models/continuous-speed-bank.json").read_text())
        model = bank["speed_model"]
        rows = np.array(bank["coefficients_by_size"]["32"])
        reference_speed = model["reference_speed_mps"]
        reference = continuous_speed_coefficients(bank, reference_speed, 32)
        np.testing.assert_allclose(reference[:, :4], rows[:, :4])
        self.assertLess(np.max(np.abs(reference[:, 4:] - rows[:, 4:])), 0.02)
        doubled = continuous_speed_coefficients(bank, 2 * reference_speed, 32)
        np.testing.assert_array_equal(doubled[:, :4], rows[:, :4])
        np.testing.assert_allclose(doubled[:, 4:], rows[:, 4:] / 4, rtol=0.001, atol=1e-8)
        stopped = continuous_speed_coefficients(bank, 0, 32)
        at_floor = continuous_speed_coefficients(bank, model["minimum_speed_mps"], 32)
        np.testing.assert_array_equal(stopped, at_floor)
        basis = ActionBasis.from_record(bank["decoder"], 8)
        self.assertLessEqual(
            np.abs(basis.decode(stopped)[..., 1]).max(), model["curvature_limit_per_m"]
        )
        self.assertEqual(
            model["curvature_limit_per_m"],
            bank["recorded_kinematics"]["0"]["p99_peak_curvature_per_m"],
        )

    def test_legendre_coefficient_bound_holds_between_samples(self):
        bank = json.loads((ROOT / "data/models/continuous-speed-bank.json").read_text())
        limit = bank["speed_model"]["curvature_limit_per_m"]
        scale = bank["decoder"]["scale"][1]
        x = np.linspace(-1, 1, 10001)
        for speed in (0, 1, 3, 10, 20):
            rows = continuous_speed_coefficients(bank, speed, 128)
            bounds = scale * np.abs(rows[:, 4:]).sum(axis=1)
            self.assertTrue(np.all(bounds <= limit + 1e-12))
            curves = scale * np.polynomial.legendre.legvander(x, 3) @ rows[:, 4:].T
            self.assertLessEqual(np.max(np.abs(curves)), limit + 1e-12)

    def test_speed_conditioned_export_routes_and_preserves_mirrored_prefixes(self):
        bank = json.loads((ROOT / "data/models/speed-conditioned-bank.json").read_text())
        thresholds = bank["speed_thresholds_mps"]
        self.assertEqual(len(bank["coefficients"]), len(thresholds) + 1)
        self.assertEqual(thresholds, sorted(set(thresholds)))
        for i, initial_speed in enumerate([0, *thresholds]):
            rows = speed_conditioned_coefficients(bank, initial_speed, bank["levels"][-1])
            np.testing.assert_array_equal(rows, bank["coefficients"][i])
            np.testing.assert_array_equal(rows[0], np.zeros(8))
            for size in bank["levels"]:
                prefix = {tuple(row) for row in rows[:size]}
                self.assertEqual(len(prefix), size)
                for row in rows[:size]:
                    self.assertIn(tuple(np.r_[row[:4], -row[4:]]), prefix)
        for scores in bank["test_scores"].values():
            for record in scores.values():
                self.assertEqual(
                    sum(r["count"] for r in record["by_speed_band"].values()), bank["test"]
                )

    def test_match_uses_maximum_position_error_and_excludes_threshold(self):
        candidates = np.zeros((4, 2, 2))
        candidates[1, :, 0] = 2
        candidates[2, :, 0] = 4
        candidates[3, :, 0] = 6
        reference = candidates[[0]]
        errors = rollout_errors(candidates, reference, np.array([0.0]), 1, 2)
        np.testing.assert_allclose(errors[:, 0], [0, 0.5, 1, 1.5])
        # A 2 m/s terminal-speed difference is irrelevant; exactly 2 m fails.
        np.testing.assert_array_equal(errors[:, 0] < 1, [True, True, False, False])

    def test_maximum_error_includes_every_sample(self):
        references = np.zeros((1, 51, 2))
        candidates = np.zeros((2, 51, 2))
        candidates[0, -1, 0] = 2
        candidates[1, 25, 0] = 1.9
        with patch("src.experiments.rollout_metrics.rollout", side_effect=[references, candidates]):
            errors = rollout_errors(candidates, references, np.array([1.0]), 10, 2)
        np.testing.assert_array_equal(errors[:, 0] < 1, [False, True])

    def test_independent_coverage_can_lose_a_match_at_a_larger_size(self):
        reference = np.zeros((1, 2, 2))
        faster = np.zeros((2, 2, 2))
        faster[:, :, 0] = [np.full(2, 8), np.full(2, 12)]
        speeds = np.array([3.0])
        banks = {1: reference, 2: faster}

        def decode(rows, speed):
            return rows

        _, errors, _ = nearest_rollouts(banks, reference, speeds, 1, decode, 1)
        np.testing.assert_array_equal(errors[:, 0] < 1, [True, False])
        matches = coverage_matches(banks, rollout(reference, speeds, 1), speeds, 1, decode, 1)
        np.testing.assert_array_equal(matches, errors < 1)

    def test_exported_independent_dictionaries(self):
        bank = json.loads((ROOT / "data/models/continuous-speed-bank.json").read_text())
        self.assertEqual(bank["max_path_error_threshold_m"], 2)
        self.assertEqual(bank["fitter"], "faiss_kmeans")
        self.assertEqual(bank["kmeans"]["features"], "xy_minus_zero_action_rollout")
        self.assertEqual(bank["kmeans"]["fit_windows"], bank["corpus_windows"])
        self.assertEqual(bank["selected_model"], "inverse_square_soft_curvature_limit")
        catalog = read_catalog(ROOT / "data/corpus")
        self.assertEqual(
            bank["corpus_trajectories"], sum(group["count"] for group in catalog["groups"])
        )
        self.assertEqual(bank["window_stride_frames"], bank["sample_rate_hz"])
        self.assertEqual(bank["windows_per_trajectory"], 6)
        self.assertEqual(bank["corpus_windows"], 6 * bank["corpus_trajectories"])
        histogram = json.loads((ROOT / "data/models/action-error-histogram.json").read_text())
        self.assertEqual(histogram["windows"], bank["corpus_windows"])
        self.assertTrue(all(sum(counts) == histogram["windows"] for counts in histogram["counts"]))
        raster = json.loads((ROOT / "web/src/assets/story-raster.json").read_text())
        self.assertEqual(raster["windowCount"], bank["corpus_windows"])
        self.assertEqual(raster["windowStrideFrames"], bank["window_stride_frames"])
        self.assertEqual(bank["levels"], [16 * 2**i for i in range(len(bank["levels"]))])
        for size in bank["levels"]:
            image = ROOT / f"web/src/assets/coverage/{size}.png"
            self.assertEqual(image.read_bytes()[:8], b"\x89PNG\r\n\x1a\n")
        fitted = bank["coefficients_by_size"]
        self.assertEqual(set(map(int, fitted)), set(bank["levels"]))
        self.assertFalse(set(map(tuple, fitted["32"])).issubset(map(tuple, fitted["128"])))
        basis = ActionBasis.from_record(bank["decoder"], 8)
        for size in bank["levels"]:
            rows = np.asarray(fitted[str(size)])
            self.assertEqual(rows.shape, (size, 8))
            self.assertEqual(len(np.unique(rows, axis=0)), size)
            paths = rollout(basis.decode(rows), 5, bank["sample_rate_hz"])
            self.assertEqual(paths.shape, (size, bank["frames"], 2))
            self.assertTrue(np.isfinite(paths).all())
            reference_paths = rollout(
                basis.decode(rows),
                bank["speed_model"]["reference_speed_mps"],
                bank["sample_rate_hz"],
            )
            self.assertTrue(np.all(reference_paths[:, -1, 1] >= 0))
            score = bank["coverage_scores"][str(size)]
            self.assertEqual(score["count"], bank["corpus_windows"])
            self.assertEqual(
                score["covered"], sum(b["covered"] for b in score["by_speed_band"].values())
            )
            for row in rows:
                reflected = np.r_[row[:4], -row[4:]]
                if not np.array_equal(row, reflected):
                    self.assertFalse(np.any(np.all(rows == reflected, axis=1)))

        # Check that the viewer's default dictionary still represents near-straight driving.
        paths = rollout(
            basis.decode(continuous_speed_coefficients(bank, 8, 128)), 8, bank["sample_rate_hz"]
        )
        visible_forward = (paths[:, -1, 0] > 24) & (paths[:, -1, 1] >= 0)
        self.assertTrue(visible_forward.any())
        self.assertLess(np.abs(paths[visible_forward, :, 1]).max(axis=1).min(), 0.5)
