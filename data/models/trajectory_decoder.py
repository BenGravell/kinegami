"""Decode the road-relative trajectory dictionaries with NumPy. See README.md."""

import json
from pathlib import Path

import numpy as np

U = np.linspace(0, 1, 51)
DURATION = 5.0
LANE_WIDTH = 3.4


def _load_model(family, size, directory):
    root = Path(directory) if directory is not None else Path(__file__).resolve().parent
    path = root / family / f"dictionary-{size}.json"
    return np.asarray(json.loads(path.read_text(encoding="utf-8")), dtype=float)


def load_station(size, directory=None):
    """Load N station offsets, each a speed change and distance residual."""
    return _load_model("station", size, directory)


def load_lateral(size, directory=None):
    """Load K lateral skews independently of the station model."""
    return _load_model("lateral", size, directory)


def decode_station(patterns, initial_speed, *, clamp_speed=False):
    """Decode N station offsets into (N, 51) distances from the starting station."""
    if not np.isfinite(initial_speed) or initial_speed < 0:
        raise ValueError("initial_speed must be finite and nonnegative")
    patterns = np.asarray(patterns, dtype=float)
    if patterns.ndim != 2 or patterns.shape[1] != 2 or not np.isfinite(patterns).all():
        raise ValueError("station offsets must be a finite (N, 2) array")
    dv, residual = patterns.T[:, :, None]
    if clamp_speed:
        dv = np.maximum(dv, -initial_speed)
    # Quintic terminal position and velocity bases, with zero boundary accelerations.
    station = (DURATION * dv / 2 + residual) * U**3 * (10 + U * (-15 + 6 * U))
    station += DURATION * dv * U**3 * (-4 + 7 * U - 3 * U**2)
    return station + initial_speed * DURATION * U


def decode_lateral(skews, displacement=LANE_WIDTH):
    """Return (K, 51) lateral offsets in metres, positive to the left."""
    if not np.isfinite(displacement):
        raise ValueError("displacement must be finite")
    skews = np.asarray(skews, dtype=float)
    if skews.ndim != 1 or not np.isfinite(skews).all():
        raise ValueError("skews must be a finite (K,) array")
    k = skews[:, None]
    z = np.exp(k) * U / (1 + np.expm1(k) * U)
    return displacement * z**3 * (10 + z * (-15 + 6 * z))


def compose_trajectories(station, offset):
    """Pair every station curve with every lateral curve, skew varying fastest."""
    paths = np.empty((len(station), len(offset), len(U), 2))
    paths[..., 0] = station[:, None, :]
    paths[..., 1] = offset[None, :, :]
    return paths.reshape(-1, len(U), 2)


def decode_trajectories(
    patterns, initial_speed, skews=None, displacement=LANE_WIDTH, *, clamp_speed=False
):
    """Return (paths, 51, 2) station and offset samples. Omit skews for lane keeping."""
    station = decode_station(patterns, initial_speed, clamp_speed=clamp_speed)
    if skews is None or displacement == 0:
        offset = np.zeros((1, len(U)))
    else:
        offset = decode_lateral(skews, displacement)
    return compose_trajectories(station, offset)
