import { writeFileSync } from 'node:fs';
import { city } from '../../../journey/src/features/planner/cityMap.js';
import { radiusAt } from '../../../journey/src/features/planner/streetProfiles.js';
import { customRoute, streetWidth, worldPose } from '../../../journey/src/features/planner/mission.js';
import { junctionWidth, minimumInnerRadius } from '../../../journey/src/features/planner/roadGeometry.js';

// Independent check of both polyline turning angles and the interpolated
// heading used by the simulation. Two-sample links are straight chords.
function innerRadius(road) {
  let minimum = Infinity;
  for (const centered of [true, false]) {
    let p = worldPose(road, 0, 0, 0, centered),
      h;
    for (let i = 1; i < road.samples.length; i++) {
      const q = worldPose(road, i, 0, 0, centered);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      const yaw = Math.atan2(q.y - p.y, q.x - p.x);
      const dh = yaw - (h ?? yaw);
      const dt = q.heading - p.heading;
      const curvature = Math.max(
        Math.abs(Math.atan2(Math.sin(dh), Math.cos(dh))) / d,
        Math.abs(Math.atan2(Math.sin(dt), Math.cos(dt))) / d,
      );
      const halfWidth = centered ? road.samples[i].halfWidth : junctionWidth / 2;
      minimum = Math.min(minimum, 1 / curvature - halfWidth);
      p = q;
      h = yaw;
    }
  }
  return minimum;
}

function clearance([x, y], edge) {
  const [a, b] = city.nodes[edge.from],
    [u, v] = city.nodes[edge.to];
  const t = Math.max(0, Math.min(1, ((x - a) * (u - a) + (y - b) * (v - b)) / edge.length ** 2));
  const points = edge.street.points;
  const from = city.nodes[edge.from],
    to = city.nodes[edge.to];
  const index = points.findIndex(
    (point, i) =>
      (point === to && points[i - 1] === from) || (point === from && points[i - 1] === to),
  );
  const forward = points[index] === to;
  const radius = radiusAt(edge.street, index, forward ? t : 1 - t, streetWidth(edge.street) / 2);
  return radius - Math.hypot(x - a - t * (u - a), y - b - t * (v - b));
}

const blocked = [],
  patches = [];
let turns = 0,
  corrected = 0,
  minRadius = Infinity,
  short = 0;
for (const edges of city.graph)
  for (const a of edges)
    for (const b of city.graph[a.to]) {
      if (a.from === b.to) continue;
      turns++;
      const nodes = [city.nodes[a.from], city.nodes[a.to], city.nodes[b.to]];
      const road = customRoute({ nodes, segments: [a.street, b.street] });
      if (road.samples.length < 3) short++;
      const radius = innerRadius(road);
      if (!(radius >= minimumInnerRadius)) {
        blocked.push([a.from, a.to, b.to]);
        continue;
      }
      minRadius = Math.min(minRadius, radius);
      if (road.cutouts.length) corrected++;
      for (const { points } of road.cutouts) {
        // Store only the missing inside pavement, in decimetres. Avoid widening
        // parallel approaches or painting a shortcut across an entire block.
        const gaps = points.map((p) => Math.max(clearance(p, a), clearance(p, b)));
        const first = gaps.findIndex((d) => d < 1.45),
          last = gaps.findLastIndex((d) => d < 1.45);
        if (first < 0 || Math.min(...gaps) < -6) continue;
        const line = points.slice(Math.max(0, first - 2), last + 3);
        patches.push(
          line
            .filter((_, i) => i % 3 === 0 || i === line.length - 1)
            .flatMap((p) => p.map((x) => Math.round(x * 10))),
        );
      }
    }
const summary = {
  roads: city.streets.length,
  turns,
  short,
  corrected,
  blocked: blocked.length,
  patches: patches.length,
  minRadius,
};
console.log(summary);
writeFileSync(
  new URL('../../../journey/src/features/planner/atlas/city/corners.json', import.meta.url),
  JSON.stringify({ summary, blocked, patches }) + '\n',
);
