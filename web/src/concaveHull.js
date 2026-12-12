import Delaunator from 'delaunator';

export const HULL_RADIUS_METRES = 10;

// Peel Delaunay triangles from the outside while preserving one simple polygon.
// The radius uses the same units as the input coordinates.
export function concaveHull(points, radius) {
  if (points.length < 3) return points;
  const { triangles, halfedges, hull } = Delaunator.from(points);
  if (hull.length < 3) return Array.from(hull, (i) => points[i]);
  const active = new Uint8Array(triangles.length / 3).fill(1);
  const boundary = new Uint8Array(points.length);
  for (const i of hull) boundary[i] = 1;
  const next = (e) => (e % 3 === 2 ? e - 2 : e + 1);
  const prev = (e) => (e % 3 === 0 ? e + 2 : e - 1);
  const exposed = (e) => halfedges[e] < 0 || !active[Math.floor(halfedges[e] / 3)];
  const queue = [];
  function push(e) {
    const a = points[triangles[e]],
      b = points[triangles[next(e)]],
      c = points[triangles[prev(e)]];
    const ab = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const bc = Math.hypot(b[0] - c[0], b[1] - c[1]);
    const ca = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const area2 = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    const r = area2 ? (ab * bc * ca) / (2 * area2) : Infinity;
    if (r <= radius) return;
    let i = queue.length;
    queue.push([r, e]);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (queue[parent][0] >= r) break;
      queue[i] = queue[parent];
      i = parent;
    }
    queue[i] = [r, e];
  }
  function pop() {
    const top = queue[0],
      last = queue.pop();
    if (queue.length) {
      let i = 0;
      while (i * 2 + 1 < queue.length) {
        let child = i * 2 + 1;
        if (child + 1 < queue.length && queue[child + 1][0] > queue[child][0]) child++;
        if (queue[child][0] <= last[0]) break;
        queue[i] = queue[child];
        i = child;
      }
      queue[i] = last;
    }
    return top[1];
  }
  for (let e = 0; e < triangles.length; e++) if (halfedges[e] < 0) push(e);
  while (queue.length) {
    const e = pop(),
      t = Math.floor(e / 3),
      n = next(e),
      p = prev(e);
    if (!active[t] || !exposed(e) || exposed(n) || exposed(p) || boundary[triangles[p]]) continue;
    active[t] = 0;
    boundary[triangles[p]] = 1;
    push(halfedges[n]);
    push(halfedges[p]);
  }
  const edges = new Map();
  for (let e = 0; e < triangles.length; e++) {
    if (active[Math.floor(e / 3)] && exposed(e)) edges.set(triangles[e], triangles[next(e)]);
  }
  const first = edges.keys().next().value;
  const ring = [];
  let current = first;
  do {
    ring.push(points[current]);
    current = edges.get(current);
  } while (current !== first && current !== undefined && ring.length <= edges.size);
  if (current !== first) throw Error('Could not construct a closed trajectory boundary');
  ring.push(ring[0]);
  return ring;
}
