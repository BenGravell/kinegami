"""Estimate lane-width shift timing from the optional local AV2 pilot cache."""

from pathlib import Path

import numpy as np
import pyarrow.parquet as pq


def shifts(path):
    table = pq.read_table(
        path, columns=["track_id", "object_type", "timestep", "position_x", "position_y"]
    )
    ids, kinds, ticks, x, y = [c.to_numpy() for c in table.columns]
    order = np.lexsort((ticks, ids))
    for ix in np.split(order, np.flatnonzero(ids[order][1:] != ids[order][:-1]) + 1):
        if len(ix) < 71 or kinds[ix[0]] != "vehicle":
            continue
        for start in range(0, len(ix) - 70, 5):
            j = ix[start : start + 71]
            if ticks[j[-1]] - ticks[j[0]] != 70:
                continue
            p = np.column_stack([x[j], y[j]])
            h = p[10] - p[0]
            k = p[-1] - p[-11]
            if min(np.linalg.norm(h), np.linalg.norm(k)) < 8:
                continue
            h = h / np.linalg.norm(h)
            k = k / np.linalg.norm(k)
            if np.linalg.norm(h - k) > 0.025:
                continue
            axis = h + k
            axis /= np.linalg.norm(axis)
            d = (p - p[0]) @ np.array([-axis[1], axis[0]])
            if not 2.9 <= abs(d[-1]) <= 4.1:
                continue
            z = d / d[-1]
            if (
                np.ptp(z[:11]) > 0.08
                or np.ptp(z[-11:]) > 0.08
                or np.min(np.diff(z, axis=0)) < -0.05
                or np.min(z[5:] - z[:-5]) < -0.08
            ):
                continue
            # Fit the quintic transition directly, allowing a dwell either side.
            error = np.mean((templates - z) ** 2, axis=1)
            i = error.argmin()
            if error[i] > 0.05**2:
                continue
            yield durations[i], np.linalg.norm(p[-1] - p[-11]) - np.linalg.norm(p[10] - p[0]), ids[
                j[0]
            ] == "AV"
            break


grid = [(t, s) for t in range(20, 71, 2) for s in range(0, 71 - t, 2)]
durations = np.array([t / 10 for t, s in grid])
u = np.clip(np.array([(np.arange(71) - s) / t for t, s in grid]), 0, 1)
templates = u**3 * (10 - 15 * u + 6 * u**2)
if __name__ == "__main__":
    files = sorted(Path("data/frenet").glob("scenario_*.parquet"))
    rows = [row for path in files for row in shifts(path)]
    print(len(files), len(rows))
    if rows:
        t, dv, av = np.array(rows).T
        print(
            "AV",
            av.sum(),
            "duration",
            np.quantile(t, [0.1, 0.25, 0.5, 0.75, 0.9]),
            "speed change",
            np.quantile(dv, [0.1, 0.5, 0.9]),
        )
