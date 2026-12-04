"""Check early AV2 quality assurance and the packed corpus format."""

import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq

from src.corpus.av2_actions import infer_av2_motion
from src.corpus.build_corpus import (
    FRAMES,
    _normalize,
    normalize_av2_batch,
    pack_store,
    pack_windows,
    window_batches,
    write_feature_store,
)
from src.corpus.columnar import BROWSE_ROWS, ROW_GROUP_SIZE, read_catalog, read_table, sample_values
from src.corpus.corpus_manifest import AV2_FRAMES


class CorpusBuildTests(unittest.TestCase):
    def test_packing_interleaved_batches_preserves_logical_rows_and_browse_prefix(self):
        size = BROWSE_ROWS + 55
        templates = np.zeros((2, FRAMES, 2), dtype=np.float32)
        templates[1, :, 0] = np.arange(FRAMES) * 0.05
        consumed = 0

        def batches():
            nonlocal consumed
            for start in range(0, 2 * size, 155):
                ids = np.arange(start, min(start + 155, 2 * size))
                actions = np.zeros((len(ids), FRAMES, 2), dtype=np.float32)
                actions[:, :, 0] = ids[:, None]
                rows = [(f"scenario-{i}", "AV", 0) for i in ids]
                consumed += len(rows)
                yield templates[ids % 2], None, actions, None, rows

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            model = root / "model.json"
            model.write_text(
                json.dumps(dict(feature_kind="xy", features=templates.reshape(2, -1).tolist())),
                encoding="utf-8",
            )
            out = root / "corpus"
            pack_windows(
                batches(), model, out, av2=False, source_metadata=lambda: {"scenarios": consumed}
            )
            catalog = read_catalog(out)
            self.assertEqual(catalog["source"]["scenarios"], 2 * size)
            self.assertEqual(
                {path.name for path in out.iterdir()},
                {"catalog.parquet", "group-0.parquet", "group-1.parquet"},
            )
            for cluster, group in enumerate(catalog["groups"]):
                path = out / f"group-{cluster}.parquet"
                self.assertEqual((group["start"], group["count"]), (cluster * size, size))
                with pq.ParquetFile(path) as file:
                    self.assertEqual(
                        [file.metadata.row_group(i).num_rows for i in range(file.num_row_groups)],
                        [ROW_GROUP_SIZE, size - ROW_GROUP_SIZE],
                    )
                    table = file.read()
                browse = np.asarray(group["browseRows"])
                logical = np.concatenate((browse, np.setdiff1d(np.arange(size), browse)))
                ids = logical * 2 + cluster
                np.testing.assert_array_equal(table["trajectory_id"].to_numpy(), ids)
                np.testing.assert_array_equal(sample_values(table, "actions", FRAMES)[:, 0, 0], ids)

    def test_reflection_aligns_paths_features_and_recomputed_actions(self):
        t = np.arange(AV2_FRAMES) / 10
        x, y = 4 * t, 0.08 * t**2
        vx, vy = np.full_like(t, 4), 0.16 * t
        # Rotate both mirrored paths to exercise reflection in the source frame.
        rotation = np.array([[0.6, -0.8], [0.8, 0.6]])
        positions = np.stack([np.column_stack((x, sign * y)) @ rotation.T for sign in (1, -1)])
        velocity = np.stack([np.column_stack((vx, sign * vy)) @ rotation.T for sign in (1, -1)])
        p, features, actions, stored_velocity, _ = normalize_av2_batch(
            positions, velocity, [("a", "a", "0"), ("b", "b", "0")]
        )
        self.assertTrue((p[:, -1, 1] > 0).all())
        np.testing.assert_allclose(p[0], p[1], atol=1e-5)
        np.testing.assert_allclose(features[0], features[1], atol=1e-5)
        np.testing.assert_allclose(actions[0], actions[1], atol=1e-5)
        np.testing.assert_allclose(infer_av2_motion(stored_velocity)[1], actions, atol=1e-5)

        t = np.arange(110) / 10
        windows = np.stack(
            [
                np.column_stack((4 * t, sign * 0.08 * t**2, 4 + 0 * t, sign * 0.16 * t))
                for sign in (1, -1)
            ]
        )
        p, features, actions, _, _ = _normalize(windows, [0, 0], [("a",), ("b",)])
        self.assertTrue((p[:, -1, 1] > 0).all())
        np.testing.assert_allclose(p[0], p[1])
        np.testing.assert_allclose(features[0], features[1])
        np.testing.assert_allclose(actions[0], actions[1])

    def test_cropped_velocity_fits_have_one_sided_endpoints_and_signed_curvature(self):
        times = np.arange(AV2_FRAMES) / 10
        velocity = np.zeros((3, AV2_FRAMES, 2), dtype=np.float64)
        velocity[0, :, 0] = 5 + times + 0.1 * times**2
        for row, rate in zip(velocity[1:], [-0.4, 0.4], strict=True):
            row[:] = 4 * np.column_stack((np.cos(rate * times), np.sin(rate * times)))
        _, actions, eligible = infer_av2_motion(velocity)
        self.assertTrue(eligible.all())
        np.testing.assert_allclose(actions[0, :, 0], 1 + 0.2 * times, atol=1e-5)
        np.testing.assert_allclose(actions[1:, 3:-3, 0], 0, atol=1e-5)
        np.testing.assert_allclose(actions[1, :, 1], -0.1, atol=2e-3)
        np.testing.assert_allclose(actions[2, :, 1], 0.1, atol=2e-3)

    def test_store_and_direct_packing_crop_before_quality_checks_and_assignment(self):
        def scenarios():
            def track(name):
                return [
                    (name, i * 100, 50.0, i * 0.4, 0.0, 4.0 + i / 10, np.nan) for i in range(5, 106)
                ]

            valid = track("AV")
            outside = [("AV", i * 100, np.nan, 0, 0, 0, 0) for i in (0, 4, 106, 109)]
            missing = track("missing")
            missing.pop(40)
            duplicate = track("duplicate")
            duplicate.append(duplicate[12])
            spike = track("spike")
            spike[30] = (*spike[30][:5], 60, np.nan)
            stopped = [(*r[:4], 0, 0, np.nan) for r in track("stopped")]
            bad_position = track("position")
            bad_position[7] = (*bad_position[7][:2], np.nan, *bad_position[7][3:])
            yield (
                "scenario",
                list(reversed(valid))
                + outside
                + missing
                + duplicate
                + spike
                + stopped
                + bad_position,
            )

        def batches():
            return window_batches(scenarios(), av2=True)

        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            store, packed, direct = (root / name for name in ("store", "packed", "direct"))
            model_path = root / "model.json"
            write_feature_store(batches(), store, av2=True)
            positions = np.fromfile(store / "positions.f32", dtype="<f4").reshape(1, AV2_FRAMES, 2)
            np.testing.assert_allclose(positions[0, :, 0], 0.4 * np.arange(AV2_FRAMES), rtol=1e-7)
            np.testing.assert_allclose(positions[0, :, 1], 0, atol=1e-12)
            model_path.write_text(
                json.dumps(
                    {
                        "feature_kind": "xy",
                        "features": [positions.ravel().tolist(), [0] * (2 * AV2_FRAMES)],
                        "memberships": [1],
                    }
                ),
                encoding="utf-8",
            )
            pack_store(store, model_path, packed)
            pack_windows(batches(), model_path, direct, av2=True)
            for output, cluster in ((packed, 1), (direct, 0)):
                catalog = read_catalog(output)
                self.assertEqual(catalog["count"], 1)
                self.assertEqual(catalog["frames"], 101)
                self.assertEqual(catalog["timeStart"], 0.5)
                self.assertEqual(catalog["groups"][0]["cluster"], cluster)
                group = read_table(output / f"group-{cluster}.parquet")
                self.assertEqual(group["trajectory_id"].to_pylist(), [0])
                self.assertEqual(group["source_file"].to_pylist(), ["scenario"])
                self.assertEqual(group["track_id"].to_pylist(), ["AV"])
                self.assertEqual(group["start_time_s"].to_pylist(), [0.5])
                np.testing.assert_array_equal(
                    sample_values(group, "positions_q", AV2_FRAMES), np.rint(positions / 0.05)
                )
                self.assertEqual(
                    sample_values(group, "velocity_xy_mps", AV2_FRAMES).tobytes(),
                    (store / "velocity.f32").read_bytes(),
                )
                actions = sample_values(group, "actions", AV2_FRAMES)
                np.testing.assert_allclose(actions[..., 0], 1, atol=1e-5)
                np.testing.assert_allclose(actions[..., 1], 0)
