import davisMap from './davis.json' with { type: 'json' };
import stockholmMap from './stockholm.json' with { type: 'json' };
import richardsonMap from './richardson.json' with { type: 'json' };
import bostonMap from './boston.json' with { type: 'json' };
import austinMap from './austin.json' with { type: 'json' };
import sodertaljeMap from './sodertalje.json' with { type: 'json' };
import { carLength, carWidth, rearOverhang } from '../../visualization/carSprite.js';
import {
  stepHighway,
  laneWidth,
  speedLimit,
  trafficRecycleDistance,
  trafficPose,
} from './roadPlanner.js';

const distance = ([x, y], [u, v]) => Math.hypot(x - u, y - v);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

export function streetWidth(street) {
  if (street.lanes) return street.lanes * laneWidth;
  return street.kind === 'motorway' ? 3 * laneWidth : street.oneWay ? 4.8 : 2 * laneWidth;
}

// The border encloses the round caps, joins and all lane markings. A circular
// viewport bound stays conservative as the camera rotates about the rear axle.
export function visibleStreets(road, { x, y }, radius) {
  return road.streets.filter(
    ({ bounds: b }) =>
      b.left <= x + radius &&
      b.right >= x - radius &&
      b.top <= y + radius &&
      b.bottom >= y - radius,
  );
}

// Index the rounded street strokes by tile so each corner only checks nearby segments.
function pavementCheck(road) {
  const tiles = new Map();
  const tile = (value) => Math.floor(value / 16);
  const key = (x, y) => x * 10000 + y;
  for (const street of road.streets) {
    const radius = streetWidth(street) / 2;
    for (let i = 1; i < street.points.length; i++) {
      const [x, y] = street.points[i - 1];
      const [u, v] = street.points[i];
      const dx = u - x;
      const dy = v - y;
      const lengthSquared = dx * dx + dy * dy;
      if (!lengthSquared) continue;
      const segment = { x, y, dx, dy, lengthSquared, radiusSquared: radius ** 2 };
      for (let a = tile(Math.min(x, u) - radius); a <= tile(Math.max(x, u) + radius); a++) {
        for (let b = tile(Math.min(y, v) - radius); b <= tile(Math.max(y, v) + radius); b++) {
          const id = key(a, b);
          if (!tiles.has(id)) tiles.set(id, []);
          tiles.get(id).push(segment);
        }
      }
    }
  }
  function paved(x, y) {
    const segments = tiles.get(key(tile(x), tile(y)));
    if (!segments) return false;
    for (const segment of segments) {
      const { dx, dy, lengthSquared, radiusSquared } = segment;
      const a = x - segment.x;
      const b = y - segment.y;
      const t = Math.max(0, Math.min(1, (a * dx + b * dy) / lengthSquared));
      if ((a - t * dx) ** 2 + (b - t * dy) ** 2 <= radiusSquared) return true;
    }
    return false;
  }
  return (station, lateral, yaw) => {
    const { x, y, heading } = worldPose(road, station, lateral, yaw);
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    const sideX = (carWidth / 2) * sin;
    const sideY = (carWidth / 2) * cos;
    const frontX = x + (carLength - rearOverhang) * cos;
    const frontY = y + (carLength - rearOverhang) * sin;
    const rearX = x - rearOverhang * cos;
    const rearY = y - rearOverhang * sin;
    return (
      paved(frontX - sideX, frontY + sideY) &&
      paved(frontX + sideX, frontY - sideY) &&
      paved(rearX - sideX, rearY + sideY) &&
      paved(rearX + sideX, rearY - sideY)
    );
  };
}

function makeGraph({ nodes, ways }) {
  const graph = nodes.map(() => []);
  const streets = ways.map(([highway, name, oneWay, ids, lanes]) => {
    // Stockholm's divided trunk roads use the same lane model as motorways.
    const kind =
      highway === 'trunk' ? 'motorway' : highway === 'trunk_link' ? 'motorway_link' : highway;
    const points = ids.map((id) => nodes[id]);
    const street = { kind, name, oneWay, points, lanes };
    const margin = (streetWidth(street) + 0.55) / 2;
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    street.bounds = {
      left: Math.min(...xs) - margin,
      right: Math.max(...xs) + margin,
      top: Math.min(...ys) - margin,
      bottom: Math.max(...ys) + margin,
    };
    for (let i = 1; i < ids.length; i++) {
      const a = ids[i - 1],
        b = ids[i],
        length = distance(nodes[a], nodes[b]);
      graph[a].push({ from: a, to: b, length, street });
      if (!oneWay) graph[b].push({ from: b, to: a, length, street });
    }
    // Older maps use three lanes per carriageway.
    if (kind === 'motorway') {
      const count = lanes ?? 3;
      street.stripes = Array.from({ length: count - 1 }, (_, lane) =>
        points.map(([x, y], i) => {
          const a = points[Math.max(0, i - 1)],
            b = points[Math.min(points.length - 1, i + 1)];
          const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
          const offset = (lane + 1 - count / 2) * laneWidth;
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
  {
    graph = davis,
    describeStreet = describe,
    isDavis = true,
    smoothTurns = false,
    localEndpoints = false,
    freewayLanes = 3,
  } = {},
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
    const name = describeStreet(street, returning) ?? legs.at(-1)?.name;
    if (name !== legs.at(-1)?.name) legs.push({ name, s });
    center.push({ point, s, street });
  }
  append(nodes[edges[0].from], edges[0].street);
  for (const [i, edge] of edges.entries()) {
    const next = edges[i + 1],
      b = nodes[edge.to];
    if (
      isDavis
        ? edge.to === 587
        : !['motorway', 'motorway_link', 'secondary_link'].includes(edge.street.kind)
    )
      returning = true;
    if (!next) {
      append(b, edge.street);
      break;
    }
    const incoming = Math.atan2(b[1] - nodes[edge.from][1], b[0] - nodes[edge.from][0]);
    const outgoing = Math.atan2(nodes[next.to][1] - b[1], nodes[next.to][0] - b[0]);
    const turn = Math.atan2(Math.sin(outgoing - incoming), Math.cos(outgoing - incoming));
    // On Stockholm's narrow two-way streets, the right-lane offset puts a
    // broadly rounded right turn outside the paved junction. A smaller
    // setback keeps the car inside the intersection (map y increases south).
    const tightRightTurn =
      !isDavis && !edge.street.oneWay && !next.street.oneWay && turn > Math.PI / 3;
    const r = Math.min(tightRightTurn ? 5 : 13, edge.length * 0.48, next.length * 0.48);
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
  // Routes with local endpoints can have a freeway in the middle or
  // stay on surface streets throughout.
  const exit = localEndpoints
    ? (center.findLast(({ street }) => street.kind === 'motorway')?.s ?? 0)
    : (legs[1]?.s ?? 0);
  const merge = localEndpoints
    ? (center.findLast(({ street }) => street.kind === 'motorway' && street.lanes !== 3)?.s ??
      Infinity)
    : edges.at(-1).street.kind === 'motorway'
      ? legs.at(-1).s
      : Infinity;
  const freewayOffset = ((freewayLanes - 1) * laneWidth) / 2;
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
      kind === 'motorway'
        ? 20
        : kind === 'motorway_link'
          ? 14
          : kind === 'service'
            ? 4
            : kind === 'residential'
              ? 8
              : 11;
    // Use the rightmost freeway lane as the route origin. Ease it into
    // the ramp centre where OSM's two centre lines share a node.
    const clearance = localEndpoints
      ? Math.min(s - merge, exit - s)
      : Math.max(exit - s, s - merge);
    const blend = Math.max(0, Math.min(1, clearance / 55));
    // Allow extra clearance for the front corner on narrow streets.
    const narrowStreet = kind === 'residential' || (isDavis && kind === 'tertiary');
    const offset = oneWay
      ? isDavis || kind === 'motorway'
        ? freewayOffset * blend * blend * (3 - 2 * blend)
        : 0
      : narrowStreet
        ? 1.5
        : laneWidth / 2;
    return { x, y, heading, offset, limit };
  });
  // Closely spaced nodes at junctions can leave a sharp bend even
  // after rounding each vertex. Average the path over two metres on either side.
  if (smoothTurns) {
    const points = samples.map(({ x, y }) => [x, y]);
    for (let i = 2; i < length - 1; i++) {
      const window = points.slice(i - 2, i + 3);
      samples[i].x = window.reduce((sum, p) => sum + p[0], 0) / window.length;
      samples[i].y = window.reduce((sum, p) => sum + p[1], 0) / window.length;
    }
  }
  // Blend right-hand lane offsets where divided and undivided roads meet.
  const offsets = samples.map((p) => p.offset);
  for (let i = 0; i < samples.length; i++) {
    const window = offsets.slice(Math.max(0, i - 10), i + 11);
    samples[i].offset = window.reduce((sum, v) => sum + v, 0) / window.length;
  }
  for (let i = length; i >= 0; i--) {
    const before = samples[Math.max(0, i - 4)],
      after = samples[Math.min(length, i + 4)];
    const near = samples[Math.max(0, i - 2)];
    const far = samples[Math.min(length, i + 2)];
    samples[i].tangent = Math.atan2(far.y - near.y, far.x - near.x);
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
    localEndpoints,
    freewayLanes,
    freewayOffset,
    freewayAt: (s) =>
      localEndpoints ? s > merge + 50 && s < exit - 50 : s < exit - 50 || s > merge + 50,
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
  const laneYaw = centered ? 0 : (a.laneYaw ?? 0) * (1 - t) + (b.laneYaw ?? 0) * t;
  return {
    x: a.x + t * (b.x - a.x) - offset * Math.sin(heading),
    y: a.y + t * (b.y - a.y) + offset * Math.cos(heading),
    heading: heading + laneYaw + yaw,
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
  route.onPavement = pavementCheck(route);
  // The mapped ramp starts on the freeway centreline. Follow the outer lane
  // until the ramp itself has moved out to that side.
  const side = route.localEndpoints ? -1 : 1;
  const start = route.localEndpoints ? Math.ceil(route.exit - 55) : 0;
  const end = route.localEndpoints ? route.exit + 150 : route.legs[2].s;
  for (let s = start; s < end; s++) {
    const sample = route.samples[s];
    const mainline = worldPose(throughRoad, s, 0, 0, true);
    const separation =
      (sample.y - mainline.y) * Math.cos(mainline.heading) -
      (sample.x - mainline.x) * Math.sin(mainline.heading);
    // Cancel the ramp's lateral displacement until it reaches the right lane.
    // Round the join to the ramp centreline over one lane width.
    const remaining =
      (route.localEndpoints ? laneWidth / 2 : route.freewayOffset) - Math.max(0, side * separation);
    const radius = laneWidth / 2;
    if (s >= route.exit && remaining <= -radius) break;
    const offset = remaining >= radius ? remaining : (remaining + radius) ** 2 / (4 * radius);
    const transition = route.localEndpoints ? Math.min(1, (s - start) / 55) : 1;
    sample.offset += transition * (side * offset - sample.offset);
  }
  // The vehicle follows the shifting lane, whose direction differs from the
  // ramp's tangent while the two centre lines separate.
  for (let s = Math.max(1, start); s < end; s++) {
    const before = worldPose(route, s - 1);
    const after = worldPose(route, s + 1);
    const sample = route.samples[s];
    const turn = Math.atan2(after.y - before.y, after.x - before.x) - sample.tangent;
    sample.laneYaw = Math.atan2(Math.sin(turn), Math.cos(turn));
  }
  route.throughPose = (station, lane) => {
    // At Kenmore Square the two through lanes continue on a narrower road.
    const shift = route.localEndpoints ? Math.max(0, Math.min(1, (station - route.exit) / 30)) : 0;
    const offset = route.freewayOffset + ((lane - shift) * laneWidth) / 2;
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
  if (kind === 'motorway')
    return returning ? 'Nynäsvägen north · Hammarbyslussen' : 'Route 75 east · Globen';
  if (kind === 'motorway_link')
    return returning ? 'On-ramp to Nynäsvägen' : 'Exit to Slakthusområdet';
  if (kind === 'secondary_link' && name.includes('Slakthusområdet'))
    return 'Exit to Slakthusområdet';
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

function describeRichardson({ kind, name }, returning) {
  if (kind === 'motorway')
    return returning ? 'President George Bush Turnpike east' : 'US 75 north · Arapaho Road';
  if (kind === 'motorway_link') return returning ? 'Turnpike on-ramp' : 'Exit to Campbell Road';
  if (name === 'North Central Expressway') return 'US 75 frontage road';
  if (name.endsWith('Campbell Road')) return 'Campbell Road west';
  if (kind === 'secondary_link') return 'President George Bush Highway';
  return name;
}

const richardsonOptions = {
  graph: makeGraph(richardsonMap),
  describeStreet: describeRichardson,
  isDavis: false,
  smoothTurns: true,
};
export const richardsonRoute = buildRoute(
  richardsonMap.missionStops,
  richardsonMap.finish,
  richardsonOptions,
);
attachThroughRoad(
  richardsonRoute,
  buildRoute(richardsonMap.throughStops, undefined, richardsonOptions),
);

function describeBoston({ kind, name }) {
  if (name === 'Medford Street') return '275 Medford Street';
  if (kind === 'primary_link' || name === 'New Rutherford Avenue') return 'Rutherford Avenue';
  if (kind === 'motorway_link') {
    if (name === 'Storrow Drive') return 'Entrance loop';
    if (name.startsWith('Kenmore')) return 'Exit to Kenmore Square';
    return name ? 'MA-28 S / MA-3 N' : null;
  }
  if (name === 'Leverett Circle Connector') return 'Leverett Connector';
  if (name === 'MA 3') return 'Storrow Drive';
  if (name === 'Brookline Avenue') return 'Fenway Park · Brookline Avenue';
  return name;
}

const bostonOptions = {
  graph: makeGraph(bostonMap),
  describeStreet: describeBoston,
  isDavis: false,
  smoothTurns: true,
  localEndpoints: true,
};
export const bostonRoute = buildRoute(bostonMap.missionStops, bostonMap.finish, bostonOptions);
attachThroughRoad(bostonRoute, buildRoute(bostonMap.throughStops, undefined, bostonOptions));

export const austinRoute = buildRoute(austinMap.missionStops, austinMap.finish, {
  graph: makeGraph(austinMap),
  describeStreet({ name, kind }) {
    if (name === 'Jenner Cove') return '7802 Jenner Cove';
    if (name === 'Research Boulevard') return 'Research Boulevard south';
    if (kind === 'service') return '11570 Research Boulevard';
    return name;
  },
  isDavis: false,
  smoothTurns: true,
  localEndpoints: true,
});
austinRoute.onPavement = pavementCheck(austinRoute);

const sodertaljeOptions = {
  graph: makeGraph(sodertaljeMap),
  describeStreet({ name, kind }) {
    if (kind === 'motorway') return 'E4/E20 south · Moraberg';
    if (name === 'E 20') return 'E20 · Saltskog Östra';
    if (name === 'Scania') return 'Exit to Scania';
    if (kind === 'service') return 'Industrivägen 21';
    return name;
  },
  isDavis: false,
  smoothTurns: true,
  freewayLanes: 2,
};
export const sodertaljeRoute = buildRoute(
  sodertaljeMap.missionStops,
  sodertaljeMap.finish,
  sodertaljeOptions,
);
attachThroughRoad(
  sodertaljeRoute,
  buildRoute(sodertaljeMap.throughStops, undefined, sodertaljeOptions),
);

export const missions = {
  austin: {
    name: 'Austin',
    route: austinRoute,
    wideView: '-1600 -2250 2600 4900',
    detailView: '-1250 -2170 1300 2050',
    detailLegs: [0, 6],
    marker: [115, 48],
    routeWidth: 48,
  },
  richardson: {
    name: 'Richardson',
    route: richardsonRoute,
    wideView: '-1900 -3000 4600 5500',
    detailView: '-1850 -1550 1500 2000',
    detailLegs: [4, 8],
    marker: [135, 38],
    routeWidth: 55,
  },
  boston: {
    name: 'Boston',
    route: bostonRoute,
    wideView: '-1900 -2400 3800 4800',
    detailView: '350 -1150 1450 1250',
    detailLegs: [4, 7],
    marker: [115, 36],
    routeWidth: 48,
  },
  sodertalje: {
    name: 'Södertälje',
    route: sodertaljeRoute,
    wideView: '-450 -950 1950 2900',
    detailView: '-250 650 1500 1250',
    detailLegs: [2, 7],
    marker: [72, 36],
    routeWidth: 32,
  },
  stockholm: {
    name: 'Stockholm',
    route: stockholmRoute,
    wideView: '1450 -550 2200 2100',
    detailView: '2250 550 1250 950',
    detailLegs: [2, 9],
    marker: [65, 30],
    routeWidth: 28,
  },
  davis: {
    name: 'Davis',
    route,
    wideView: '-700 -850 2100 1900',
    detailView: '-530 -785 1330 1250',
    marker: [55, 38],
    routeWidth: 21,
  },
};
route.mission = 'davis';
stockholmRoute.mission = 'stockholm';
richardsonRoute.mission = 'richardson';
bostonRoute.mission = 'boston';
austinRoute.mission = 'austin';
sodertaljeRoute.mission = 'sodertalje';

function stationNearNode(road, node) {
  const point = stockholmMap.nodes[node];
  return road.samples.reduce(
    (nearest, sample, s) => {
      const gap = distance([sample.x, sample.y], point);
      return gap < nearest.distance ? { s, distance: gap } : nearest;
    },
    { s: 0, distance: Infinity },
  ).s;
}

const charkCrossing = stationNearNode(stockholmRoute, 1379);
const charkTrafficRoad = buildRoute([1506, 1379, 1402, 1371, 1391], undefined, stockholmOptions);
const charkTrafficStation = stationNearNode(charkTrafficRoad, 1379);
const stockholmQueues = [
  { stop: stockholmRoute.legs[3].s - 9, count: 2, wait: 2 }, // Arenavägen / Hallvägen
  { stop: stockholmRoute.legs[6].s - 9, count: 2, wait: 2 }, // Styckmästargatan / Hallvägen
  { stop: stationNearNode(stockholmRoute, 1506) - 9, count: 2, wait: 2 }, // Hallvägen / Charkmästargatan
  { stop: stockholmRoute.legs[8].s - 9, count: 2, wait: 2 }, // Arenavägen / Enskedevägen
];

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
  const gaps = road.mission === 'stockholm' ? [45, 120] : [38, 92, 162];
  return gaps
    .filter((gap) => x + gap < road.samples.length)
    .map((gap, i) => ({
      x: x + gap,
      lane: 0,
      speed: Math.min(road.limitAt(x) * 0.85, road.limitAt(x + gap)),
      cruise: 15 + i * 2,
    }));
}

// Set up platoons at neighborhood junctions before they enter view. The lead
// car pauses at the junction; followers form a queue and move with IDM.
function addStockholmQueues(road, x, traffic, nextQueue, outside) {
  while (nextQueue < stockholmQueues.length && stockholmQueues[nextQueue].stop <= x + 230) {
    const queue = stockholmQueues[nextQueue];
    // Cars already heading toward the junction contribute to the queue size.
    const approaching = traffic.filter(
      (car) => !car.through && car.x >= x + 10 && car.x < queue.stop,
    ).length;
    const count = Math.max(1, queue.count - approaching);
    const cars = Array.from({ length: count }, (_, i) => ({
      x: queue.stop - i * 10,
      lane: 0,
      speed: 0,
      cruise: 11 + i,
      neighborhood: true,
      neighborhoodUntil: queue.stop + 90,
    })).filter(
      (car) =>
        car.x >= x + 10 &&
        outside(worldPose(road, car.x)) &&
        traffic.every((other) => other.through || Math.abs(other.x - car.x) >= 8),
    );
    if (cars.length) {
      cars[0].queueHead = nextQueue;
      traffic.push(...cars);
    }
    nextQueue++;
  }
  return nextQueue;
}

export function startMission(leg = 0, mission = 'davis') {
  const road = missions[mission].route,
    complete = leg === road.legs.length,
    x = complete ? road.length : road.legs[leg].s;
  const speed = road.limitAt(x) * 0.85;
  const traffic =
    !road.localEndpoints && (leg === 0 || x >= road.merge)
      ? freewayTraffic(leg === 0 ? x : x + 55, leg !== 0, leg === 0 && road.exit < 200).filter(
          ({ lane }) => lane >= -2 * (road.freewayLanes - 1),
        )
      : localTraffic(road, x);
  let nextQueue = 0;
  if (mission === 'stockholm') {
    nextQueue = stockholmQueues.findIndex(({ stop }) => stop >= x + 10);
    if (nextQueue < 0) nextQueue = stockholmQueues.length;
    if (x >= road.legs[2].s && nextQueue < stockholmQueues.length) {
      traffic.length = 0;
      nextQueue = addStockholmQueues(road, x, traffic, nextQueue, () => true);
      if (!traffic.length) traffic.push(...localTraffic(road, x));
    }
  }
  return {
    road,
    ego: { x, y: 0, heading: 0, speed },
    distance: x,
    complete,
    collision: false,
    time: 0,
    traffic,
    nextQueue,
    passes: 0,
    finalTraffic: x >= road.merge,
    townTraffic: road.localEndpoints || x >= road.exit,
  };
}

export function stepMission(bank, state, workspace) {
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
  const nextQueue =
    road.mission === 'stockholm'
      ? addStockholmQueues(road, x, actors, state.nextQueue ?? 0, outside)
      : state.nextQueue;
  let crossCars = road.crossCars ?? [];
  let charkStarted = state.charkStarted;
  if (
    road.mission === 'stockholm' &&
    !charkStarted &&
    charkCrossing - x <= 115 &&
    x < charkCrossing
  ) {
    charkStarted = true;
    // A close-moving convoy occupies the crossing throughout the ego's approach.
    crossCars = [10.5, 11.6, 12.7, 13.8]
      .map((arrival) =>
        crossingActor(road, charkCrossing, charkTrafficRoad, charkTrafficStation, arrival, 7),
      )
      .filter((car) => outside(car.world));
  }
  const finalTraffic = state.finalTraffic || x >= road.merge - 90;
  if (finalTraffic && !state.finalTraffic) {
    const entering = freewayTraffic(road.merge + 55, true);
    if (road.localEndpoints) {
      for (const car of entering) {
        car.through = car.lane !== -4;
        if (!car.through) {
          car.freeway = false;
          car.lane = 0;
        }
      }
    }
    actors.push(
      ...entering.filter(
        (car) =>
          outside(worldPose(road, car.x, (car.lane * laneWidth) / 2)) &&
          actors.every((other) => other.lane !== car.lane || Math.abs(other.x - car.x) > 30),
      ),
    );
  }
  const traffic = actors.map((car) => {
    const cruise = car.neighborhood && car.x >= road.legs[10].s ? 15 : car.cruise;
    let targetSpeed = car.through ? cruise : Math.min(cruise, road.limitAt(car.x));
    if (car.queueHead === undefined) return { ...car, targetSpeed };
    let releaseAt = car.releaseAt;
    const queue = stockholmQueues[car.queueHead];
    if (releaseAt === undefined) {
      // Start clearing the queue once the approaching ego reaches slow traffic,
      // or earlier if other cars have already begun to back up at the junction.
      const egoApproaching =
        car.x - x < 170 &&
        actors.some(
          (other) =>
            !other.through &&
            other.x >= x &&
            other.x <= car.x &&
            other.x - x < 25 &&
            other.speed < 2,
        );
      const queueBackedUp =
        actors.filter(
          (other) => !other.through && other.x <= car.x && car.x - other.x < 45 && other.speed < 2,
        ).length >
        queue.count + 1;
      if (egoApproaching || queueBackedUp) releaseAt = time + queue.wait;
    }
    if (releaseAt === undefined || time < releaseAt) targetSpeed = 0;
    return { ...car, targetSpeed, releaseAt };
  });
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
  const next = stepHighway(
    bank,
    { ...state, road: { ...road, crossCar, crossCars }, traffic },
    workspace,
  );
  const turn = worldPose(road, next.ego.x).heading - worldPose(road, state.ego.x).heading;
  next.ego.lateralAcceleration +=
    (next.ego.speed * Math.atan2(Math.sin(turn), Math.cos(turn))) / dt;
  if (crossCar) {
    next.road.crossCar =
      crossCar.time > crossCar.arrival && outside(crossCar.world)
        ? null
        : crossCar.at(crossCar.time + dt);
  }
  const activeCrossCars = crossCars.map((car) =>
    car.time > car.arrival && outside(car.world) ? null : car.at(car.time + dt),
  );
  next.road.crossCars = activeCrossCars.filter(Boolean);
  // Through traffic stays on the main road past the exit.
  const visible = (car) => {
    if (car.through) return car.x < road.exit + 150 || !outside(trafficPose(car, road).world);
    if (car.neighborhood && car.x > car.neighborhoodUntil && outside(worldPose(road, car.x)))
      return false;
    return car.x <= road.length || !outside(worldPose(road, car.x, (car.lane * laneWidth) / 2));
  };
  next.plan.predictions = next.plan.predictions.filter((_, i) =>
    i < traffic.length
      ? visible(next.traffic[i])
      : crossCar
        ? next.road.crossCar
        : activeCrossCars[i - traffic.length],
  );
  return {
    ...next,
    traffic: next.traffic.filter(visible),
    townTraffic,
    finalTraffic,
    nextQueue,
    charkStarted,
    passes:
      state.passes +
      next.traffic.filter((car, i) => car.freeway && traffic[i].x >= x && car.x < next.ego.x)
        .length,
    nextCross: crossCar && !road.crossCar ? time + 11 : state.nextCross,
    time: time + dt,
    complete: next.distance >= road.length,
  };
}
