"""Examples shared with the JavaScript numerical implementation."""

import json
import unittest
from pathlib import Path

import numpy as np

from src.primitives import continuous_speed_coefficients, rollout

CASES = json.loads((Path(__file__).parent / "numerical_contract_cases.json").read_text())


class NumericalContractTests(unittest.TestCase):
    def test_rollouts(self):
        for case in CASES["rollouts"]:
            with self.subTest(case=case["name"]):
                np.testing.assert_allclose(
                    rollout(case["actions"], case["speed"], case["rate"]),
                    case["path"],
                    rtol=1e-12,
                    atol=1e-12,
                )

    def test_speed_conditioning(self):
        fixture = CASES["conditioning"]
        for case in fixture["cases"]:
            with self.subTest(speed=case["speed"]):
                np.testing.assert_allclose(
                    continuous_speed_coefficients(fixture["bank"], case["speed"], 1)[0],
                    case["expected"],
                    rtol=1e-12,
                    atol=1e-12,
                )
