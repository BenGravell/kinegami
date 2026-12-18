import importlib.util
import json
from pathlib import Path
from unittest import TestCase

import numpy as np

from src.primitives import ActionBasis, curvature_at_speed, rollout

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "action_decoder", ROOT / "data/models/action_decoder.py"
)
assert spec is not None and spec.loader is not None
decoder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(decoder)


class ActionBundleDecoderTests(TestCase):
    def test_download_decoder_matches_existing_model(self):
        bank = json.loads((ROOT / "data/models/continuous-speed-bank.json").read_text())
        rows = np.asarray(bank["coefficients_by_size"]["16"])
        basis = ActionBasis.from_record(bank["decoder"], 8)
        for speed in (0.0, 1.0, 8.0, 20.0):
            actions = decoder.decode_actions(rows, bank, speed)
            expected = basis.decode(
                curvature_at_speed(rows, bank["speed_model"], speed, bank["decoder"])
            )
            np.testing.assert_allclose(actions, expected)
            states = decoder.rollout_actions(actions, speed, bank["sample_rate_hz"])
            path, terminal_speed = rollout(
                expected, speed, bank["sample_rate_hz"], return_terminal_speed=True
            )
            # The reference rollout clamps speed; compare where it never reverses.
            forward = np.all(states[..., 3] >= 0, axis=-1)
            np.testing.assert_allclose(states[forward, :, :2], path[forward], atol=1e-12)
            np.testing.assert_allclose(states[forward, -1, 3], terminal_speed[forward])
            np.testing.assert_allclose(decoder.decode_actions(rows[0], bank, speed), actions[0])
            np.testing.assert_allclose(
                decoder.rollout_actions(actions[0], speed, bank["sample_rate_hz"]), states[0]
            )

    def test_rollout_allows_reverse_velocity(self):
        actions = np.array([[-2.0, 0.0], [0.0, 0.0]])
        states = decoder.rollout_actions(actions, 0.5, 1.0)
        np.testing.assert_allclose(states[-1], [-0.5, 0.0, 0.0, -1.5])
        states = decoder.rollout_actions(np.zeros((2, 2)), -1.0, 1.0)
        np.testing.assert_allclose(states[-1], [-1.0, 0.0, 0.0, -1.0])
