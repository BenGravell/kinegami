"""Search compact action representations on scenario-disjoint AV2 windows."""

import numpy as np

from src.corpus.columnar import read_catalog, read_table, sample_values
from src.primitives import fit_bases, rollout


def initial_position_direction(relative):
    """Use the first displacement from the origin, including after a stationary start."""
    moving = np.any(relative != 0, axis=-1)
    first = moving.argmax(axis=-1)[..., None, None]
    return np.take_along_axis(relative, first, axis=-2)[..., 0, :]


def orient_windows_left(windows, rate):
    """Reflect actions and recorded positions for windows whose rollout ends right."""
    if not windows:
        return
    actions = np.stack([window[4] for window in windows])
    speeds = np.array([window[3] for window in windows])
    mirrored = rollout(actions, speeds, rate)[:, -1, 1] < 0
    for i in np.flatnonzero(mirrored):
        _, _, _, _, action, positions = windows[i]
        action[:, 1] *= -1
        if positions is not None:
            origin = positions[0].copy()
            relative = positions - origin
            direction = initial_position_direction(relative)
            length = np.linalg.norm(direction)
            if length:
                direction /= length
                positions[:] = origin + 2 * np.outer(relative @ direction, direction) - relative


def sample_windows(
    corpus, frames, limit, seed, *, include_positions=False, consecutive=1, stride_frames=None
):
    """Sample a random window or take a fixed grid of windows from each eligible track."""
    catalog = read_catalog(corpus)
    start, end = catalog["actionStart"], catalog["actionEnd"]
    if not 0 <= start < end <= catalog["frames"] or not 2 <= frames <= end - start:
        raise ValueError("Invalid frame count")
    if limit is not None and limit < 1:
        raise ValueError("Invalid frame count or sample limit")
    stride = frames - 1 if stride_frames is None else stride_frames
    span = frames + (consecutive - 1) * stride
    if stride < 1 or consecutive < 1 or span > end - start:
        raise ValueError("Window grid must fit within the corpus action interval")
    fixed_starts = range(0, span - frames + 1, stride)
    rng = np.random.default_rng(seed)
    paths = [corpus / f"group-{group['cluster']}.parquet" for group in catalog["groups"]]
    rows = [
        row
        for path in paths
        for row in read_table(path, ["trajectory_id", "source_file"]).to_pylist()
    ]
    rows.sort(key=lambda row: row["trajectory_id"])
    chosen = {}
    sources = set()
    for i in rng.permutation(len(rows)):
        row = rows[i]
        if limit is not None:
            # Bounded experiments keep scenarios disjoint when splitting the sample.
            if row["source_file"] in sources:
                continue
            sources.add(row["source_file"])
        chosen[int(row["trajectory_id"])] = len(chosen)
        if len(chosen) == limit:
            break
    windows = []
    rate = catalog["sampleRate"]
    for path in paths:
        table = read_table(path, ["trajectory_id", "positions_q", "actions"])
        ids = table["trajectory_id"].to_numpy()
        positions = sample_values(table, "positions_q", catalog["frames"])
        actions = sample_values(table, "actions", catalog["frames"])
        for row, tid in enumerate(ids.tolist()):
            if tid not in chosen:
                continue
            valid = np.isfinite(actions[row, start:end]).all(axis=1)
            if consecutive > 1 or stride_frames is not None:
                if not all(valid[offset : offset + frames].all() for offset in fixed_starts):
                    continue
                starts = fixed_starts
            else:
                valid_starts = np.flatnonzero(
                    np.lib.stride_tricks.sliding_window_view(valid, frames).all(axis=1)
                )
                if not len(valid_starts):
                    continue
                starts = (int(rng.choice(valid_starts)),)
            for offset in starts:
                first = start + offset
                path = positions[row, first : first + frames]
                delta = np.diff(path[:2].astype(float), axis=0)
                speed = float(np.linalg.norm(delta) * catalog["positionScale"] * rate)
                positions_m = (
                    path.astype(float) * catalog["positionScale"] if include_positions else None
                )
                windows.append(
                    (
                        chosen[tid],
                        tid,
                        first,
                        speed,
                        actions[row, first : first + frames].copy(),
                        positions_m,
                    )
                )
    windows.sort(key=lambda item: item[0])
    orient_windows_left(windows, rate)
    return windows, rate, len(chosen)


def evaluate(model, actions, speed, rate, reference):
    reconstructed = model.decode(model.encode(actions))
    error = reconstructed - actions
    rms = np.sqrt(np.mean(error**2, axis=(0, 1)))
    path_error = np.linalg.norm(rollout(reconstructed, speed, rate) - reference, axis=-1)
    loss = np.mean((error / model.scale) ** 2)
    baseline_loss = np.mean((actions / model.scale) ** 2)
    return dict(
        retained_energy=float(1 - loss / baseline_loss) if baseline_loss else 1.0,
        score=float(np.sqrt(loss)),
        accel_rmse=float(rms[0]),
        curvature_rmse=float(rms[1]),
        mean_displacement_m=float(path_error.mean()),
        p95_endpoint_m=float(np.percentile(path_error[:, -1], 95)),
    )


def search(corpus, frames=None, limit=8192, seed=42):
    catalog = read_catalog(corpus)
    if frames is None:
        rate = catalog["sampleRate"]
        frames = round(5 * rate) + 1
        if not np.isclose((frames - 1) / rate, 5):
            raise ValueError("Five seconds must span a whole number of sampling intervals")
    if frames < 4:
        raise ValueError("A cubic primitive needs at least four samples")
    windows, rate, sampled = sample_windows(corpus, frames, limit, seed, include_positions=True)
    n = len(windows)
    if n < 20:
        raise ValueError("Need at least 20 distinct scenarios with complete action windows")
    actions = np.stack([w[4] for w in windows])
    speed = np.array([w[3] for w in windows])
    a, b = int(0.7 * n), int(0.85 * n)
    validation = actions[a:b]
    reference = rollout(validation, speed[a:b], rate)
    banks = {}
    test_actions = actions[b:]
    test_paths = rollout(test_actions, speed[b:], rate)
    family, bank = next(fit_bases(actions[:a], 8))
    banks[family] = dict(
        offset=bank.offset.tolist(), scale=bank.scale.tolist(), modes=bank.modes.tolist()
    )
    examples = []
    for _, trajectory_id, start, initial_speed, observed, positions in windows[b : b + 8]:
        assert positions is not None
        examples.append(
            dict(
                id=trajectory_id,
                start=start,
                speed=initial_speed,
                actions=observed.tolist(),
                positions_m=positions.tolist(),
            )
        )
    result = dict(
        family=family,
        dimensions=8,
        **evaluate(bank, validation, speed[a:b], rate, reference),
        coefficients=bank.encode(actions[b : b + len(examples)]).tolist(),
    )
    return dict(
        selected_index=0,
        frames=frames,
        sample_rate=rate,
        time_start_s=catalog["timeStart"],
        sampled=sampled,
        seed=seed,
        train=a,
        validation=b - a,
        test=n - b,
        banks=banks,
        candidates=[result],
        winner_test=evaluate(bank, test_actions, speed[b:], rate, test_paths),
        examples=examples,
    )
