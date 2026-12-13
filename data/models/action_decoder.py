"""Decode the downloaded action dictionaries and integrate their trajectories.

Requires NumPy. See README.md in the downloaded bundle for examples.
"""

import json
from pathlib import Path

import numpy as np


def load_dictionary(size, directory=None):
    """Load a dictionary and its shared schema from an extracted bundle."""
    directory = Path(directory) if directory is not None else Path(__file__).resolve().parent
    with (directory / "schema.json").open(encoding="utf-8") as file:
        schema = json.load(file)
    with (directory / f"dictionary-{size}.json").open(encoding="utf-8") as file:
        coefficients = json.load(file)
    return schema, np.asarray(coefficients, dtype=float)


def decode_actions(coefficients, schema, initial_speed):
    """Return (..., frames, 2) acceleration and curvature samples at initial_speed."""
    if not np.isfinite(initial_speed) or initial_speed < 0:
        raise ValueError("initial_speed must be finite and nonnegative")
    coefficients = np.asarray(coefficients, dtype=float)
    if coefficients.ndim < 1 or coefficients.shape[-1] != 8 or not np.isfinite(coefficients).all():
        raise ValueError("coefficients must be finite with a final dimension of 8")
    model, decoder = schema["speed_model"], schema["decoder"]
    gain = (model["reference_speed_mps"] / max(model["minimum_speed_mps"], initial_speed)) ** 2
    bound = decoder["scale"][1] * np.abs(coefficients[..., 4:]).sum(axis=-1)
    gain = gain / (1 + (gain * bound / model["curvature_limit_per_m"]) ** 4) ** 0.25
    adjusted = coefficients.copy()
    adjusted[..., 4:] *= np.expand_dims(gain, -1)
    offset = np.asarray(decoder["offset"], dtype=float)
    modes = np.asarray(decoder["modes"], dtype=float)
    return offset + (adjusted @ modes).reshape(*adjusted.shape[:-1], *offset.shape)


def rollout_actions(actions, initial_speed, sample_rate_hz):
    """Integrate (..., frames, 2) actions into (..., frames, 4) x, y, yaw, v states."""
    if not np.isfinite(initial_speed) or initial_speed < 0:
        raise ValueError("initial_speed must be finite and nonnegative")
    if not np.isfinite(sample_rate_hz) or sample_rate_hz <= 0:
        raise ValueError("sample_rate_hz must be finite and positive")
    actions = np.asarray(actions, dtype=float)
    if (
        actions.ndim < 2
        or actions.shape[-1] != 2
        or actions.shape[-2] < 1
        or not np.isfinite(actions).all()
    ):
        raise ValueError("actions must be finite with shape (..., frames, 2)")
    states = np.zeros((*actions.shape[:-1], 4), dtype=float)
    states[..., 0, 3] = initial_speed
    dt = 1.0 / sample_rate_hz
    for t in range(actions.shape[-2] - 1):
        x, y, yaw, speed = np.moveaxis(states[..., t, :], -1, 0)
        acceleration, curvature = np.moveaxis(actions[..., t, :], -1, 0)
        next_speed = np.maximum(0, speed + acceleration * dt)
        distance = (speed + next_speed) * dt / 2
        turn = distance * curvature
        states[..., t + 1, 0] = x + distance * np.cos(yaw + turn / 2)
        states[..., t + 1, 1] = y + distance * np.sin(yaw + turn / 2)
        states[..., t + 1, 2] = yaw + turn
        states[..., t + 1, 3] = next_speed
    return states
