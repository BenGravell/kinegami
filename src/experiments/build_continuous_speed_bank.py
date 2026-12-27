"""Fit speed-conditioned action dictionaries from speed-adjusted XY centroids."""

import numpy as np

from src.corpus.columnar import read_catalog
from src.corpus.corpus_manifest import WINDOW_STRIDE_S
from src.experiments.rollout_metrics import evaluate
from src.experiments.search_primitives import initial_position_direction, sample_windows
from src.kinematics import _derivative_weights
from src.primitives import curvature_at_speed, fit_bases, rollout

COEFFICIENT_ORDER = ("u0", "u1", "u2", "u3", "v0", "v1", "v2", "v3")
KMEANS_ITERATIONS = 25
KMEANS_RESTARTS = 3
MINIMUM_DICTIONARY_SIZE = 16
MINIMUM_SPEED_MPS = 1.0


def _zero_action_x(speeds, frames, rate):
    # With zero acceleration and curvature, the midpoint rollout is (speed * t, 0).
    return speeds[:, None] * (np.arange(frames) / rate)


def _xy_features(positions, speeds, rate):
    """Align recorded positions to the initial ego frame and remove the zero-action path."""
    relative = positions - positions[:, :1]
    direction = initial_position_direction(relative)
    heading = np.arctan2(direction[:, 1], direction[:, 0])
    cos = np.cos(heading)[:, None]
    sin = np.sin(heading)[:, None]
    x, y = relative.transpose(2, 0, 1)
    return np.stack(
        (x * cos + y * sin - _zero_action_x(speeds, positions.shape[1], rate), -x * sin + y * cos),
        axis=-1,
    )


def _centroid_actions(residuals, speeds, rate):
    """Restore forward motion and differentiate each centroid into physical actions."""
    frames = residuals.shape[1]
    positions = residuals.astype(float, copy=True)
    positions[:, :, 0] += _zero_action_x(speeds, frames, rate)
    width = min(7, frames)
    starts, weights = _derivative_weights(frames, width, 3, rate)
    derivatives = np.stack(
        [
            np.asarray(weight) @ positions[:, start : start + width]
            for start, weight in zip(starts, weights, strict=True)
        ],
        axis=2,
    )
    velocity, acceleration_xy = derivatives.transpose(1, 0, 2, 3)
    speed = np.linalg.norm(velocity, axis=-1)
    # Curvature is ill-conditioned near a stop. Use the same speed floor as the decoder.
    acceleration = (velocity * acceleration_xy).sum(axis=-1) / np.where(speed > 0, speed, 1)
    cross = velocity[..., 0] * acceleration_xy[..., 1] - velocity[..., 1] * acceleration_xy[..., 0]
    curvature = cross / np.maximum(speed, MINIMUM_SPEED_MPS) ** 3
    return np.stack((acceleration, curvature), axis=-1)


def _lateral_diagnostics(actions, speeds, rate, cuts):
    """Measure peak lateral acceleration using instantaneous rollout speed."""
    velocity = speeds.copy()
    lateral = np.zeros_like(velocity)
    for accel, curvature in actions[:, :-1].transpose(1, 2, 0):
        end = np.maximum(0, velocity + accel / rate)
        midpoint = (velocity + end) / 2
        np.maximum(lateral, midpoint**2 * np.abs(curvature), out=lateral)
        velocity = end
    bins = np.searchsorted(cuts, speeds, side="right")
    peak_curvature = np.abs(actions[:, :-1, 1]).max(axis=1)
    return {
        int(band): dict(
            count=int(np.sum(bins == band)),
            p90_peak_lateral_accel_mps2=float(np.quantile(lateral[bins == band], 0.90)),
            p90_peak_curvature_per_m=float(np.quantile(peak_curvature[bins == band], 0.90)),
            p99_peak_curvature_per_m=float(np.quantile(peak_curvature[bins == band], 0.99)),
        )
        for band in np.unique(bins)
    }


def _fit_dictionary(residuals, speeds, basis, levels, seed, reference_speed, rate):
    import faiss  # pyrefly: ignore [missing-import]  # Optional dictionary dependency.

    data = np.ascontiguousarray(residuals.reshape(len(residuals), -1), dtype=np.float32)

    previous_threads = faiss.omp_get_max_threads()
    faiss.omp_set_num_threads(1)
    banks = {}
    try:
        for size in levels:
            fit = faiss.Kmeans(
                data.shape[1],
                size,
                niter=KMEANS_ITERATIONS,
                nredo=KMEANS_RESTARTS,
                seed=seed,
                min_points_per_centroid=1,
                max_points_per_centroid=(len(data) + size - 1) // size,
            )
            fit.train(data)
            assert fit.centroids is not None
            _, assignments = fit.index.search(data, 1)
            members = assignments[:, 0]
            counts = np.bincount(members, minlength=size)
            cluster_speeds = np.divide(
                np.bincount(members, weights=speeds, minlength=size),
                counts,
                out=np.full(size, reference_speed, dtype=float),
                where=counts > 0,
            )
            centroids = fit.centroids.reshape(size, *residuals.shape[1:])
            actions = _centroid_actions(centroids, cluster_speeds, rate)
            learned = basis.encode(actions)
            # Store curvature at the dictionary's reference speed.
            effective_speed = np.maximum(cluster_speeds, MINIMUM_SPEED_MPS)
            learned[:, 4:] *= ((effective_speed / reference_speed) ** 2)[:, None]
            right = rollout(basis.decode(learned), reference_speed, rate)[:, -1, 1] < 0
            learned[right, 4:] *= -1
            banks[size] = learned
    finally:
        faiss.omp_set_num_threads(previous_threads)
    return banks


def build(corpus, seed=42, size=1024):
    if size < MINIMUM_DICTIONARY_SIZE or size & (size - 1):
        raise ValueError(
            f"Maximum dictionary size must be a power of two of at least {MINIMUM_DICTIONARY_SIZE}"
        )
    if not 0 <= seed <= np.iinfo(np.int32).max:
        raise ValueError("Seed must be a nonnegative 32-bit integer")
    catalog = read_catalog(corpus)
    rate = catalog["sampleRate"]
    frames = round(5 * rate) + 1
    stride_frames = round(WINDOW_STRIDE_S * rate)
    if stride_frames < 1 or not np.isclose(stride_frames / rate, WINDOW_STRIDE_S):
        raise ValueError("One second must span a whole number of sampling intervals")
    action_frames = catalog["actionEnd"] - catalog["actionStart"]
    windows_per_trajectory = (action_frames - frames) // stride_frames + 1
    windows, rate, _ = sample_windows(
        corpus,
        frames,
        None,
        seed,
        consecutive=windows_per_trajectory,
        stride_frames=stride_frames,
        include_positions=True,
    )
    trajectory_count = len(windows) // windows_per_trajectory
    if trajectory_count < 20:
        raise ValueError("Need at least 20 trajectories with a complete five-second window grid")
    if size >= len(windows):
        raise ValueError("Requested dictionary size needs more eligible windows")

    actions = np.stack([window[4] for window in windows])
    speeds = np.array([window[3] for window in windows])
    positions = []
    for window in windows:
        assert window[5] is not None
        positions.append(window[5])
    residuals = _xy_features(np.stack(positions), speeds, rate)
    del positions, windows
    _, basis = next(fit_bases(actions, 8))
    reference_speed = max(float(np.median(speeds)), MINIMUM_SPEED_MPS)
    cuts = np.unique(np.quantile(speeds, [0.25, 0.5, 0.75]))
    diagnostics = _lateral_diagnostics(actions, speeds, rate, cuts)
    model = dict(
        reference_speed_mps=reference_speed,
        minimum_speed_mps=MINIMUM_SPEED_MPS,
        curvature_limit_per_m=diagnostics[0]["p99_peak_curvature_per_m"],
    )
    decoder = dict(
        offset=basis.offset.tolist(), modes=basis.modes.tolist(), scale=basis.scale.tolist()
    )
    levels = [2**i for i in range(MINIMUM_DICTIONARY_SIZE.bit_length() - 1, size.bit_length())]
    banks = _fit_dictionary(residuals, speeds, basis, levels, seed, reference_speed, rate)
    del residuals
    position_tol = 2.0

    def decode(rows, speed):
        return basis.decode(curvature_at_speed(rows, model, speed, decoder))

    scores = evaluate(banks, actions, speeds, rate, cuts, decode, position_tol)
    speed_model = "inverse_square_soft_curvature_limit"
    return dict(
        version=11,
        fitter="faiss_kmeans",
        kmeans=dict(
            iterations=KMEANS_ITERATIONS,
            restarts=KMEANS_RESTARTS,
            features="xy_minus_zero_action_rollout",
            fit_windows=len(actions),
        ),
        selected_model=speed_model,
        speed_model=model,
        coefficients_by_size={size: rows.tolist() for size, rows in banks.items()},
        coverage_scores=scores,
        recorded_kinematics=diagnostics,
        diagnostic_speed_thresholds_mps=cuts.tolist(),
        fit_speed_range_mps=[float(speeds.min()), float(speeds.max())],
        windows_per_trajectory=windows_per_trajectory,
        window_stride_frames=stride_frames,
        corpus_trajectories=trajectory_count,
        corpus_windows=len(actions),
        seed=seed,
        levels=levels,
        recommended_size=min(32, size),
        frames=frames,
        sample_rate_hz=rate,
        max_path_error_threshold_m=position_tol,
        coefficient_order=COEFFICIENT_ORDER,
        decoder=decoder,
    )
