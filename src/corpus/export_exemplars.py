"""Export the scikit-learn exemplar features for the corpus builder."""

import json
from pathlib import Path

import numpy as np


def export_exemplars(model_path: Path, output: Path) -> int:
    """Write exemplar features as JSON and return their count."""
    with np.load(model_path, allow_pickle=False) as model:
        features = model["features"].astype(np.float32)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps({"features": features.tolist()}, separators=(",", ":")))
    return len(features)
