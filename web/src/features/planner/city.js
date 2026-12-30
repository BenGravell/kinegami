import { radiusAt } from './streetProfiles.js';
import corners from './atlas/city/corners.json' with { type: 'json' };
import map from './atlas/city/roads.json' with { type: 'json' };
import { tightCorner } from './roadGeometry.js';
import { customRoute } from './mission.js';
import { city, cityBounds, streetWidth } from './cityMap.js';
export { city, cityBounds, cityCorners, cityCrossings, visibleCorners } from './cityMap.js';

// Generated from all directed transitions by scripts/stockholm-corners.mjs.
// Only split the A* search state by incoming edge at restricted junctions.
const restrictions = new Map();
for (const [from, via, to] of corners.blocked) {
  if (!restrictions.has(via)) restrictions.set(via, new Map());
  const turns = restrictions.get(via);
  if (!turns.has(from)) turns.set(from, new Set());
  turns.get(from).add(to);
}
const nodeId = (key) => key % city.nodes.length;

const edgeId = (from, to) => from * city.nodes.length + to;

// A destination needs an approach from the through network as well as an
// exit. Prune both ways so the outbound lane of a cul-de-sac cannot make
// it look like a valid destination.
function classifyEdges() {
  const incoming = city.nodes.map(() => []);
  const edges = city.graph.flat();
  for (const edge of edges) incoming[edge.to].push(edge);
  function prune(reverse) {
    const dead = new Set();
    const queue = edges.slice();
    for (const { from, to } of queue) {
      const key = edgeId(from, to);
      if (dead.has(key)) continue;
      const next = reverse ? incoming[from] : city.graph[to];
      const possible = next.some((edge) => {
        if (dead.has(edgeId(edge.from, edge.to))) return false;
        const a = reverse ? edge.from : from;
        const b = reverse ? from : to;
        const c = reverse ? to : edge.to;
        return a !== c && !restrictions.get(b)?.get(a)?.has(c);
      });
      if (possible) continue;
      dead.add(key);
      for (const edge of reverse ? city.graph[to] : incoming[from]) queue.push(edge);
    }
    return dead;
  }
  return { deadEnds: prune(false), inaccessible: prune(true) };
}

let classification;
function canContinue(from, to) {
  classification ??= classifyEdges();
  return !classification.deadEnds.has(edgeId(from, to));
}

function canArrive(from, to) {
  return canContinue(from, to) && !classification.inaccessible.has(edgeId(from, to));
}

function blockedSegment(street, a, b) {
  return !canArrive(a, b) && (street.oneWay || !canArrive(b, a));
}

const blockedWidth = (street) => streetWidth(street) + 0.55;

export function* disallowedStretches() {
  for (const [index, street] of city.streets.entries()) {
    const ids = map.ways[index][3];
    let start;
    for (let i = 1; i <= ids.length; i++) {
      const blocked = i < ids.length && blockedSegment(street, ids[i - 1], ids[i]);
      if (blocked) {
        start ??= i - 1;
      } else if (start !== undefined) {
        yield { points: street.points.slice(start, i), width: blockedWidth(street) };
        start = undefined;
      }
    }
  }
}

function alongStreet({ a, b }, heading) {
  const [ax, ay] = map.nodes[a],
    [bx, by] = map.nodes[b];
  return (bx - ax) * Math.cos(heading) + (by - ay) * Math.sin(heading) >= 0;
}

export function canFinishOnApproach(pose) {
  const snap = snapRoad(pose, 12);
  if (!snap) return false;
  const { a, b, street } = snap;
  return alongStreet(snap, pose.heading) ? canContinue(a, b) : !street.oneWay && canContinue(b, a);
}

// Project onto a segment, not a junction. At overpasses prefer the vehicle's
// current bearing when finding the departure road.
export function snapDestination(point, tolerance) {
  return snapRoad(point, tolerance, true);
}

export function snapRoad({ x, y, heading }, tolerance = 0, destination = false) {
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
      // A hatched cap can overlap a junction or a parallel street. The
      // visible region takes priority over the nearest centerline there.
      const radius = radiusAt(street, i, t, streetWidth(street) / 2);
      if (distance > tolerance + radius && (!destination || distance > blockedWidth(street) / 2))
        continue;
      if (destination && blockedSegment(street, a, b)) {
        if (distance <= blockedWidth(street) / 2) return { blocked: true };
        continue;
      }
      if (distance > tolerance + radius) continue;
      const cosine = heading === undefined ? 1 : Math.cos(heading - Math.atan2(dy, dx));
      const score = distance + 5 * (1 - (street.oneWay ? cosine : Math.abs(cosine)));
      if (!best || score < best.score) best = { a, b, t, point, length, street, score };
    }
  }
  return best;
}

// A* with virtual endpoints. Neither click modifies the shared street graph.
export function routeTrip(start, end, heading, excluded = restrictions) {
  if (!start || !end || end.blocked) return null;
  if (Math.hypot(start.point[0] - end.point[0], start.point[1] - end.point[1]) < 1) return null;
  const endNode = end.t === 0 ? end.a : end.t === 1 ? end.b : undefined;
  const forwardEnd = canContinue(end.a, end.b);
  const backwardEnd = !end.street.oneWay && canContinue(end.b, end.a);
  if (endNode === undefined && !forwardEnd && !backwardEnd) return null;
  // A moving car must leave along its current bearing, even on a two-way road.
  const forward = start.street.oneWay || heading === undefined || alongStreet(start, heading);
  const backward = !start.street.oneWay && (heading === undefined || !forward);
  const origin = -1,
    goal = -2;
  const point = (id) =>
    id === goal ? end.point : id === origin ? start.point : map.nodes[nodeId(id)];
  const costs = new Map([[origin, 0]]),
    previous = new Map();
  const open = [{ id: origin, cost: 0, priority: 0 }];
  function visit(from, to, street, incoming) {
    const via = nodeId(from);
    if (incoming !== undefined) {
      const outgoing = to === goal ? (via === end.a ? end.b : end.a) : to;
      if (outgoing === incoming || excluded.get(via)?.get(incoming)?.has(outgoing)) return;
    }
    // Keep the initial approach separate so a loop can return to this
    // junction from a different direction and take the opposite lane.
    if (to !== goal && (excluded.has(to) || (from === origin && heading !== undefined)))
      to += (via + 2) * city.nodes.length;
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
      if (start.t === 1 || (forward && canContinue(start.a, start.b)))
        visit(id, start.b, start.street);
      if (start.t === 0 || (backward && canContinue(start.b, start.a)))
        visit(id, start.a, start.street);
      if (
        start.a === end.a &&
        start.b === end.b &&
        ((backward && backwardEnd && start.t > end.t) || (forward && forwardEnd && start.t < end.t))
      )
        visit(id, goal, start.street);
    } else {
      const via = nodeId(id);
      const prev = nodeId(previous.get(id).from);
      let incoming = prev;
      if (prev === origin) {
        incoming = via === start.a ? start.b : start.a;
        if (cost === 0 && heading === undefined) incoming = undefined;
      }
      if (via === endNode && cost > 0) {
        visit(id, goal, end.street);
        continue;
      }
      if (
        endNode === undefined &&
        ((via === end.a && forwardEnd) || (via === end.b && backwardEnd))
      )
        visit(id, goal, end.street, incoming);
      for (const edge of city.graph[via]) {
        if (canContinue(via, edge.to)) visit(id, edge.to, edge.street, incoming);
      }
    }
  }
  if (!previous.has(goal) || costs.get(goal) < 1) return null;
  const nodes = [end.point],
    segments = [];
  for (let id = goal; id !== origin;) {
    const {
      from,
      street: { kind, name, oneWay, lanes, width },
    } = previous.get(id);
    if (costs.get(id) > costs.get(from)) {
      nodes.push(point(from));
      segments.push({ kind, name, oneWay, lanes, width });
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

// Two valid individual turns can form an impossible hairpin on a short link.
// Retry without the sharpest nearby transition, only for this search.
export function roundedTrip(start, end, heading) {
  const excluded = new Map(restrictions);
  for (let attempt = 0; attempt < 6; attempt++) {
    const trip = routeTrip(start, end, heading, excluded);
    if (!trip) return null;
    const road = customRoute(trip);
    const tight = tightCorner(road.samples);
    if (!tight) return road;
    let worst = 0,
      index;
    for (let i = 1; i < trip.nodes.length - 1; i++) {
      const [x, y] = trip.nodes[i];
      if (Math.hypot(x - tight.x, y - tight.y) > 45) continue;
      const [a, b] = trip.nodes[i - 1],
        [u, v] = trip.nodes[i + 1];
      const turn = Math.atan2(v - y, u - x) - Math.atan2(y - b, x - a);
      const severity = 1 - Math.cos(turn);
      if (severity > worst) {
        worst = severity;
        index = i;
      }
    }
    if (index === undefined) return null;
    const via = city.nodes.indexOf(trip.nodes[index]);
    const from =
      index === 1
        ? via === start.a
          ? start.b
          : start.a
        : city.nodes.indexOf(trip.nodes[index - 1]);
    const to =
      index === trip.nodes.length - 2
        ? via === end.a
          ? end.b
          : end.a
        : city.nodes.indexOf(trip.nodes[index + 1]);
    const turns = new Map(excluded.get(via));
    turns.set(from, new Set(turns.get(from)).add(to));
    excluded.set(via, turns);
  }
  return null;
}
