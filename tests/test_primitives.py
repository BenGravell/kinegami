from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

import numpy as np

from src.primitives import ActionBasis, fit_bases, rollout


class PrimitiveTests(TestCase):
    def test_cubic_round_trip_and_export(self):
        rng = np.random.default_rng(4)
        t = np.linspace(-1, 1, 32)
        actions = np.einsum("nkc,tk->ntc", rng.normal(size=(20, 4, 2)), np.vander(t, 4))
        banks = dict(fit_bases(actions))
        cubic = banks["Independent cubics"]
        single_coefficient = cubic.decode(np.eye(8))
        np.testing.assert_array_equal(single_coefficient[:4, :, 1], 0)
        np.testing.assert_array_equal(single_coefficient[4:, :, 0], 0)
        grid = 2 * (np.arange(32) + 0.5) / 32 - 1
        expected = np.polynomial.legendre.legvander(grid, 3).T
        np.testing.assert_allclose(single_coefficient[:4, :, 0], expected * cubic.scale[0])
        np.testing.assert_allclose(single_coefficient[4:, :, 1], expected * cubic.scale[1])
        self.assertEqual(set(banks), {"Independent cubics"})
        for name in ("Independent cubics",):
            bank = banks[name]
            record = {k: v.tolist() for k, v in vars(bank).items()}
            model = ActionBasis.from_record(record, 8)
            np.testing.assert_allclose(model.decode(model.encode(actions)), actions, atol=1e-9)
            assert model.decode(np.zeros(8)).shape == (32, 2)

    def test_rollout_time_and_initial_speed(self):
        actions = np.zeros((2, 32, 2))
        paths = rollout(actions, [0, 10], 10)
        np.testing.assert_allclose(paths[:, -1], [[0, 0], [31, 0]])

    def test_search_excludes_missing_windows_and_replays_exported_examples(self):
        from src.corpus.columnar import group_table, write_parquet_corpus
        from src.experiments.search_primitives import search

        tmp_path = Path(self.enterContext(TemporaryDirectory()))
        frames, count = 12, 40
        rng = np.random.default_rng(7)
        actions = rng.normal(size=(count, frames, 2)).astype("<f4")
        actions[0:2] = np.nan
        actions[:, :3] = np.nan
        ids = np.arange(count)
        positions = np.zeros((count, frames, 2), dtype=np.int16)
        positions[:, :, 0] = np.arange(frames)
        records = [(str(i // 2 if i < count - 1 else 20), "AV", 0) for i in ids]
        table = group_table(0, ids, np.zeros(count, dtype=np.float32), positions, actions, records)
        corpus = tmp_path / "corpus"
        write_parquet_corpus(
            corpus,
            [(0, table)],
            dict(
                frames=frames, sample_rate_hz=10, position_scale_m=0.05, action_frame_range=[2, 11]
            ),
        )
        report = search(corpus, frames=8)
        assert report["sampled"] == 21
        assert sum(report[k] for k in ("train", "validation", "test")) == 20
        best = report["candidates"][report["selected_index"]]
        assert (best["family"], best["dimensions"]) == ("Independent cubics", 8)
        basis = ActionBasis.from_record(report["banks"][best["family"]], best["dimensions"])
        np.testing.assert_array_equal(basis.decode(np.zeros(8)), np.zeros((8, 2)))
        for sample, z in zip(report["examples"], best["coefficients"], strict=True):
            assert sample["start"] == 3
            np.testing.assert_allclose(basis.encode(sample["actions"]), z)
            np.testing.assert_allclose(sample["positions_m"], positions[sample["id"], 3:11] * 0.05)
