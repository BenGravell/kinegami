import tempfile
import unittest
from pathlib import Path

import numpy as np

from src.corpus.columnar import (
    BROWSE_ROWS,
    group_table,
    read_catalog,
    read_table,
    write_parquet_corpus,
)


class ParquetCorpusTests(unittest.TestCase):
    def test_browse_rows_are_contiguous_and_cover_the_group_without_duplication(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "parquet"
            frames = 3
            count = BROWSE_ROWS + 23
            ids = np.arange(count)
            positions = np.zeros((count, frames, 2), dtype=np.int16)
            positions[:, 1, 0] = ids % 100
            positions[-1, 2] = (20, 40)
            actions = np.zeros((count, frames, 2), dtype="<f4")
            actions[:, 1, 0] = np.arange(count)
            actions[0, 0] = (-0.0, np.nan)
            records = [(str(i), "AV", 0.5) for i in ids]
            table = group_table(
                0, ids, np.zeros(count, dtype=np.float32), positions, actions, records
            )
            write_parquet_corpus(
                output,
                [(0, table)],
                dict(
                    frames=frames,
                    sample_rate_hz=10,
                    position_scale_m=0.05,
                    action_frame_range=[1, 2],
                ),
            )
            catalog = read_catalog(output)
            self.assertNotIn("hull", catalog)
            group = catalog["groups"][0]
            table = read_table(output / "group-0.parquet")
            ids = table["trajectory_id"].to_numpy()
            browse = np.asarray(group["browseRows"])
            np.testing.assert_array_equal(ids[:BROWSE_ROWS], browse)
            np.testing.assert_array_equal(ids[BROWSE_ROWS:], np.setdiff1d(np.arange(count), browse))
            np.testing.assert_array_equal(group["medianPositions_q"], np.median(positions, axis=0))
            self.assertEqual((catalog["actionStart"], catalog["actionEnd"]), (1, 2))
            restored = table["actions"].combine_chunks().values.to_numpy()
            self.assertEqual(restored.tobytes(), actions[ids].tobytes())
