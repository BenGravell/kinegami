import map from './atlas/city/roads.json' with { type: 'json' };
import { makeGraph, streetWidth } from './mission.js';

const [x, y, radius] = map.bounds;
export const cityBounds = { x, y, radius };
export const city = makeGraph(map);
export const cityCrossings = map.crossings;

// Project onto a segment, not a junction. At overpasses prefer the vehicle's
// current bearing when finding the departure road.
export function snapRoad({ x, y, heading }, tolerance = 0) {
  if (Math.hypot(x - cityBounds.x, y - cityBounds.y) > cityBounds.radius) return null;
  let best;
  for (const [index, street] of city.streets.entries()) {
    const b = street.bounds;
    if (
      x < b.left - tolerance ||
      x > b.right + tolerance ||
      y < b.top - tolerance ||
      y > b.bottom + tolerance
    )
      continue;
    const ids = map.ways[index][3];
    for (let i = 1; i < ids.length; i++) {
      const a = ids[i - 1],
        b = ids[i];
      const [u, v] = map.nodes[a],
        [r, s] = map.nodes[b];
      const dx = r - u,
        dy = s - v;
      const length = Math.hypot(dx, dy);
      const t = Math.max(0, Math.min(1, ((x - u) * dx + (y - v) * dy) / (length * length)));
      const point = [u + t * dx, v + t * dy];
      const distance = Math.hypot(point[0] - x, point[1] - y);
      if (distance > tolerance + streetWidth(street) / 2) continue;
      const cosine = heading === undefined ? 1 : Math.cos(heading - Math.atan2(dy, dx));
      const score = distance + 5 * (1 - (street.oneWay ? cosine : Math.abs(cosine)));
      if (!best || score < best.score) best = { a, b, t, point, length, street, score };
    }
  }
  return best;
}

// A* with virtual endpoints. Neither click modifies the shared street graph.
export function routeTrip(start, end, heading, allowTurnaround = false) {
  if (!start || !end) return null;
  // A moving car must leave along its current bearing, even on a two-way road.
  const [ax, ay] = map.nodes[start.a],
    [bx, by] = map.nodes[start.b];
  const forward =
    start.street.oneWay ||
    heading === undefined ||
    (bx - ax) * Math.cos(heading) + (by - ay) * Math.sin(heading) >= 0;
  const backward = !start.street.oneWay && (heading === undefined || !forward);
  const ahead = forward ? start.b : start.a;
  const behind = forward ? start.a : start.b;
  const origin = -1,
    goal = -2;
  const point = (id) => (id === goal ? end.point : id === origin ? start.point : map.nodes[id]);
  const costs = new Map([[origin, 0]]),
    previous = new Map();
  const open = [{ id: origin, cost: 0, priority: 0 }];
  function visit(from, to, street) {
    const [x, y] = point(from),
      [u, v] = point(to);
    const cost = costs.get(from) + Math.hypot(x - u, y - v);
    if (cost >= (costs.get(to) ?? Infinity)) return;
    costs.set(to, cost);
    previous.set(to, { from, street });
    const priority = cost + Math.hypot(end.point[0] - u, end.point[1] - v);
    let lo = 0,
      hi = open.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (open[mid].priority > priority) lo = mid + 1;
      else hi = mid;
    }
    open.splice(lo, 0, { id: to, cost, priority });
  }
  while (open.length) {
    const { id, cost } = open.pop();
    if (id === goal) break;
    if (cost !== costs.get(id)) continue;
    if (id === origin) {
      if (forward || start.t === 1) visit(id, start.b, start.street);
      if (backward || start.t === 0) visit(id, start.a, start.street);
      if (
        start.a === end.a &&
        start.b === end.b &&
        ((backward && start.t >= end.t) || (forward && start.t <= end.t))
      )
        visit(id, goal, start.street);
    } else {
      // Going to the next shape point and immediately doubling back would
      // reverse the car in the middle of the street. Prefer a loop instead.
      const departing = heading !== undefined && !allowTurnaround && id === ahead;
      const backToGoal = departing && (end.a === ahead ? end.b : end.a) === behind;
      if (!backToGoal && (id === end.a || (id === end.b && (!end.street.oneWay || end.t === 1))))
        visit(id, goal, end.street);
      for (const edge of city.graph[id]) {
        if (departing && edge.to === behind) continue;
        visit(id, edge.to, edge.street);
      }
    }
  }
  if (!previous.has(goal) && heading !== undefined && !allowTurnaround)
    return routeTrip(start, end, heading, true);
  if (!previous.has(goal) || costs.get(goal) < 1) return null;
  const nodes = [end.point],
    segments = [];
  for (let id = goal; id !== origin;) {
    const {
      from,
      street: { kind, name, oneWay },
    } = previous.get(id);
    if (costs.get(id) > costs.get(from)) {
      nodes.push(point(from));
      segments.push({ kind, name, oneWay });
    }
    id = from;
  }
  const xs = nodes.map((p) => p[0]),
    ys = nodes.map((p) => p[1]);
  const left = Math.min(...xs),
    top = Math.min(...ys);
  const w = Math.max(...xs) - left,
    h = Math.max(...ys) - top;
  const size = Math.max(300, w, h) * 1.15;
  const viewBox = [left + (w - size) / 2, top + (h - size) / 2, size, size].join(' ');
  return { size, viewBox, nodes: nodes.reverse(), segments: segments.reverse() };
}
