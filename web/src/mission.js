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
  { name: 'D Street', via: [154, 497, 492, 535, 196, 793, 798, 587] },
  { name: 'C Street', via: [154, 535, 492, 200, 196, 123, 118, 793, 588] },
  { name: 'F Street', via: [154, 212, 224, 323, 312, 212, 844] },
];
function describe({ kind, name }, returning) {
  if (kind === 'motorway') return returning ? 'I-80 west · Finish' : 'I-80 west';
  if (kind === 'motorway_link') return returning ? 'On-ramp to I-80' : 'Exit to Richards Blvd';
  return name;
}

// Round junctions with quadratic curves, then sample the driving lane by
// distance. The local planner's x is arc length and y is lateral deviation.
export function buildRoute(index) {
  const stops = [959, 441, 401, 141, ...missions[index].via, 141, 401, 415, 477];
  const edges = stops.slice(1).flatMap((end, i) => routeBetween(stops[i], end));
  const center = [],
    legs = [];
  let returning = false;
  const crossings = [];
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
      if (
        j === 6 &&
        graph[edge.to].length >= 3 &&
        edge.street.name === next.street.name &&
        edge.street.kind === 'residential'
      )
        crossings.push(center.at(-1).s);
    }
  }
  const exit = legs[1].s;
  const merge = legs.at(-1).s;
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
    // Use the rightmost freeway lane as the route origin. Ease it into
    // the ramp centre where OSM's two centre lines share a node.
    const blend = Math.max(0, Math.min(1, Math.max(exit - s, s - merge) / 55));
    const offset = oneWay ? laneWidth * blend * blend * (3 - 2 * blend) : laneWidth / 2;
    return { x, y, heading, offset, limit };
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
    samples[i].tangent = Math.atan2(after.y - before.y, after.x - before.x);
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
    exit,
    merge,
    freewayAt: (s) => s < exit - 50 || s > merge + 50,
    legs,
    samples,
    length,
    crossings,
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
    delta = b.tangent - a.tangent,
    heading =
      a.tangent + Math.max(0, Math.min(1, t)) * Math.atan2(Math.sin(delta), Math.cos(delta));
  const offset = lateral + a.offset + (b.offset - a.offset) * t;
  return {
    x: a.x + t * (b.x - a.x) - offset * Math.sin(heading),
    y: a.y + t * (b.y - a.y) + offset * Math.cos(heading),
    heading: heading + yaw,
  };
}

// Lane numbers use half-lane units, matching trafficPose. Right is zero.
function freewayTraffic(x, index) {
  const layouts = [
    [
      [38, 0, 9],
      [72, -2, 12],
      [32, -4, 19],
    ],
    [
      [45, 0, 10],
      [4, -2, 18],
      [95, -2, 12],
      [56, -4, 19],
    ],
    [
      [40, 0, 9],
      [44, -2, 10],
      [10, -4, 18],
    ],
  ];
  return [...layouts[index], [185, 0, 10], [230, -2, 11]].map(([gap, lane, speed]) => ({
    x: x + gap,
    lane,
    speed,
    cruise: speed,
    freeway: true,
  }));
}

function localTraffic(road, x) {
  return [38, 92, 162].map((gap, i) => ({
    x: x + gap,
    lane: 0,
    speed: Math.min(road.limitAt(x) * 0.85, road.limitAt(x + gap)),
    cruise: 15 + i * 2,
  }));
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
    traffic:
      leg === 0 || leg === road.legs.length - 1
        ? freewayTraffic(leg === 0 ? x : x + 55, index)
        : localTraffic(road, x),
    passes: 0,
    finalTraffic: x >= road.merge,
    townTraffic: x >= road.exit,
  };
}

export function stepMission(bank, state) {
  const { road, time } = state;
  const x = state.ego.x;
  // Through traffic continues along I-80 instead of following the exit.
  let actors = state.traffic.filter(
    (car) => !car.freeway || car.x >= road.merge || (x < road.exit && car.x < road.exit),
  );
  const townTraffic = state.townTraffic || x > road.exit - 65;
  if (townTraffic && !state.townTraffic) actors.push(...localTraffic(road, road.exit + 35));
  const finalTraffic = state.finalTraffic || x >= road.merge;
  if (finalTraffic && !state.finalTraffic) {
    const entering = freewayTraffic(road.merge + 55, state.index);
    actors = actors.filter((car) =>
      entering.every((other) => other.lane !== car.lane || Math.abs(other.x - car.x) > 30),
    );
    actors.push(...entering);
  }
  const traffic = actors.map((car) => ({
    ...car,
    targetSpeed: Math.min(car.cruise, road.limitAt(car.x)),
  }));
  // Cross traffic at straight-through junctions enters only when the IDM platoon leaves a gap.
  // Its forecast also participates in the ego planner's collision cost.
  let crossCar = road.crossCar;
  const crossing = road.crossings.find((s) => s > x - 15 && s < x + 100);
  if (
    !crossCar &&
    crossing !== undefined &&
    time >= (state.nextCross ?? 0) &&
    traffic.every((car) => Math.abs(car.x + car.speed * 4 - crossing) > 24)
  ) {
    crossCar = { x: crossing - 1.7, y: -32, speed: 8, heading: Math.PI / 2 };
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
    townTraffic,
    finalTraffic,
    passes:
      state.passes +
      next.traffic.filter((car, i) => car.freeway && traffic[i].x >= x && car.x < next.ego.x)
        .length,
    nextCross: crossCar && !road.crossCar ? time + 11 : state.nextCross,
    index: state.index,
    time: time + dt,
    complete: next.distance >= road.length,
  };
}
