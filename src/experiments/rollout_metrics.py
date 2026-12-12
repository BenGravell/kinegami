"""Shared rollout error and maneuver metrics for dictionary fitting and export."""

import numpy as np

from src.primitives import rollout


def rollout_errors(candidates, references, speeds, rate, position_tol, *, actions_at_speed=None):
    """Rows are candidates; normalized maximum position errors below one match."""
    target = rollout(references, speeds, rate)
    errors = np.empty((len(candidates), len(references)), dtype=np.float64, order="F")
    # Quantized corpus positions yield repeated initial speeds. Reuse exact rollouts.
    for speed in np.unique(speeds):
        actions = candidates if actions_at_speed is None else actions_at_speed(candidates, speed)
        paths = rollout(actions, speed, rate)
        for i in np.flatnonzero(speeds == speed):
            dx = paths[..., 0] - target[i, :, 0]
            dy = paths[..., 1] - target[i, :, 1]
            deviation = np.sqrt((dx * dx + dy * dy).max(axis=1))
            errors[:, i] = deviation / position_tol
    return errors


def rollout_error_batches(coefficients, actions, speeds, rate, decode, position_tol):
    # Keep memory bounded and keep equal starting speeds adjacent to reuse candidate rollouts.
    order = np.argsort(speeds, kind="stable")
    batch_size = 4096
    for start in range(0, len(order), batch_size):
        rows = order[start : start + batch_size]
        yield rows, rollout_errors(
            coefficients,
            actions[rows],
            speeds[rows],
            rate,
            position_tol,
            actions_at_speed=decode,
        )


def maneuver_groups(actions, speeds, rate):
    # Accumulated signed heading change and speed change distinguish nine coarse groups.
    speed = speeds.copy()
    heading = np.zeros_like(speed)
    for step in actions[:, :-1].transpose(1, 0, 2):
        end = np.maximum(0, speed + step[:, 0] / rate)
        heading += (speed + end) * step[:, 1] / (2 * rate)
        speed = end
    turn = np.array(["right", "straight", "left"])[np.digitize(heading, np.deg2rad([-15, 15]))]
    pace = np.array(["brake", "steady", "accelerate"])[np.digitize(speed - speeds, [-2, 2])]
    return np.strings.add(np.strings.add(turn, "_"), pace)


def balanced_weights(groups):
    _, indices, counts = np.unique(groups, return_inverse=True, return_counts=True)
    weights = 1 / counts[indices]
    return (weights / weights.sum()).astype(np.float32)


def nearest_rollouts(banks, actions, speeds, rate, decode, position_tol):
    candidates = np.concatenate(list(banks.values()))
    boundaries = np.r_[0, np.cumsum([len(rows) for rows in banks.values()])]
    best_errors = np.empty((len(banks), len(speeds)), dtype=np.float64)
    nearest = np.empty(best_errors.shape, dtype=np.intp)
    for rows, errors in rollout_error_batches(
        candidates, actions, speeds, rate, decode, position_tol
    ):
        for i, (start, end) in enumerate(zip(boundaries[:-1], boundaries[1:], strict=True)):
            winners = errors[start:end].argmin(axis=0) + start
            best_errors[i, rows] = errors[winners, np.arange(len(rows))]
            nearest[i, rows] = winners
    return candidates, best_errors, nearest


def coverage_matches(banks, references, speeds, rate, decode, position_tol):
    """Find which dictionaries match each reference without ranking the misses."""
    candidates = np.concatenate(list(banks.values()))
    levels = np.repeat(np.arange(len(banks)), [len(rows) for rows in banks.values()])
    covered = np.zeros((len(banks), len(speeds)), dtype=bool)
    for speed in np.unique(speeds):
        paths = rollout(decode(candidates, speed), speed, rate)
        endpoints = paths[:, -1]
        for i in np.flatnonzero(speeds == speed):
            reference = references[i]
            # An endpoint outside the tolerance already fails the all-sample test.
            dx, dy = (endpoints - reference[-1]).T
            possible = np.flatnonzero(np.sqrt(dx * dx + dy * dy) / position_tol < 1)
            dx, dy = (paths[possible] - reference).transpose(2, 0, 1)
            deviation = np.sqrt((dx * dx + dy * dy).max(axis=-1))
            covered[levels[possible[deviation / position_tol < 1]], i] = True
    return covered


def evaluate(banks, actions, speeds, rate, cuts, decode, position_tol):
    coefficients, best_errors, nearest = nearest_rollouts(
        banks, actions, speeds, rate, decode, position_tol
    )
    bands = np.searchsorted(cuts, speeds, side="right")
    maneuvers = maneuver_groups(actions, speeds, rate)
    strata = np.strings.add(np.strings.add(bands.astype(str), "/"), maneuvers)
    weights = balanced_weights(strata)
    target_peak = np.abs(actions[:, :-1, 1]).max(axis=1)

    def summarize(best, peak, mask):
        return dict(
            count=int(mask.sum()),
            covered=int(np.count_nonzero(best[mask] < 1)),
            coverage=float(np.mean(best[mask] < 1)),
            mean_normalized_error=float(best[mask].mean()),
            p95_normalized_error=float(np.quantile(best[mask], 0.95)),
            p90_nearest_peak_curvature_per_m=float(np.quantile(peak[mask], 0.90)),
            p90_recorded_peak_curvature_per_m=float(np.quantile(target_peak[mask], 0.90)),
        )

    scores = {}
    for level, best, winners in zip(banks, best_errors, nearest, strict=True):
        peak = np.empty(len(speeds))
        for speed in np.unique(speeds):
            mask = speeds == speed
            chosen = decode(coefficients[winners[mask]], speed)
            peak[mask] = np.abs(chosen[:, :-1, 1]).max(axis=1)
        scores[level] = dict(
            **summarize(best, peak, np.ones(len(speeds), dtype=bool)),
            balanced_mean_normalized_error=float(best @ weights),
            by_speed_band={
                int(band): summarize(best, peak, bands == band) for band in np.unique(bands)
            },
            by_maneuver={
                group: summarize(best, peak, maneuvers == group) for group in np.unique(maneuvers)
            },
        )
    return scores
