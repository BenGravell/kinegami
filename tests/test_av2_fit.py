"""Check that browse groups retain observed AV2 exemplars."""

import json
import tempfile
import unittest
from pathlib import Path

import numpy as np

from src.experiments.fit_av2_exemplars import fit_store


class Av2FitTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = Path(folder.name)
        self.output = self.store / "model"
        self.positions = np.zeros((6, 101, 2), dtype="<f4")
        self.positions[:, :, 0] = np.linspace(0, 1, 101) * np.array([4, 5, 6, 40, 41, 43])[:, None]
        self.positions.tofile(self.store / "positions.f32")
        (self.store / "store.json").write_text(json.dumps({"count": 6, "frames": 101}))

    def test_fits_all_paths_and_exports_observed_exemplars(self):
        picked = fit_store(self.store, self.output, clusters=2, batch_size=2)
        self.assertEqual(set(picked), {1, 4})
        model = json.loads((self.output / "model.json").read_text())
        labels = np.asarray(model["memberships"])
        self.assertEqual(labels.tolist(), [labels[0]] * 3 + [labels[3]] * 3)
        self.assertEqual(set(labels), {0, 1})
        np.testing.assert_array_equal(labels[picked], [0, 1])
        np.testing.assert_array_equal(model["features"], self.positions[picked].reshape(2, 202))
        meta = json.loads((self.output / "model-meta.json").read_text())
        self.assertEqual(meta["backend"], "faiss_kmeans")
        self.assertEqual(meta["cluster_sizes"], [3, 3])
        self.assertEqual((self.output / "exemplars.bin").stat().st_size, 2 * 101 * 2 * 2)

    def test_invalid_cluster_count_fails_before_export(self):
        with self.assertRaisesRegex(ValueError, "Cluster count"):
            fit_store(self.store, self.output, clusters=7)
        self.assertFalse(self.output.exists())
