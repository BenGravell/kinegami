"""Linear action primitives on a fixed time grid. Actions are (acceleration, curvature)."""

from dataclasses import dataclass
from functools import cached_property
from typing import Literal, overload

import numpy as np


def speed_conditioned_coefficients(bank, initial_speed, size):
    """Return one nested prefix; a speed equal to a threshold enters the upper bank."""
    if not np.isfinite(initial_speed) or initial_speed < 0:
        raise ValueError("Initial speed must be finite and nonnegative")
    region = np.searchsorted(bank["speed_thresholds_mps"], initial_speed, side="right")
    coefficients = bank["coefficients"][region]
    if not 1 <= size <= len(coefficients):
        raise ValueError("Requested prefix is outside the bank")
    return np.asarray(coefficients[:size])


def curvature_at_speed(coefficients, model, initial_speed, decoder=None):
    if not np.isfinite(initial_speed) or initial_speed < 0:
        raise ValueError("Initial speed must be finite and nonnegative")
    effective_speed = max(initial_speed, model["minimum_speed_mps"])
    adjusted = np.array(coefficients, dtype=float, copy=True)
    gain = (model["reference_speed_mps"] / effective_speed) ** 2
    if "curvature_limit_per_m" in model:
        if decoder is None:
            raise ValueError("Decoder is required for the curvature limit")
        # |P_n(x)| <= 1 on [-1, 1], including between decoder samples.
        bound = decoder["scale"][1] * np.sum(np.abs(adjusted[..., 4:]), axis=-1)
        ratio = gain * bound / model["curvature_limit_per_m"]
        gain = gain / (1 + ratio**4) ** 0.25
        gain = np.expand_dims(gain, -1)
    adjusted[..., 4:] *= gain
    return adjusted


def coefficients_for_size(bank, size):
    """Read an independently fitted dictionary."""
    banks = bank["coefficients_by_size"]
    rows = banks.get(str(size), banks.get(size))
    if rows is None:
        raise ValueError(f"No dictionary fitted for {size} candidates")
    return rows


def continuous_speed_coefficients(bank, initial_speed, size):
    """Adjust a dictionary's curvature continuously at the supplied speed."""
    return curvature_at_speed(
        coefficients_for_size(bank, size), bank["speed_model"], initial_speed, bank.get("decoder")
    )


@dataclass
class ActionBasis:
    """Rows of modes and offset are in physical units, flattened in time-major order."""

    offset: np.ndarray
    modes: np.ndarray
    scale: np.ndarray

    @cached_property
    def projection(self):
        weighted_modes = self.modes / np.tile(self.scale, len(self.offset))
        return np.linalg.pinv(weighted_modes)

    def encode(self, actions):
        actions = np.asarray(actions)
        if actions.shape[-2:] != self.offset.shape or not np.isfinite(actions).all():
            raise ValueError("Expected finite actions matching the decoder time grid")
        residual = (actions - self.offset) / self.scale
        return residual.reshape(*actions.shape[:-2], -1) @ self.projection

    def decode(self, coefficients):
        decoded = np.asarray(coefficients) @ self.modes
        return self.offset + decoded.reshape(*decoded.shape[:-1], *self.offset.shape)

    @classmethod
    def from_record(cls, record, dimensions):
        if not 1 <= dimensions <= len(record["modes"]):
            raise ValueError("Invalid decoder dimension")
        return cls(
            np.asarray(record["offset"]),
            np.asarray(record["modes"][:dimensions]),
            np.asarray(record["scale"]),
        )


def fit_bases(actions, max_dim=9):
    """Yield candidate bases, including a channel-major eight-coefficient planner cubic."""
    train = np.asarray(actions, dtype=float)
    if train.ndim != 3 or train.shape[2] != 2 or not np.isfinite(train).all():
        raise ValueError("Expected finite (windows, frames, 2) actions")
    count, frames, _ = train.shape
    if frames < 4 or count < 2 or max_dim < 8:
        raise ValueError("A cubic basis needs four frames, two windows, and eight dimensions")
    scale = train.std(axis=(0, 1))
    scale[scale == 0] = 1
    t = 2 * (np.arange(frames) + 0.5) / frames - 1
    shapes = np.polynomial.legendre.legvander(t, 3).T
    modes = np.zeros((8, frames, 2))
    modes[:4, :, 0] = shapes * scale[0]
    modes[4:, :, 1] = shapes * scale[1]
    yield "Independent cubics", ActionBasis(np.zeros((frames, 2)), modes.reshape(8, -1), scale)


@overload
def rollout(
    actions, initial_speed, sample_rate, *, return_terminal_speed: Literal[False] = False
) -> np.ndarray: ...


@overload
def rollout(
    actions, initial_speed, sample_rate, *, return_terminal_speed: Literal[True]
) -> tuple[np.ndarray, np.ndarray]: ...


def rollout(actions, initial_speed, sample_rate, *, return_terminal_speed=False):
    """Midpoint bicycle rollout of the rear axle, one state per sample in the initial ego frame."""
    actions = np.asarray(actions)
    dt = 1 / sample_rate
    speed = np.broadcast_to(np.asarray(initial_speed, dtype=float), actions.shape[:-2]).copy()
    yaw = np.zeros_like(speed)
    steps = np.zeros_like(actions, dtype=float)
    for i in range(actions.shape[-2] - 1):
        accel, curvature = actions[..., i, 0], actions[..., i, 1]
        next_speed = np.maximum(0, speed + dt * accel)
        distance = (speed + next_speed) * (0.5 * dt)
        turn = distance * curvature
        steps[..., i + 1, 0] = distance * np.cos(yaw + 0.5 * turn)
        steps[..., i + 1, 1] = distance * np.sin(yaw + 0.5 * turn)
        yaw += turn
        speed = next_speed
    path = steps.cumsum(axis=-2)
    return (path, speed) if return_terminal_speed else path
