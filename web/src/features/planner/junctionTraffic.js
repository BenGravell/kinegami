import { city } from './cityMap.js';
import { variation } from './destinationActors.js';
import { worldPose } from './worldPose.js';
import corners from './atlas/city/corners.json' with { type: 'json' };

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

// Follow the outbound carriageway when the shared two-way street ends.
// The ego route can enter the junction on a separate, one-way approach.
export function oncomingExit(road, station, buildRoute) {
  const sample = road.samples[Math.round(station)];
  const approach = worldPose(road, station, 0, Math.PI, true);
  const direction = (edge) => {
    const [x, y] = city.nodes[edge.from];
    const [u, v] = city.nodes[edge.to];
    return Math.atan2(v - y, u - x);
  };
  let node;
  let nearest = 8;
  for (const [id, [x, y]] of city.nodes.entries()) {
    const distance = Math.hypot(sample.x - x, sample.y - y);
    if (distance < nearest && city.graph[id].length > 1) {
      nearest = distance;
      node = id;
    }
  }
  const path = [];
  let heading = approach.heading;
  let previous;
  let length = 0;
  const approachName = road.legs.findLast((leg) => leg.s < station - 1)?.name;
  while (node !== undefined && length < 200) {
    const choices = city.graph[node].filter(
      (edge) =>
        edge.to !== previous &&
        !corners.blocked.some(([a, b, c]) => a === previous && b === node && c === edge.to),
    );
    const alignment = (edge) => Math.cos(direction(edge) - heading);
    // Prefer the other carriageway of the same divided street at the split.
    const paired =
      !path.length &&
      choices.find(
        (edge) => edge.street.oneWay && edge.street.name === approachName && alignment(edge) > -0.5,
      );
    const exit = paired || choices.sort((a, b) => alignment(b) - alignment(a))[0];
    if (!exit || alignment(exit) < -0.5) break;
    path.push(exit);
    length += exit.length;
    heading = direction(exit);
    previous = node;
    node = exit.to;
  }
  // A custom trip can start mid-block, outside the mapped street graph.
  let graph = { nodes: city.nodes, streets: [] };
  if (!path.length) {
    const end = [approach.x + 200 * Math.cos(heading), approach.y + 200 * Math.sin(heading)];
    graph = { nodes: [[approach.x, approach.y], end], streets: [] };
    path.push({ from: 0, to: 1, length: 200, street: { oneWay: true, kind: 'residential' } });
  }
  const track = buildRoute([], undefined, { graph, path, localEndpoints: true });
  // Match the incoming lane and heading at the handoff, then ease onto the exit.
  const { x, y, tangent, offset } = track.samples[0];
  const turn = approach.heading - tangent;
  const laneOffset = (sample.offset + road.samples[Math.floor(station)].offset) / 2;
  for (let i = 0; i < Math.min(12, track.samples.length); i++) {
    const p = track.samples[i];
    const t = i / 12;
    const weight = 1 - t * t * (3 - 2 * t);
    p.x += (approach.x - x) * weight;
    p.y += (approach.y - y) * weight;
    p.offset += (laneOffset - offset) * weight;
    p.tangent += Math.atan2(Math.sin(turn), Math.cos(turn)) * weight;
  }
  return track;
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
