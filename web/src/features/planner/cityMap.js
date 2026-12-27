import { prepareStreets } from './streetProfiles.js';
import corners from './atlas/city/corners.json' with { type: 'json' };
import map from './atlas/city/roads.json' with { type: 'json' };
import nvdb from './atlas/city/nvdb.json' with { type: 'json' };
import { laneWidth } from './roadPlanner.js';
import { carWidth } from '../../visualization/carSprite.js';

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
export const cityCrossings = map.crossings;

// Index pavement separately from the routable graph. A cutout must never
// become a new road or a snap target, particularly at grade separations.
export const cityCorners = [];
const tiles = new Map();
const tile = (x) => Math.floor(x / 128);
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
