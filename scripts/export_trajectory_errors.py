"""Export position error and jerk for the trajectory chapter over the full window grid."""

import json
from pathlib import Path

import numpy as np

from src.experiments.search_primitives import sample_windows
from src.primitives import rollout

ROOT = Path(__file__).resolve().parents[1]


def polynomial_basis(frames, terms, first_power):
    """Discrete orthogonal polynomials, with known lower terms omitted."""
    t = np.linspace(0, 1, frames)
    basis = np.empty((frames, terms))
    mode = t**first_power
    for i in range(terms):
        previous = basis[:, :i]
        for _ in range(2):
            mode -= previous @ (previous.T @ mode)
        basis[:, i] = mode / np.linalg.norm(mode)
        mode = t * basis[:, i]
    return basis


def operators(frames, budgets):
    action = polynomial_basis(frames, max(budgets), 0)
    position = polynomial_basis(frames, max(budgets), 2)
    identity = np.eye(frames)
    for pairs in budgets:
        # Match Math.round at half-frame boundaries.
        times = np.floor(np.arange(pairs + 1) * (frames - 1) / pairs + 0.5).astype(int)
        interpolation = np.zeros_like(identity)
        averages = np.zeros_like(identity)
        for start, end in zip(times[:-1], times[1:], strict=True):
            fraction = np.arange(end - start) / (end - start)
            interpolation[start:end, start] = 1 - fraction
            interpolation[start:end, end] = fraction
            averages[start:end, start:end] = 1 / (end - start)
        interpolation[-1, -1] = 1
        xy_error = position[:, :pairs] @ position[:, :pairs].T - identity
        if pairs == frames - 1:
            xy_error.fill(0)
        yield interpolation - identity, xy_error, averages, action[:, :pairs] @ action[:, :pairs].T


def path_jerk(path, rate):
    """RMS vehicle-frame jerk from positions, using midpoint quadrature.

    Centered position differences estimate acceleration at interior samples.
    Linear interpolation between these estimates makes jerk constant on each
    interval, so midpoint integration of squared jerk is exact for that model.
    The result covers the intervals between the first and last estimates.
    """
    dx, dy = np.diff(path, axis=1).transpose(2, 0, 1)
    # Project each second difference onto the centered tangent and its normal.
    tx = dx[:, 1:] + dx[:, :-1]
    ty = dy[:, 1:] + dy[:, :-1]
    length = np.sqrt(tx**2 + ty**2)
    scale = np.divide(rate**2, length, out=np.zeros_like(length), where=length > 1e-12)
    ax, ay = np.diff(dx, axis=1), np.diff(dy, axis=1)
    longitudinal = (ax * tx + ay * ty) * scale
    lateral = (ay * tx - ax * ty) * scale
    return rate * np.sqrt(
        (np.diff(longitudinal, axis=1) ** 2 + np.diff(lateral, axis=1) ** 2).mean(axis=1)
    )


def window_metrics(actions, speeds, rate, transforms):
    reference = rollout(actions, speeds, rate)
    residual = reference.copy()
    residual[:, :, 0] -= speeds[:, None] * np.arange(actions.shape[1]) / rate

    def apply(matrix, values):
        return (values.transpose(0, 2, 1) @ matrix.T).transpose(0, 2, 1)

    def gap(delta):
        return np.hypot(delta[:, :, 0], delta[:, :, 1]).mean(axis=1)

    errors, jerks = [], []
    for interpolation, xy_error, averages, fitted in transforms:
        deltas = [
            apply(interpolation, reference),
            apply(xy_error, residual),
            rollout(apply(averages, actions), speeds, rate) - reference,
            rollout(apply(fitted, actions), speeds, rate) - reference,
        ]
        errors.append([gap(delta) for delta in deltas])
        jerks.append([path_jerk(reference + delta, rate) for delta in deltas])
    return np.array(errors), np.array(jerks)


def main():
    bank = json.loads((ROOT / "data/models/continuous-speed-bank.json").read_text())
    frames = bank["frames"]
    windows, rate, _ = sample_windows(
        ROOT / "data/corpus",
        frames,
        None,
        bank["seed"],
        consecutive=bank["windows_per_trajectory"],
        stride_frames=bank["window_stride_frames"],
    )
    if len(windows) != bank["corpus_windows"] or rate != bank["sample_rate_hz"]:
        raise ValueError("Corpus does not reproduce the full window dataset")
    budgets = [2, 3, 4, 5, 6, 8, 10, 12, 16, 21, 33, 41, frames - 1]
    transforms = list(operators(frames, budgets))
    sums = np.zeros((len(budgets), 4))
    jerk_sums = np.zeros_like(sums)
    histogram = json.loads((ROOT / "data/models/action-error-histogram.json").read_text())
    edges = np.array(histogram["edges_m"])
    counts = np.zeros((4, len(edges)), dtype=np.int64)
    jerk_edges = np.array(histogram["jerk"]["edges"])
    jerk_counts = np.zeros((4, len(jerk_edges)), dtype=np.int64)
    for first in range(0, len(windows), 4096):
        batch = windows[first : first + 4096]
        actions = np.stack([w[4] for w in batch]).astype(float)
        speeds = np.array([w[3] for w in batch])
        # Only the four 32-byte detail pages need per-window distributions.
        errors, jerks = window_metrics(actions, speeds, rate, transforms)
        sums += errors.sum(axis=2)
        jerk_sums += jerks.sum(axis=2)
        for i, values in enumerate(errors[budgets.index(4)]):
            counts[i] += np.bincount(
                np.searchsorted(edges, values, side="right") - 1, minlength=len(edges)
            )
        for i, values in enumerate(jerks[budgets.index(4)]):
            jerk_counts[i] += np.histogram(values, np.r_[jerk_edges, np.inf])[0]
        if first % 40960 == 0:
            print(f"Processed {first + len(batch):,} windows", flush=True)
    keys = ("positions", "xyPolynomial", "sampled", "polynomial")
    rows = [
        {
            "bytes": pairs * 8,
            **dict(zip(keys, means.tolist(), strict=True)),
            "jerk": dict(zip(keys, jerk.tolist(), strict=True)),
        }
        for pairs, means, jerk in zip(
            budgets, sums / len(windows), jerk_sums / len(windows), strict=True
        )
    ]
    if counts[3].tolist() != histogram["counts"][2]:
        raise ValueError("Cubic error bins differ from the position fit histogram")
    if jerk_counts[3].tolist() != histogram["jerk"]["counts"][2]:
        raise ValueError("Cubic jerk bins differ from the position fit histogram")
    report = {
        "windows": len(windows),
        "frames": frames,
        "sample_rate_hz": rate,
        "rows": rows,
        "histogram32": dict(zip(keys, counts.tolist(), strict=True)),
        "jerk_histogram32": dict(zip(keys, jerk_counts.tolist(), strict=True)),
    }
    (ROOT / "data/models/trajectory-errors.json").write_text(
        json.dumps(report, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
