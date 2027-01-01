"""Learn fixed-five-second road-relative proposals from map-matched AV2 training windows."""

import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import numpy as np
import pyarrow.parquet as pq

from data.models.trajectory_decoder import (
    DURATION,
    LANE_WIDTH,
    U,
    decode_lateral,
    decode_station,
    decode_trajectories,
)
from src.corpus.corpus_manifest import AV2_FIRST_FRAME, AV2_FRAMES, WINDOW_STRIDE_S

ROOT = Path("data/terminal")
MODELS = Path(__file__).resolve().parents[1] / "data/models"
SIZES = (4, 8, 12, 16, 24, 32, 48, 64)
DEFAULT_SIZE = 12
THRESHOLD_M = 2.0
STARTS = range(0, AV2_FRAMES - 51 + 1, 10 * WINDOW_STRIDE_S)
SKEWS = np.linspace(-1, 1, 101)
R = np.exp(SKEWS[:, None])
Z = R * U / (1 + (R - 1) * U)
SHAPES = Z**3 * (10 + Z * (-15 + 6 * Z))


def project(xy, line):
    delta = np.diff(line, axis=0)
    length = np.linalg.norm(delta, axis=1)
    unit = delta / np.maximum(length[:, None], 1e-8)
    diff = xy[:, None] - line[:-1]
    along = np.clip((diff * unit).sum(axis=2), 0, length)
    err = diff - along[..., None] * unit
    i = (err**2).sum(axis=2).argmin(axis=1)
    j = np.arange(len(i))
    s = np.r_[0, length.cumsum()][i] + along[j, i]
    d = (err[j, i] * unit[i, ::-1] * [-1, 1]).sum(axis=1)
    return s, d, unit[i]


def road_windows(raw, tracks):
    """Project prequalified world-frame tracks, without reflecting their headings."""
    lanes = {
        lane["id"]: lane
        for lane in raw["lane_segments"].values()
        if lane["lane_type"] == "VEHICLE" and not lane["is_intersection"]
    }
    if not lanes:
        return
    lines = {
        k: np.array([[p["x"], p["y"]] for p in lane["centerline"]]) for k, lane in lanes.items()
    }
    keys = np.repeat(list(lines), [len(line) for line in lines.values()])
    cloud = np.vstack(list(lines.values()))
    for track_id, positions, velocity in tracks:
        for start in STARTS:
            xy = positions[start : start + 51]
            vel = velocity[start : start + 51]
            if np.linalg.norm(vel[0]) < 5:
                continue
            k = keys[((cloud - xy[0]) ** 2).sum(axis=1).argmin()]
            chain = [k]
            while len(lanes[k]["successors"]) == 1:
                nxt = lanes[k]["successors"][0]
                if (
                    nxt not in lanes
                    or nxt in chain
                    or np.linalg.norm(lines[k][-1] - lines[nxt][0]) > 1
                ):
                    break
                chain.append(nxt)
                k = nxt
            line = np.vstack([lines[c] for c in chain])
            line = line[np.r_[True, np.linalg.norm(np.diff(line, axis=0), axis=1) > 0.01]]
            if len(line) < 2:
                continue
            s, d, tangent = project(xy, line)
            if np.min(np.diff(s)) <= 0 or abs(d[0]) > 0.65 or np.max(abs(d)) > 4.8:
                continue
            forward = (vel * tangent).sum(axis=1)
            lateral = (vel * tangent[:, ::-1] * [-1, 1]).sum(axis=1)
            if (
                min(forward[0], forward[-1]) < 4
                or max(abs(lateral[:3].mean()), abs(lateral[-3:].mean())) > 0.55
            ):
                continue
            shift = d[-1] - d[0]
            skew = 0.0
            if abs(shift) < 0.7 and max(abs(d)) < 1:
                change = 0
            elif 2.6 < abs(shift) < 4.4 and 2.6 < abs(d[-1]) < 4.4:
                side = "left" if shift > 0 else "right"
                neighbor = keys[((cloud - xy[-1]) ** 2).sum(axis=1).argmin()]
                if not any(lanes[c][side + "_neighbor_id"] == neighbor for c in chain):
                    continue
                error = np.mean((SHAPES * shift - (d - d[0])) ** 2, axis=1)
                if np.min(np.diff(d) * np.sign(shift)) < -0.25:
                    continue
                skew = SKEWS[error.argmin()]
                change = 1
            else:
                continue
            dv = forward[-1] - forward[0]
            residual = s[-1] - s[0] - 2.5 * (forward[-1] + forward[0])
            if abs(residual) > 10 or abs(dv) > 15:
                continue
            yield (
                track_id,
                start + AV2_FIRST_FRAME,
                change,
                dv,
                residual,
                skew,
                s - s[0] - 5 * U * forward[0],
                (d - d[0]) * np.sign(shift),
            )


def station_features(offsets):
    """Preserve joint station and speed distances in two coordinates."""
    station = decode_station(np.eye(2), initial_speed=0)
    # Time derivatives of the two quintic station bases, with u = t / T.
    velocity = np.array([U**2 * (3 - 2 * U), 30 * U**2 * (1 - U) ** 2 / DURATION])
    # Equate integrated squared position and speed contributions for constant acceleration.
    tau = DURATION * np.sqrt(3 / 20)
    basis = np.hstack((station, tau * velocity))
    return offsets @ np.linalg.qr(basis.T)[1].T


def cluster(samples, features, count):
    # Deterministic farthest-first seeding followed by Lloyd updates.
    def distances(center):
        return ((features - center) ** 2).sum(axis=1)

    centers = [features.mean(axis=0)]
    gap = distances(centers[0])
    for _ in range(count - 1):
        centers.append(features[gap.argmax()])
        np.minimum(gap, distances(centers[-1]), out=gap)
    for _ in range(25):
        labels = np.argmin([distances(c) for c in centers], axis=0)
        centers = [features[labels == i].mean(axis=0) for i in range(count)]
    return np.array([samples[labels == i].mean(axis=0) for i in range(count)])


def candidate_positions(station_offsets, lateral_skews):
    # The corpus has constant-speed progress removed. A zero starting speed cancels it here too.
    paths = decode_trajectories(station_offsets, initial_speed=0, skews=lateral_skews)
    return paths.transpose(0, 2, 1).reshape(len(paths), -1)


def evaluate(actual, station_offsets, lateral_skews):
    candidates = candidate_positions(station_offsets, lateral_skews)
    errors = []
    for start in range(0, len(actual), 1024):
        test = actual[start : start + 1024]
        error = (
            ((test[:, None, :] - candidates) ** 2)
            .reshape(len(test), len(candidates), 2, 51)
            .mean(axis=-1)
        )
        errors.append(
            np.sqrt(np.column_stack([error.sum(axis=2).min(axis=1), error[:, :, 1].min(axis=1)]))
        )
    return np.concatenate(errors).mean(axis=0).tolist()


def coverage(actual, candidates, thresholds):
    """Count windows with a single candidate strictly inside the radius at all 51 samples."""
    best = np.full(len(actual), np.inf)
    for candidate in candidates:
        delta = (actual - candidate).reshape(-1, 2, 51)
        peak = np.hypot(delta[:, 0], delta[:, 1]).max(axis=1)
        np.minimum(best, peak, out=best)
    return {
        "windows": len(actual),
        "matches": np.searchsorted(np.sort(best), thresholds).tolist(),
    }


def fit_lateral_skews(shifts, count):
    """Learn evenly spaced quantiles, preserving the planner's zero middle skew."""
    skews = np.quantile(shifts, np.arange(1, count + 1) / (count + 1)).round(3)
    if count == 3:
        skews[1] = 0.0
    return skews


def coverage_by_size(windows, models):
    matches = []
    for station_offsets, lateral_skews in models:
        candidates = candidate_positions(station_offsets, lateral_skews)
        matches.append(coverage(windows, candidates, [THRESHOLD_M])["matches"][0])
    return {"windows": len(windows), "matches": matches}


def export_bundle(path, station_models, lateral_models, centers, chart, metrics):
    schema = {
        "version": 1,
        "station_sizes": list(station_models),
        "lateral_sizes": list(lateral_models),
        "default": {"station": DEFAULT_SIZE, "lateral": 3},
        "frames": len(U),
        "sample_rate_hz": (len(U) - 1) / DURATION,
        "duration_s": DURATION,
        "lane_width_m": LANE_WIDTH,
        "station_columns": ["delta_v_mps", "distance_residual_m"],
        "lateral_values": "skew",
        "output_columns": ["station_from_start_m", "lateral_offset_m"],
    }
    metadata = {
        "source": "Argoverse 2 Motion Forecasting train, © 2021 Argo AI, LLC",
        "license": "https://creativecommons.org/licenses/by-nc-sa/4.0/",
        "holdout": "First eight hex digits of slice_id modulo 5 equal zero",
        "training_windows": metrics["train"],
        "training_lane_changes": metrics["train_shifts"],
        "lateral_comparison": "lateral/kmeans-3.json",
        "coverage": chart,
    }
    files = {"schema.json": schema, "metadata.json": metadata}
    for family, models in [("station", station_models), ("lateral", lateral_models)]:
        for size, model in models.items():
            files[f"{family}/dictionary-{size}.json"] = model.tolist()
    files["lateral/kmeans-3.json"] = centers.tolist()
    contents = {
        name: json.dumps(value, indent=2, allow_nan=False) + "\n" for name, value in files.items()
    }
    contents["trajectory_decoder.py"] = (MODELS / "trajectory_decoder.py").read_text(
        encoding="utf-8"
    )
    contents["README.md"] = (MODELS / "trajectory-bundle-README.md").read_text(encoding="utf-8")
    with ZipFile(path, "w") as archive:
        for name, text in contents.items():
            archive.writestr(ZipInfo(name), text, compress_type=ZIP_DEFLATED)


def learn(path, coverage_path=None, bundle_path=None, dictionaries_path=None):
    table = pq.read_table(path)
    # All overlapping tracks and scenarios in the same AV2 source slice stay together.
    holdout = np.array([int(key[:8], 16) % 5 == 0 for key in table["slice_id"].to_pylist()])
    change = table["change"].to_numpy()
    samples = np.column_stack(
        [table[n].to_numpy() for n in ("delta_v", "residual", "skew")]
    ).astype(float)
    train = samples[~holdout, :2]
    features = station_features(train)
    sizes = SIZES if any((coverage_path, bundle_path, dictionaries_path)) else (DEFAULT_SIZE,)
    station_models = {}
    for size in sizes:
        print(f"Fitting {size} station offsets", flush=True)
        station_models[size] = cluster(train, features, size).round(3)
    shifts = samples[~holdout & change, 2]
    centers = np.sort(cluster(shifts, decode_lateral(shifts), 3)).round(3)
    counts = range(1, len(SIZES) + 1) if sizes == SIZES else (3,)
    lateral_models = {count: fit_lateral_skews(shifts, count) for count in counts}
    speeds = station_models[DEFAULT_SIZE]
    skews = lateral_models[3]
    result = {"longitudinal": speeds.tolist(), "skew": skews.tolist()}
    metrics = {
        "train": len(train),
        "train_shifts": len(shifts),
        "test": int(holdout.sum()),
        "test_shifts": int((holdout & change).sum()),
    }
    test = table.filter(holdout)
    actual = np.column_stack(
        [test[n].combine_chunks().values.to_numpy().reshape(-1, 51) for n in ("along", "across")]
    )
    moving = change[holdout]
    metrics["keeping"] = evaluate(actual[~moving], speeds, None)
    for name, options in [
        ("neutral", [0]),
        ("manual", [-0.5, 0, 0.5]),
        ("centers", centers),
        ("learned", skews),
    ]:
        metrics[name] = evaluate(actual[moving], speeds, options)
    changes = list(zip(station_models.values(), lateral_models.values(), strict=True))
    if dictionaries_path is not None:
        dictionaries = [
            {"longitudinal": station.tolist(), "skew": lateral.tolist()}
            for station, lateral in changes
        ]
        dictionaries_path.write_text(json.dumps(dictionaries, indent=2) + "\n")
    if coverage_path is not None or bundle_path is not None:
        straight = [(rows, None) for rows in station_models.values()]
        chart = {
            "threshold_m": THRESHOLD_M,
            "default_size": DEFAULT_SIZE,
            "sizes": list(station_models),
            "timing_counts": list(lateral_models),
            "keeping": coverage_by_size(actual[~moving], straight),
            "changing": coverage_by_size(actual[moving], changes),
        }
        if coverage_path is not None:
            coverage_path.write_text(json.dumps(chart, indent=2) + "\n")
        if bundle_path is not None:
            export_bundle(bundle_path, station_models, lateral_models, centers, chart, metrics)
    return result, metrics


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus", type=Path, default=ROOT / "road-windows.parquet")
    parser.add_argument(
        "--output", type=Path, default=Path("web/src/features/planner/terminalStates.json")
    )
    parser.add_argument(
        "--coverage", type=Path, default=Path("web/src/features/rollout/terminalCoverage.json")
    )
    parser.add_argument(
        "--bundle", type=Path, default=Path("web/src/features/rollout/trajectory-dictionaries.zip")
    )
    parser.add_argument(
        "--dictionaries", type=Path, default=Path("web/src/features/rollout/dictionaries.json")
    )
    args = parser.parse_args()
    bank, metrics = learn(args.corpus, args.coverage, args.bundle, args.dictionaries)
    print(json.dumps(metrics, indent=2))
    print(bank)
    pairs = ",\n".join("    " + json.dumps(pair, allow_nan=False) for pair in bank["longitudinal"])
    skew = json.dumps(bank["skew"], allow_nan=False)
    output = args.output
    output.write_text(f'{{\n  "longitudinal": [\n{pairs}\n  ],\n  "skew": {skew}\n}}\n')
