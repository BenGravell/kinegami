"""Reusable local polynomial derivative stencils."""

from functools import lru_cache

import numpy as np


@lru_cache(maxsize=32)
def _derivative_weights(frames: int, width: int, degree: int, sample_rate: float):
    """Reusable local-fit stencils, independent of the trajectory batch."""
    starts = []
    weights = []
    for i in range(frames):
        start = min(max(0, i - width // 2), frames - width)
        offsets = (np.arange(start, start + width) - i) / sample_rate
        fit = np.linalg.pinv(np.vander(offsets, degree + 1, increasing=True))
        starts.append(start)
        weights.append((fit[1], 2 * fit[2]))
    return tuple(starts), tuple(weights)
