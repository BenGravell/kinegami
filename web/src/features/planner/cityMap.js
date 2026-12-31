import { prepareStreets, radiusAt } from './streetProfiles.js';
import corners from './atlas/city/corners.json' with { type: 'json' };
import map from './atlas/city/roads.json' with { type: 'json' };
import nvdb from './atlas/city/nvdb.json' with { type: 'json' };
import { laneWidth } from './roadGeometry.js';
import { carWidth } from '../../visualization/carGeometry.js';

const distance = ([x, y], [u, v]) => Math.hypot(x - u, y - v);

export function streetWidth(street) {
  if (street.width) return street.width;
  if (street.lanes) return street.lanes * laneWidth;
  return street.kind === 'motorway' ? 3 * laneWidth : street.oneWay ? 4.8 : 2 * laneWidth;
}

export function makeGraph({ nodes, ways, widths }, overlay) {
  const graph = nodes.map(() => []);
  const streets = ways.map(([highway, name, oneWay, ids, osmLanes], index) => {
    // Stockholm's divided trunk roads use the same lane model as motorways.
    const kind =
      highway === 'trunk' ? 'motorway' : highway === 'trunk_link' ? 'motorway_link' : highway;
    const points = ids.map((id) => nodes[id]);
    const lanes = osmLanes ?? overlay?.lanes[index];
    const street = { kind, name, oneWay, points, lanes };
    // Width measures the whole pavement, including possible shoulders.
    // Keep the travel lanes independent and reject widths that cannot fit them.
    const count = lanes ?? (kind === 'motorway' ? 3 : oneWay ? 1 : 2);
    const minimum = (count - 1) * laneWidth + carWidth;
    for (const [source, width] of [
      ['NVDB', overlay?.widths[index]],
      ['OSM', widths?.[index]],
    ]) {
      if (width >= minimum && width <= count * laneWidth + 2 * laneWidth) {
        street.width = width;
        street.widthSource = source;
        break;
      }
    }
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
    return street;
  });
  prepareStreets(streets, ways, nodes, streetWidth, laneWidth);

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
  return { nodes, streets, routeBetween, graph };
}
const [x, y, radius] = map.bounds;
export const cityBounds = { x, y, radius };
export const city = makeGraph(map, nvdb);
export const crosswalk = { width: 3, spacing: 0.82, stripeWidth: 0.4 };

// Recorded crossings are vertices on the street that supplied the bearing.
// Use the rendered pavement radius, including any widening near a junction.
function recordedCrossings() {
  const marks = new Map(map.crossings.map((mark) => [mark.slice(0, 2).join(), mark]));
  const crossings = [];
  for (const street of city.streets) {
    for (const [i, point] of street.points.entries()) {
      const key = point.join();
      const mark = marks.get(key);
      if (!mark) continue;
      const halfLength = street.surface?.[street.indices[i]][2] ?? streetWidth(street) / 2;
      crossings.push([...mark, halfLength]);
      marks.delete(key);
    }
  }
  return crossings;
}

export const cityCrossings = recordedCrossings();

const tile = (x) => Math.floor(x / 128);
const crossingTiles = new Map();
const setback = 6;
function indexCrossing(mark) {
  const [x, y] = mark;
  for (let i = tile(x - setback); i <= tile(x + setback); i++) {
    for (let j = tile(y - setback); j <= tile(y + setback); j++) {
      const key = i * 10000 + j;
      if (!crossingTiles.has(key)) crossingTiles.set(key, []);
      crossingTiles.get(key).push(mark);
    }
  }
}
for (const mark of cityCrossings) indexCrossing(mark);

// Count physical approaches, including incoming one-way streets. A shared
// node distinguishes a junction from a bridge over another road.
function inferCrossings() {
  const approaches = city.graph.map((edges) => edges.slice());
  for (const edges of city.graph) {
    for (const { from, to, street, length } of edges) {
      if (street.oneWay) approaches[to].push({ to: from, street, length });
    }
  }
  const local = new Set(['residential', 'living_street', 'unclassified']);
  for (const [node, neighbors] of approaches.entries()) {
    if (neighbors.length < 3) continue;
    if (neighbors.some(({ street }) => !local.has(street.kind) || streetWidth(street) > 8))
      continue;
    const [x, y] = city.nodes[node];
    const arms = neighbors.map(({ to, length, street }) => {
      const [u, v] = city.nodes[to];
      return { angle: Math.atan2(v - y, u - x), length, street, to };
    });
    for (const arm of arms) {
      const { angle, length } = arm;
      // Avoid overlapping stripes on short blocks and shallow forks.
      if (length < 2 * setback + crosswalk.width) continue;
      if (arms.some((other) => other !== arm && Math.cos(other.angle - angle) > 0.5)) continue;
      const u = x + setback * Math.cos(angle);
      const v = y + setback * Math.sin(angle);
      const nearby = crossingTiles.get(tile(u) * 10000 + tile(v)) ?? [];
      if (nearby.some(([a, b]) => Math.hypot(a - u, b - v) < setback)) continue;
      const { street, to } = arm;
      const fromIndex = street.points.indexOf(city.nodes[node]);
      const toIndex = street.points.indexOf(city.nodes[to]);
      const t = fromIndex < toIndex ? setback / length : 1 - setback / length;
      const halfLength = radiusAt(street, Math.max(fromIndex, toIndex), t, streetWidth(street) / 2);
      const mark = [u, v, angle, halfLength];
      cityCrossings.push(mark);
      indexCrossing(mark);
    }
  }
}
inferCrossings();

// Match the nearest metre of the route, in either travel direction. A stripe
// on a nearby side street must not trigger a crossing across the ego lane.
export function crosswalkAt({ x, y, tangent, offset }) {
  const marks = crossingTiles.get(tile(x) * 10000 + tile(y)) ?? [];
  for (const [u, v, angle, halfLength] of marks) {
    const dx = x - u;
    const dy = y - v;
    if (Math.hypot(dx, dy) > crosswalk.width / 2) continue;
    const alignment = Math.cos(tangent - angle);
    if (Math.abs(alignment) < 0.95) continue;
    const along = dx * Math.cos(tangent) + dy * Math.sin(tangent);
    if (Math.abs(along) > 0.5) continue;
    const lane = (dy * Math.cos(tangent) - dx * Math.sin(tangent) + offset) / alignment;
    if (Math.abs(lane) < halfLength) return { x: u, y: v, angle, lane, halfLength };
  }
}

// Index pavement separately from the routable graph. A cutout must never
// become a new road or a snap target, particularly at grade separations.
export const cityCorners = [];
const tiles = new Map();
for (const line of corners.patches) {
  const xs = [],
    ys = [];
  for (let i = 0; i < line.length; i += 2) {
    xs.push(line[i] / 10);
    ys.push(line[i + 1] / 10);
  }
  const minX = tile(Math.min(...xs) - 2),
    maxX = tile(Math.max(...xs) + 2);
  const minY = tile(Math.min(...ys) - 2),
    maxY = tile(Math.max(...ys) + 2);
  const patch = { points: xs.map((x, i) => [x, ys[i]]), width: 3.4, stripes: [] };
  cityCorners.push(patch);
  for (let x = minX; x <= maxX; x++)
    for (let y = minY; y <= maxY; y++) {
      const key = x * 10000 + y;
      if (!tiles.has(key)) tiles.set(key, []);
      tiles.get(key).push(patch);
    }
}
export function visibleCorners({ x, y }, radius) {
  const result = new Set();
  for (let i = tile(x - radius); i <= tile(x + radius); i++)
    for (let j = tile(y - radius); j <= tile(y + radius); j++) {
      for (const p of tiles.get(i * 10000 + j) ?? []) result.add(p);
    }
  return result;
}
