import { city } from './cityMap.js';
import { variation } from './destinationActors.js';

// Only shared nodes can carry cross traffic. A geometric intersection can
// also be an overpass. Index junctions once, independently of the chosen route.
const tile = (value) => Math.floor(value / 16);
const key = (x, y) => x * 10000 + y;
let junctions;

function indexJunctions() {
  const index = new Map();
  for (const [node, edges] of city.graph.entries()) {
    if (edges.length < 3) continue;
    const [x, y] = city.nodes[node];
    const id = key(tile(x), tile(y));
    if (!index.has(id)) index.set(id, []);
    index.get(id).push(node);
  }
  return index;
}

function transverseRoad(sample, seed, station) {
  junctions ??= indexJunctions();
  const nodes = junctions.get(key(tile(sample.x), tile(sample.y))) ?? [];
  for (const node of nodes) {
    const [x, y] = city.nodes[node];
    if (Math.hypot(x - sample.x, y - sample.y) > 1.5) continue;
    const edges = city.graph[node].filter(({ to, street, length }) => {
      if (street.oneWay || length < 18) return false;
      const [u, v] = city.nodes[to];
      return Math.abs(Math.cos(Math.atan2(v - y, u - x) - sample.tangent)) < 0.4;
    });
    if (edges.length !== 2) continue;
    const [a, b] = edges;
    const [u, v] = city.nodes[a.to];
    const [w, z] = city.nodes[b.to];
    if ((u - x) * (w - x) + (v - y) * (z - y) > -0.95 * a.length * b.length) continue;
    const [approach, exit] = variation(seed, station, 8) < 0.5 ? edges : [b, a];
    return [{ ...approach, from: approach.to, to: node }, exit];
  }
}

// Look for a transverse street as it enters the traffic window. Drivers
// approach from a sampled position and cruise speed on their own road.
export function junctionTraffic({ road, ego, seed, nextJunction }, buildRoute) {
  const end = Math.min(road.length - 10, Math.floor(ego.station + 105));
  let station = Math.max(nextJunction ?? 0, Math.ceil(ego.station + 70));
  for (; station <= end; station++) {
    const sample = road.samples[station];
    if (!sample.walkable || variation(seed, station, 9) > 0.5) continue;
    const path = transverseRoad(sample, seed, station);
    if (!path) continue;
    const track = buildRoute([], undefined, {
      graph: { nodes: city.nodes, streets: [] },
      path,
      localEndpoints: true,
    });
    const x = Math.max(0, path[0].length - 15 - 45 * variation(seed, station, 10));
    const pace = 0.55 + 0.4 * variation(seed, station, 11);
    const car = {
      track,
      junction: station,
      crossingStation: path[0].length,
      lane: 0,
      x,
      pace,
      speed: track.limitAt(x) * pace,
    };
    return { car, nextJunction: station + 35 };
  }
  return { nextJunction: station };
}
