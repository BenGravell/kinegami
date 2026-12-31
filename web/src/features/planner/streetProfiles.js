import { carWidth } from '../../visualization/carGeometry.js';

export const cityRoadBorder = { color: '#a6a6a6', width: 0.275 };

// A lane change in the map is spread over 36 m. The cubic has zero slope
// at both ends. Its complementary halves sum to one at a shared node.
const reach = 18;
export function blendWeight(distance) {
  const t = Math.max(0, (reach - distance) / (2 * reach));
  return t * t * (3 - 2 * t);
}

const length = ([x, y], [u, v]) => Math.hypot(u - x, v - y);
const heading = ([x, y], [u, v]) => Math.atan2(v - y, u - x);

// Pair the straightest incoming/outgoing carriageways. A diverging ramp
// cannot take a through road's markings away from it at a fork.
function continuations(streets, ways) {
  const starts = new Map(),
    ends = new Map();
  for (const [i, street] of streets.entries()) {
    if (!street.oneWay) continue;
    const ids = ways[i][3];
    for (const [map, id] of [
      [starts, ids[0]],
      [ends, ids.at(-1)],
    ]) {
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(street);
    }
  }
  const prev = new Map(),
    next = new Map();
  for (const [node, incoming] of ends) {
    const pairs = [];
    for (const a of incoming)
      for (const b of starts.get(node) ?? []) {
        const turn = heading(a.points.at(-2), a.points.at(-1)) - heading(b.points[0], b.points[1]);
        if (Math.cos(turn) < 0.7) continue;
        const score =
          Math.cos(turn) + (a.kind === b.kind ? 1 : 0) + (a.name && a.name === b.name ? 0.5 : 0);
        pairs.push({ a, b, score });
      }
    for (const { a, b } of pairs.sort((a, b) => b.score - a.score)) {
      if (next.has(a) || prev.has(b)) continue;
      next.set(a, b);
      prev.set(b, a);
    }
  }
  return { prev, next };
}

function count(street) {
  return street.lanes ?? (street.kind === 'motorway' ? 3 : 1);
}

// K1 is the rightmost through lane. Sum the nearby changes so even a
// sequence of short ways gets one continuous reference line.
function laneSteps(street, links, distances) {
  const steps = [];
  let current = street,
    d = 0;
  while (d < reach && links.has(current)) {
    const other = links.get(current);
    const change = count(other) - count(current);
    if (change) steps.push([d, change]);
    current = other;
    const span = distances.get(other).at(-1);
    if (!span) break;
    d += span;
  }
  return steps;
}

function extra(steps, s) {
  let total = 0;
  for (const [d, change] of steps) total += change * blendWeight(d + s);
  return total;
}

// Limit widening per metre even when a short connecting way cannot
// accommodate the whole transition. Propagation follows real graph nodes.
const slope = 0.15;
export function prepareStreets(streets, ways, nodes, widthOf, laneWidth) {
  const radii = new Float64Array(nodes.length);
  const links = nodes.map(() => []);
  const distances = new Map();
  const { prev, next } = continuations(streets, ways);
  for (const [i, street] of streets.entries()) {
    const ids = ways[i][3],
      s = [0];
    for (let j = 1; j < ids.length; j++) {
      const a = ids[j - 1],
        b = ids[j],
        d = length(nodes[a], nodes[b]);
      links[a].push([b, d]);
      links[b].push([a, d]);
      s.push(s.at(-1) + d);
    }
    distances.set(street, s);
  }
  for (const [i, street] of streets.entries()) {
    const ids = ways[i][3],
      s = distances.get(street),
      span = s.at(-1);
    const start = laneSteps(street, prev, distances),
      end = laneSteps(street, next, distances);
    const lanes = count(street);
    const base = widthOf(street) / 2;
    const offset = (d) => ((extra(start, d) + extra(end, span - d)) * laneWidth) / 2;
    for (let j = 0; j < ids.length; j++) {
      const shift = offset(s[j]);
      radii[ids[j]] = Math.max(
        radii[ids[j]],
        base,
        street.oneWay ? ((lanes - 1) * laneWidth) / 2 + Math.abs(shift) + carWidth / 2 : 0,
      );
    }
  }
  const queue = Array.from(radii.keys());
  for (let i = 0; i < queue.length; i++) {
    const a = queue[i];
    for (const [b, d] of links[a]) {
      const r = radii[a] - slope * d;
      if (r > radii[b]) {
        radii[b] = r;
        queue.push(b);
      }
    }
  }
  for (const [i, street] of streets.entries()) {
    const ids = ways[i][3],
      base = widthOf(street) / 2;
    const max = Math.max(...ids.map((id) => radii[id]));
    if (max <= base) continue;
    const p = street.points,
      surface = [[...p[0], radii[ids[0]]]],
      indices = [0];
    for (let j = 1; j < p.length; j++) {
      const a = radii[ids[j - 1]],
        b = radii[ids[j]];
      const [x, y] = p[j - 1],
        [u, v] = p[j],
        d = length(p[j - 1], p[j]);
      const low = Math.max(base, (a + b - slope * d) / 2);
      function taper(from, to, r1, r2) {
        if (to - from < 1e-6) return;
        const steps = r1 === r2 ? 1 : Math.ceil(to - from);
        for (let k = 1; k <= steps; k++) {
          const t = k / steps,
            f = (from + (to - from) * t) / d;
          surface.push([x + (u - x) * f, y + (v - y) * f, r1 + (r2 - r1) * t * t * (3 - 2 * t)]);
        }
      }
      const left = Math.max(0, (a - low) / slope),
        right = Math.min(d, d - (b - low) / slope);
      taper(0, left, a, low);
      if (right - left > 1e-6) taper(left, right, low, low);
      taper(Math.max(left, right), d, low, b);
      surface[surface.length - 1] = [u, v, b];
      indices.push(surface.length - 1);
    }
    street.surface = surface;
    street.indices = indices;
    const margin = max - base;
    street.bounds.left -= margin;
    street.bounds.top -= margin;
    street.bounds.right += margin;
    street.bounds.bottom += margin;
  }
  for (const street of streets) {
    if (!street.oneWay) {
      street.stripes = [street.points];
      continue;
    }
    const p = street.points,
      s = distances.get(street),
      span = s.at(-1),
      lanes = count(street);
    const start = laneSteps(street, prev, distances),
      end = laneSteps(street, next, distances);
    const before = prev.get(street),
      after = next.get(street);
    const regular = Array.from({ length: lanes - 1 }, () => []);
    // Extra dividers enter from the left edge of the narrower road.
    const tails = (other) =>
      Array.from({ length: other ? Math.max(0, count(other) - lanes) : 0 }, () => []);
    const from = tails(before),
      to = tails(after);
    street.stripes = [...regular, ...from, ...to];
    if (!street.stripes.length) continue;
    const angles = p.map((point, j) =>
      heading(p[j - 1] ?? before?.points.at(-2) ?? point, p[j + 1] ?? after?.points[1] ?? point),
    );
    function paint(j, t) {
      const [x, y] = p[j - 1],
        [u, v] = p[j];
      const d = s[j - 1] + t * (s[j] - s[j - 1]);
      const turn = angles[j] - angles[j - 1];
      const angle = angles[j - 1] + t * Math.atan2(Math.sin(turn), Math.cos(turn));
      const k1 = ((lanes - 1 + extra(start, d) + extra(end, span - d)) * laneWidth) / 2;
      const point = (offset) => [
        x + t * (u - x) - Math.sin(angle) * offset,
        y + t * (v - y) + Math.cos(angle) * offset,
      ];
      for (const [k, line] of regular.entries()) line.push(point(k1 - (k + 0.5) * laneWidth));
      function tail(lines, along) {
        const limit = Math.min(reach, span / 2);
        if (!lines.length || along > limit + 1e-6 || !limit) return;
        const edge = -radiusAt(street, j, t, widthOf(street) / 2);
        const f = Math.min(1, along / limit);
        const weight = f * f * (3 - 2 * f);
        for (const [k, line] of lines.entries()) {
          const offset = k1 - (lanes + k - 0.5) * laneWidth;
          line.push(point(offset + (edge - offset) * weight));
        }
      }
      tail(from, d);
      tail(to, span - d);
    }
    paint(1, 0);
    for (let j = 1; j < p.length; j++) {
      const delta = s[j] - s[j - 1];
      const limit = Math.min(reach, span / 2);
      if ((start.length && s[j - 1] < reach) || (end.length && span - s[j] < reach)) {
        const stations = new Set();
        for (let d = Math.floor(s[j - 1]) + 1; d < s[j]; d++)
          if (d < reach || span - d < reach) stations.add(d);
        for (const d of [limit, span - limit]) if (d > s[j - 1] && d < s[j]) stations.add(d);
        for (const d of [...stations].sort((a, b) => a - b)) paint(j, (d - s[j - 1]) / delta);
      }
      paint(j, 1);
    }
  }
}

// Interpolate along the original edge without changing routing node IDs.
export function radiusAt(street, index, t, base) {
  if (!street.surface) return base;
  const points = street.surface;
  const first = street.indices[index - 1],
    last = street.indices[index];
  const start = points[first];
  const d = t * length(start, points[last]);
  let s = 0;
  for (let i = first + 1; i <= last; i++) {
    const [, , r] = points[i - 1];
    const end = length(start, points[i]);
    if (d <= end && end > s) return r + ((points[i][2] - r) * (d - s)) / (end - s);
    s = end;
  }
  return points[last][2];
}

// Each piece is the convex hull of two discs. Use their external tangents
// so the rendered silhouette agrees with the tapered pavement query.
const paths = new WeakMap();
export function surfacePath(street, padding = 0) {
  if (!paths.has(street)) paths.set(street, new Map());
  const cache = paths.get(street);
  if (cache.has(padding)) return cache.get(padding);
  const path = new Path2D();
  traceSurface(path, street, padding);
  cache.set(padding, path);
  return path;
}

export function traceSurface(path, street, padding) {
  const p = street.surface;
  for (let i = 1; i < p.length; i++) {
    const [x, y, a] = p[i - 1],
      [u, v, b] = p[i];
    const d = length(p[i - 1], p[i]);
    if (!d) continue;
    const theta = Math.atan2(v - y, u - x),
      alpha = Math.acos((a - b) / d);
    path.moveTo(
      x + (a + padding) * Math.cos(theta - alpha),
      y + (a + padding) * Math.sin(theta - alpha),
    );
    path.arc(u, v, b + padding, theta - alpha, theta + alpha);
    path.arc(x, y, a + padding, theta + alpha, theta - alpha + 2 * Math.PI);
    path.closePath();
  }
}
