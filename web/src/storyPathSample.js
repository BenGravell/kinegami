import { plotPathGroups } from './plotPathGroups.js';
import { rolloutActions } from './actionComparison.js';
import { concaveHull } from './concaveHull.js';

const concurrentGroups = 6;
const pathGroupCount = 12;

export function orientWindowLeft(actions, speed, rate) {
  const path = rolloutActions(actions, speed, rate);
  const sign = path.at(-1)[1] < 0 ? -1 : 1;
  return {
    actions: actions.map(([acceleration, curvature]) => [acceleration, sign * curvature]),
    path: path.map(([x, y]) => [x, sign * y]),
  };
}

export async function samplePathGroups(catalog, readPositions) {
  const keys = Object.keys(catalog.groups).filter((key) => catalog.groups[key].count > 0);
  const paths = [];
  const sources = new Map();
  for (let start = 0; start < keys.length; start += concurrentGroups) {
    const batch = await Promise.all(
      keys.slice(start, start + concurrentGroups).map(async (key) => {
        const group = catalog.groups[key];
        const available = group.count;
        const count = available;
        const indices = Array.from({ length: count }, (_, i) =>
          Math.floor(((i + 0.5) * available) / count),
        );
        const records = await readPositions(key, indices, group.byteLength);
        const frames = Math.round(5 * catalog.sampleRate) + 1;
        return records.flatMap(({ positions_q, actions }, i) => {
          const first = catalog.actionStart;
          const span = 2 * (frames - 1) + 1;
          if (
            first + span > catalog.actionEnd ||
            !actions.slice(first * 2, (first + span) * 2).every(Number.isFinite)
          )
            return [];
          return [first, first + frames - 1].map((start) => {
            const dx =
              (positions_q[(start + 1) * 2] - positions_q[start * 2]) * catalog.positionScale;
            const dy =
              (positions_q[(start + 1) * 2 + 1] - positions_q[start * 2 + 1]) *
              catalog.positionScale;
            const speed = Math.hypot(dx, dy) * catalog.sampleRate;
            const window = Array.from({ length: frames }, (_, frame) => [
              actions[(start + frame) * 2],
              actions[(start + frame) * 2 + 1],
            ]);
            const { path: rollout } = orientWindowLeft(window, speed, catalog.sampleRate);
            const path = Int16Array.from(rollout.flat(), (value) =>
              Math.round(value / catalog.positionScale),
            );
            sources.set(path, { key, index: indices[i], start });
            return path;
          });
        });
      }),
    );
    for (const rows of batch) paths.push(...rows);
  }
  return plotPathGroups(paths, pathGroupCount).map((group) => ({
    ...group,
    source: sources.get(group.representative),
  }));
}

// Bounds must describe the normalized rollouts, not the original ten-second paths.
export function fittingWindowCatalog(catalog, groups) {
  const min = [0, 0];
  const max = [0, 0];
  const points = new Map();
  for (const { members } of groups) {
    for (const path of members) {
      for (let i = 0; i < path.length; i += 2) {
        const x = path[i];
        const y = path[i + 1];
        points.set(`${x},${y}`, [x, y]);
      }
      for (let i = 0; i < path.length; i++) {
        const axis = i % 2;
        min[axis] = Math.min(min[axis], path[i]);
        max[axis] = Math.max(max[axis], path[i]);
      }
    }
  }
  const hull = concaveHull([...points.values()], 20 / catalog.positionScale).map((point) =>
    point.map((value) => value * catalog.positionScale),
  );
  return {
    ...catalog,
    frames: Math.round(5 * catalog.sampleRate) + 1,
    timeStart: 0,
    bounds: [min, max],
    hull,
    footprint: [],
  };
}
