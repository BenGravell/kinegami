"""Estimate motion and check velocity quality inside the common AV2 time range."""

import numpy as np

from .corpus_manifest import AV2_FRAMES

MIN_SPEED = 1.0
MAX_ACCELERATION = 10.0
_SAMPLE_RATE = 10
_WIDTH = 7
_FRAME = np.arange(AV2_FRAMES)
_WINDOW = np.clip(_FRAME - _WIDTH // 2, 0, AV2_FRAMES - _WIDTH)[:, None] + np.arange(_WIDTH)
_TIME = (_WINDOW - _FRAME[:, None]) / _SAMPLE_RATE
_FIT = np.linalg.pinv(np.stack((np.ones_like(_TIME), _TIME, _TIME**2), axis=2))


def infer_av2_motion(velocity: np.ndarray):
    """Return fitted speed, actions, and a per-trajectory quality mask."""
    if velocity.ndim != 3 or velocity.shape[1:] != (AV2_FRAMES, 2):
        raise ValueError(f"Expected cropped AV2 velocities with shape (N, {AV2_FRAMES}, 2)")
    velocity = velocity.astype(np.float64)
    usable = np.isfinite(velocity).all(axis=(1, 2)) & np.any(velocity != 0, axis=2).all(axis=1)
    # Ignore invalid rows during arithmetic. They will be rejected as whole tracks.
    velocity[~usable] = 0
    windows = velocity[:, _WINDOW]
    vx, vy = np.einsum("btjd,tj->dbt", windows, _FIT[:, 0])
    ax, ay = np.einsum("btjd,tj->dbt", windows, _FIT[:, 1])
    speed = np.hypot(vx, vy)
    with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
        acceleration = (vx * ax + vy * ay) / speed
        curvature = (vx * ay - vy * ax) / speed**3
    actions = np.stack((acceleration, curvature), axis=2).astype("<f4")
    steps = np.diff(velocity, axis=1)
    step_acceleration = np.hypot(steps[..., 0], steps[..., 1]) * _SAMPLE_RATE
    eligible = (
        usable
        & (speed >= MIN_SPEED).all(axis=1)
        & np.isfinite(actions).all(axis=(1, 2))
        & (np.abs(acceleration) <= MAX_ACCELERATION).all(axis=1)
        & (step_acceleration <= MAX_ACCELERATION).all(axis=1)
    )
    return speed, actions, eligible


def infer_av2_actions(velocity: np.ndarray) -> np.ndarray:
    """Estimate actions for velocities that passed AV2 quality assurance."""
    _, actions, eligible = infer_av2_motion(velocity)
    if not eligible.all():
        raise ValueError(
            f"{int((~eligible).sum()):,} AV2 trajectories failed velocity quality checks"
        )
    return actions
