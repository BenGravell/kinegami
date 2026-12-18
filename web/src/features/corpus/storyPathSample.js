import { plotPathGroups } from '../../visualization/plotPathGroups.js';
import { rollout, rolloutActions } from '../../model/rollout.js';
import { concaveHull } from '../../math/concaveHull.js';

const concurrentGroups = 6;
const pathGroupCount = 16;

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
  const frames = Math.round(5 * catalog.sampleRate) + 1;
  const stride = Math.round(catalog.sampleRate);
  if (stride < 1 || Math.abs(stride / catalog.sampleRate - 1) > 1e-8) {
    throw Error('One second must span a whole number of sampling intervals');
  }
  const starts = [];
  for (let start = catalog.actionStart; start + frames <= catalog.actionEnd; start += stride) {
    starts.push(start);
  }
  if (!starts.length) return [];
  const first = starts[0];
  const end = starts.at(-1) + frames;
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
        return records.flatMap(({ positions_q, actions }, i) => {
          if (!actions.slice(first * 2, end * 2).every(Number.isFinite)) return [];
          return starts.map((start) => {
            const dx =
              (positions_q[(start + 1) * 2] - positions_q[start * 2]) * catalog.positionScale;
            const dy =
              (positions_q[(start + 1) * 2 + 1] - positions_q[start * 2 + 1]) *
              catalog.positionScale;
            const speed = Math.hypot(dx, dy) * catalog.sampleRate;
            const { points } = rollout(
              frames,
              (frame) => [actions[(start + frame) * 2], actions[(start + frame) * 2 + 1]],
              speed,
              catalog.sampleRate,
            );
            const sign = points.at(-1)[1] < 0 ? -1 : 1;
            const path = new Int16Array(frames * 2);
            for (let frame = 0; frame < frames; frame++) {
              const [x, y] = points[frame];
              path[frame * 2] = Math.round(x / catalog.positionScale);
              path[frame * 2 + 1] = Math.round((sign * y) / catalog.positionScale);
            }
            sources.set(path, { key, index: indices[i], start });
            return path;
          });
        });
      }),
    );
    for (const rows of batch) {
      for (const path of rows) paths.push(path);
    }
  }
  return plotPathGroups(paths, pathGroupCount).map((group) => ({
    ...group,
    source: sources.get(group.representative),
  }));
}

// Bounds must describe the normalized rollouts, not the original ten-second paths.
export function fittingWindowCatalog(catalog, groups, radiusMetres) {
  const min = [0, 0];
  const max = [0, 0];
  const points = new Map();
  for (const { members } of groups) {
    for (const path of members) {
      for (let i = 0; i < path.length; i += 2) {
        const x = path[i];
        const y = path[i + 1];
        // The two signed 16-bit coordinates fit in one key without collisions.
        const key = (x << 16) | (y & 0xffff);
        if (!points.has(key)) points.set(key, [x, y]);
        min[0] = Math.min(min[0], x);
        min[1] = Math.min(min[1], y);
        max[0] = Math.max(max[0], x);
        max[1] = Math.max(max[1], y);
      }
    }
  }
  const hull = concaveHull([...points.values()], radiusMetres / catalog.positionScale).map(
    (point) => point.map((value) => value * catalog.positionScale),
  );
  return {
    ...catalog,
    windowCount: groups.reduce((count, group) => count + group.members.length, 0),
    windowStrideFrames: Math.round(catalog.sampleRate),
    frames: Math.round(5 * catalog.sampleRate) + 1,
    timeStart: 0,
    bounds: [min, max],
    hull,
    footprint: [],
  };
}
