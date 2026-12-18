import map from './davis.json' with { type: 'json' };
import { stepHighway, laneWidth } from './roadPlanner.js';

const { nodes, ways } = map;
const distance = ([x, y], [u, v]) => Math.hypot(x - u, y - v);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const graph = nodes.map(() => []);
export const streets = ways.map(([kind, name, oneWay, ids]) => {
  const points = ids.map((id) => nodes[id]);
  const street = { kind, name, oneWay, points };
  for (let i = 1; i < ids.length; i++) {
    const a = ids[i - 1],
      b = ids[i],
      length = distance(nodes[a], nodes[b]);
    graph[a].push({ from: a, to: b, length, street });
    if (!oneWay) graph[b].push({ from: b, to: a, length, street });
  }
  // The simplified freeway has three lanes per carriageway.
  if (kind === 'motorway') {
    street.stripes = [-1, 1].map((sign) =>
      points.map(([x, y], i) => {
        const a = points[Math.max(0, i - 1)],
          b = points[Math.min(points.length - 1, i + 1)];
        const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const offset = (sign * laneWidth) / 2;
        return [x - offset * Math.sin(angle), y + offset * Math.cos(angle)];
      }),
    );
  } else street.stripes = oneWay ? [] : [points];
  return street;
});

// Dijkstra between ordered waypoints. Shared OSM nodes connect streets, while
// geometric crossings alone (such as the freeway overpass) do not.
export function routeBetween(start, end) {
  const costs = new Map([[start, 0]]),
    previous = new Map(),
    open = new Set([start]);
  while (open.size) {
    let current;
    for (const id of open)
      if (current === undefined || costs.get(id) < costs.get(current)) current = id;
    if (current === end) break;
    open.delete(current);
    for (const edge of graph[current]) {
      const cost = costs.get(current) + edge.length;
      if (cost >= (costs.get(edge.to) ?? Infinity)) continue;
      costs.set(edge.to, cost);
      previous.set(edge.to, edge);
      open.add(edge.to);
    }
  }
  const path = [];
  for (let id = end; id !== start;) {
    const edge = previous.get(id);
    if (!edge) throw new Error('Unreachable mission waypoint ' + id);
    path.push(edge);
    id = edge.from;
  }
  return path.reverse();
}

export const missions = [
  { name: 'D Street', via: [154, 535, 587] },
  { name: 'C Street', via: [154, 196, 588] },
  { name: 'F Street', via: [154, 212, 844] },
];
function describe({ kind, name }, returning) {
  if (kind === 'motorway') return returning ? 'I-80 west · Finish' : 'I-80 west';
  if (kind === 'motorway_link') return returning ? 'On-ramp to I-80' : 'Exit to Richards Blvd';
  return name;
}

// Round junctions with quadratic curves, then sample the driving lane by
// distance. The local planner's x is arc length and y is lateral deviation.
export function buildRoute(index) {
  const stops = [965, 441, 401, 141, ...missions[index].via, 141, 401, 415, 466];
  const edges = stops.slice(1).flatMap((end, i) => routeBetween(stops[i], end));
  const center = [],
    legs = [];
  let returning = false,
    crossing;
  function append(point, street) {
    const prev = center.at(-1);
    const s = prev ? prev.s + distance(point, prev.point) : 0;
    if (prev && s === prev.s) return;
    const name = describe(street, returning);
    if (name !== legs.at(-1)?.name) legs.push({ name, s });
    center.push({ point, s, street });
  }
  append(nodes[edges[0].from], edges[0].street);
  for (const [i, edge] of edges.entries()) {
    const next = edges[i + 1],
      b = nodes[edge.to];
    if (edge.to === 154) returning = true;
    if (!next) {
      append(b, edge.street);
      break;
    }
    const r = Math.min(13, edge.length * 0.48, next.length * 0.48);
    const a = mix(b, nodes[edge.from], r / edge.length),
      c = mix(b, nodes[next.to], r / next.length);
    for (let j = 0; j <= 12; j++) {
      const t = j / 12;
      append(mix(mix(a, b, t), mix(b, c, t), t), j < 6 ? edge.street : next.street);
      if (edge.to === 146 && j === 6) crossing = center.at(-1).s;
    }
  }
  const length = Math.floor(center.at(-1).s);
  let k = 1;
  const samples = Array.from({ length: length + 1 }, (_, s) => {
    while (center[k].s < s) k++;
    const a = center[k - 1],
      b = center[k];
    const [x, y] = mix(a.point, b.point, (s - a.s) / (b.s - a.s));
    const heading = Math.atan2(b.point[1] - a.point[1], b.point[0] - a.point[0]);
    const { kind, oneWay } = b.street;
    const limit =
      kind === 'motorway' ? 20 : kind === 'motorway_link' ? 14 : kind === 'residential' ? 8 : 11;
    return { x, y, heading, offset: oneWay ? 0 : laneWidth / 2, limit };
  });
  // Blend right-hand lane offsets where divided and undivided roads meet.
  const offsets = samples.map((p) => p.offset);
  for (let i = 0; i < samples.length; i++) {
    const window = offsets.slice(Math.max(0, i - 10), i + 11);
    samples[i].offset = window.reduce((sum, v) => sum + v, 0) / window.length;
  }
  for (let i = length; i >= 0; i--) {
    const before = samples[Math.max(0, i - 4)],
      after = samples[Math.min(length, i + 4)];
    const angle = after.heading - before.heading;
    const curvature = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) / 8;
    samples[i].limit = Math.min(
      samples[i].limit,
      Math.sqrt(2.2 / curvature),
      Math.sqrt((samples[i + 1]?.limit ?? 20) ** 2 + 5),
    );
  }
  return {
    straight: true,
    legs,
    samples,
    length,
    crossing,
    edges,
    overview: center.map(({ point }) => point.join(',')).join(' '),
    limitAt: (x) => samples[Math.max(0, Math.min(length, Math.round(x)))].limit,
  };
}
export const routes = missions.map((_, i) => buildRoute(i));

export function worldPose(road, s, lateral = 0, yaw = 0) {
  const i = Math.min(road.length - 1, Math.max(0, Math.floor(s)));
  const a = road.samples[i],
    b = road.samples[i + 1];
  const t = s - i,
    heading = Math.atan2(b.y - a.y, b.x - a.x);
  const offset = lateral + a.offset + (b.offset - a.offset) * t;
  return {
    x: a.x + t * (b.x - a.x) - offset * Math.sin(heading),
    y: a.y + t * (b.y - a.y) + offset * Math.cos(heading),
    heading: heading + yaw,
  };
}

export function startMission(index = 0, leg = 0) {
  const road = routes[index],
    x = road.legs[leg].s;
  const speed = road.limitAt(x) * 0.85;
  return {
    index,
    road,
    ego: { x, y: 0, heading: 0, speed },
    distance: x,
    collision: false,
    time: 0,
    traffic: [38, 92, 162].map((gap, i) => ({
      x: x + gap,
      lane: 0,
      speed: Math.min(speed, road.limitAt(x + gap)),
      cruise: 15 + i * 2,
    })),
  };
}

export function stepMission(bank, state) {
  const { road, time } = state;
  const traffic = state.traffic.map((car) => ({
    ...car,
    targetSpeed: Math.min(car.cruise, road.limitAt(car.x)),
  }));
  // Cross traffic on 2nd Street enters only when the IDM platoon leaves a gap.
  // Its forecast also participates in the ego planner's collision cost.
  let crossCar = road.crossCar;
  if (
    !crossCar &&
    Math.abs(state.ego.x - road.crossing) < 110 &&
    time >= (state.nextCross ?? 0) &&
    traffic.every((car) => Math.abs(car.x + car.speed * 4 - road.crossing) > 24)
  ) {
    crossCar = { x: road.crossing + 1.7, y: -32, speed: 8, heading: Math.PI / 2 };
  }
  const next = stepHighway(bank, { ...state, road: { ...road, crossCar }, traffic });
  const dt = 1 / bank.sample_rate_hz;
  const turn = worldPose(road, next.ego.x).heading - worldPose(road, state.ego.x).heading;
  next.ego.lateralAcceleration +=
    (next.ego.speed * Math.atan2(Math.sin(turn), Math.cos(turn))) / dt;
  if (crossCar) {
    next.road.crossCar = { ...crossCar, y: crossCar.y + dt * crossCar.speed };
    if (next.road.crossCar.y > 40) next.road.crossCar = null;
  }
  return {
    ...next,
    nextCross: crossCar && !road.crossCar ? time + 11 : state.nextCross,
    index: state.index,
    time: time + dt,
    complete: next.distance >= road.length,
  };
}
