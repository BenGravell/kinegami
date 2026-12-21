import davisMap from './davis.json' with { type: 'json' };
import stockholmMap from './stockholm.json' with { type: 'json' };
import {
  stepHighway,
  laneWidth,
  speedLimit,
  trafficRecycleDistance,
  trafficPose,
} from './roadPlanner.js';

const distance = ([x, y], [u, v]) => Math.hypot(x - u, y - v);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
function makeGraph({ nodes, ways }) {
  const graph = nodes.map(() => []);
  const streets = ways.map(([kind, name, oneWay, ids]) => {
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
  function routeBetween(start, end) {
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
  return { nodes, streets, routeBetween };
}
const davis = makeGraph(davisMap);
const stockholm = makeGraph(stockholmMap);
export const { streets, routeBetween } = davis;

function describe({ kind, name }, returning) {
  if (kind === 'motorway') return returning ? 'I-80 west · Finish' : 'I-80 west';
  if (kind === 'motorway_link') return returning ? 'On-ramp to I-80' : 'Exit to Richards Blvd';
  return name;
}

// Round junctions with quadratic curves, then sample the driving lane by
// distance. The local planner's x is arc length and y is lateral deviation.
function buildRoute(
  stops,
  finish,
  { graph = davis, describeStreet = describe, isDavis = true } = {},
) {
  const { nodes, streets, routeBetween } = graph;
  const edges = stops.slice(1).flatMap((end, i) => routeBetween(stops[i], end));
  const center = [],
    legs = [];
  let returning = false;
  const crossings = [];
  let secondStreet;
  let finishDistance;
  function append(point, street) {
    const prev = center.at(-1);
    const s = prev ? prev.s + distance(point, prev.point) : 0;
    if (prev && s === prev.s) return;
    const name = describeStreet(street, returning);
    if (name !== legs.at(-1)?.name) legs.push({ name, s });
    center.push({ point, s, street });
  }
  append(nodes[edges[0].from], edges[0].street);
  for (const [i, edge] of edges.entries()) {
    const next = edges[i + 1],
      b = nodes[edge.to];
    if (isDavis ? edge.to === 587 : edge.street.kind !== 'motorway' && i > 0) returning = true;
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
      // Olive Drive crosses Richards Boulevard on both legs.
      if (isDavis && j === 6 && edge.to === 547) crossings.push(center.at(-1).s);
      if (isDavis && j === 6 && edge.to === 146) secondStreet = center.at(-1).s;
      if (j === 6 && edge.to === finish) finishDistance = Math.floor(center.at(-1).s);
    }
  }
  const exit = legs[1]?.s ?? 0;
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
    const offset = oneWay
      ? isDavis || kind === 'motorway'
        ? laneWidth * blend * blend * (3 - 2 * blend)
        : 0
      : laneWidth / 2;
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
    streets,
    exit,
    merge,
    freewayAt: (s) => s < exit - 50 || s > merge + 50,
    legs,
    samples,
    length: finishDistance ?? length,
    crossings,
    secondStreet,
    edges,
    overview: center
      .filter(({ s }) => finishDistance === undefined || s <= finishDistance)
      .map(({ point }) => point.join(','))
      .join(' '),
    limitAt: (x) => samples[Math.max(0, Math.min(length, Math.round(x)))].limit,
  };
}
// Richards Blvd to two blocks bounded by E, 3rd, D and 1st Streets.
// Keep mapped pavement beyond the finish for vehicles ahead of the ego.
export const route = buildRoute(
  [959, 441, 401, 141, 154, 535, 798, 587, 141, 401, 415, 477, 480],
  477,
);
const throughRoad = buildRoute([959, 441, 415]);
const oliveRoutes = [buildRoute([902, 547, 645]), buildRoute([645, 547, 902])];
const secondRoute = buildRoute([793, 146, 977]);
export const crossingStreets = [...oliveRoutes[0].edges, ...secondRoute.edges].map(
  (edge) => edge.street,
);
export const throughStreets = throughRoad.edges.map((edge) => edge.street);

export function worldPose(road, s, lateral = 0, yaw = 0, centered = false) {
  const i = Math.min(road.samples.length - 2, Math.max(0, Math.floor(s)));
  const a = road.samples[i],
    b = road.samples[i + 1];
  const t = s - i,
    delta = b.tangent - a.tangent,
    heading =
      a.tangent + Math.max(0, Math.min(1, t)) * Math.atan2(Math.sin(delta), Math.cos(delta));
  const offset = centered ? lateral : lateral + a.offset + (b.offset - a.offset) * t;
  return {
    x: a.x + t * (b.x - a.x) - offset * Math.sin(heading),
    y: a.y + t * (b.y - a.y) + offset * Math.cos(heading),
    heading: heading + yaw,
  };
}

// Keep the exact map pose for rendering, and project onto the ego route for scoring.
function projectActor(road, point, x) {
  for (let i = 0; i < 4; i++) {
    const base = worldPose(road, x);
    x += (point.x - base.x) * Math.cos(base.heading) + (point.y - base.y) * Math.sin(base.heading);
  }
  const base = worldPose(road, x);
  const y =
    (point.y - base.y) * Math.cos(base.heading) - (point.x - base.x) * Math.sin(base.heading);
  return { x, y, heading: point.heading - base.heading, world: point };
}

function attachThroughRoad(route, throughRoad) {
  route.throughPose = (station, lane) => {
    const offset = laneWidth + (lane * laneWidth) / 2;
    const point = worldPose(throughRoad, station, offset, 0, true);
    if (station < route.exit - 20) {
      const base = worldPose(route, station);
      const y =
        (point.y - base.y) * Math.cos(base.heading) - (point.x - base.x) * Math.sin(base.heading);
      return { station, x: station, y, heading: 0, world: point };
    }
    return { station, ...projectActor(route, point, station) };
  };
}
attachThroughRoad(route, throughRoad);

function describeStockholm({ kind, name }, returning) {
  if (kind === 'motorway') return returning ? 'Route 75 east · Globen' : 'E20 east · Västberga';
  if (kind === 'motorway_link')
    return name === 'Östra Åbypåfarten' || name === '75'
      ? 'On-ramp to Route 75'
      : 'Exit to Södertäljevägen';
  if (kind === 'secondary_link') return 'Årstabergsvägen';
  return name;
}
const stockholmOptions = { graph: stockholm, describeStreet: describeStockholm, isDavis: false };
export const stockholmRoute = buildRoute(
  stockholmMap.missionStops,
  stockholmMap.finish,
  stockholmOptions,
);
attachThroughRoad(
  stockholmRoute,
  buildRoute(stockholmMap.throughStops, undefined, stockholmOptions),
);

export const missions = {
  davis: {
    name: 'Davis',
    route,
    wideView: '-700 -850 2100 1900',
    detailView: '-530 -785 1330 1250',
    marker: [55, 38],
    routeWidth: 21,
  },
  stockholm: {
    name: 'Stockholm',
    route: stockholmRoute,
    wideView: '-2200 -650 4550 1900',
    detailView: '-850 -550 1550 1150',
    marker: [85, 38],
    routeWidth: 28,
  },
};
route.mission = 'davis';
stockholmRoute.mission = 'stockholm';

const crossingApproach = 16;
function crossingActor(road, crossing, street, station, arrival, speed) {
  const at = (time) => {
    const s = station + (time - arrival) * speed;
    const point = worldPose(street, s);
    return { ...projectActor(road, point, crossing), speed, time, arrival, at };
  };
  return at(0);
}

// Lane numbers use half-lane units, matching trafficPose. Right is zero.
function freewayTraffic(x, returning, shortApproach = false) {
  const leaders = returning
    ? [
        [40, 0, 9],
        [44, -2, 10],
        [10, -4, 18],
      ]
    : [
        [38, 0, 9],
        [72, -2, 12],
        [32, -4, 19],
      ];
  return [...leaders, [185, 0, 10], [230, -2, 11]].map(([gap, lane, cruise]) => ({
    x: x + gap,
    lane,
    // Near Västberga the exit is too close for a safe overtake and return.
    speed: shortApproach ? Math.max(cruise, 17) : cruise,
    cruise: shortApproach ? Math.max(cruise, 17) : cruise,
    freeway: true,
    through: !returning,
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

export function startMission(leg = 0, mission = 'davis') {
  const road = missions[mission].route,
    complete = leg === road.legs.length,
    x = complete ? road.length : road.legs[leg].s;
  const speed = road.limitAt(x) * 0.85;
  return {
    road,
    ego: { x, y: 0, heading: 0, speed },
    distance: x,
    complete,
    collision: false,
    time: 0,
    traffic:
      leg === 0 || leg >= road.legs.length - 1
        ? freewayTraffic(leg === 0 ? x : x + 55, leg !== 0, leg === 0 && road.exit < 200)
        : localTraffic(road, x),
    passes: 0,
    finalTraffic: x >= road.merge,
    townTraffic: x >= road.exit,
  };
}

export function stepMission(bank, state) {
  const { road, time } = state;
  const x = state.ego.x;
  const ego = worldPose(road, x, state.ego.y);
  const dt = 1 / bank.sample_rate_hz;
  // Allow for both cars moving between the lifecycle check and the displayed frame.
  const outside = (point) =>
    Math.hypot(point.x - ego.x, point.y - ego.y) > trafficRecycleDistance + 2 * speedLimit * dt;
  const actors = [...state.traffic];
  const townTraffic = state.townTraffic || x > road.exit - 65;
  if (townTraffic && !state.townTraffic)
    actors.push(
      ...localTraffic(road, road.exit + 35).filter((car) => outside(worldPose(road, car.x))),
    );
  const finalTraffic = state.finalTraffic || x >= road.merge - 90;
  if (finalTraffic && !state.finalTraffic) {
    const entering = freewayTraffic(road.merge + 55, true);
    actors.push(
      ...entering.filter(
        (car) =>
          outside(worldPose(road, car.x, (car.lane * laneWidth) / 2)) &&
          actors.every((other) => other.lane !== car.lane || Math.abs(other.x - car.x) > 30),
      ),
    );
  }
  const traffic = actors.map((car) => ({
    ...car,
    targetSpeed: car.through ? car.cruise : Math.min(car.cruise, road.limitAt(car.x)),
  }));
  // Cross traffic at straight-through junctions enters only when the IDM platoon leaves a gap.
  // Its forecast also participates in the ego planner's collision cost.
  let crossCar = road.crossCar;
  const crossing = road.crossings.find((s) => s > x && s < x + 180);
  if (
    !crossCar &&
    crossing !== undefined &&
    time >= (state.nextCross ?? 0) &&
    traffic.every((car) => Math.abs(car.x + car.speed * crossingApproach - crossing) > 24)
  ) {
    const olive = oliveRoutes[road.crossings.indexOf(crossing)];
    const candidate = crossingActor(road, crossing, olive, olive.crossings[0], crossingApproach, 8);
    if (outside(candidate.world)) crossCar = candidate;
  }
  // Start offscreen on 2nd and occupy the lane just as an unbraked ego would arrive.
  // Only the crossing car is scripted. The planner chooses how much to brake.
  const remaining = road.secondStreet - x;
  if (!crossCar && remaining > 0 && remaining <= trafficRecycleDistance - 5) {
    const arrival = remaining / road.limitAt(road.secondStreet) + 0.5;
    crossCar = crossingActor(
      road,
      road.secondStreet,
      secondRoute,
      secondRoute.secondStreet,
      arrival,
      6,
    );
  }
  const next = stepHighway(bank, { ...state, road: { ...road, crossCar }, traffic });
  const turn = worldPose(road, next.ego.x).heading - worldPose(road, state.ego.x).heading;
  next.ego.lateralAcceleration +=
    (next.ego.speed * Math.atan2(Math.sin(turn), Math.cos(turn))) / dt;
  if (crossCar) {
    next.road.crossCar =
      crossCar.time > crossCar.arrival && outside(crossCar.world)
        ? null
        : crossCar.at(crossCar.time + dt);
  }
  // Through traffic continues along I-80 instead of following the exit.
  const visible = (car) => {
    if (car.through) return car.x < road.exit + 150 || !outside(trafficPose(car, road).world);
    return car.x <= road.length || !outside(worldPose(road, car.x, (car.lane * laneWidth) / 2));
  };
  next.plan.predictions = next.plan.predictions.filter((_, i) =>
    i === traffic.length ? next.road.crossCar : visible(next.traffic[i]),
  );
  return {
    ...next,
    traffic: next.traffic.filter(visible),
    townTraffic,
    finalTraffic,
    passes:
      state.passes +
      next.traffic.filter((car, i) => car.freeway && traffic[i].x >= x && car.x < next.ego.x)
        .length,
    nextCross: crossCar && !road.crossCar ? time + 11 : state.nextCross,
    time: time + dt,
    complete: next.distance >= road.length,
  };
}
