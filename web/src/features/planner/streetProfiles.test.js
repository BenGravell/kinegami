import test from 'node:test';
import assert from 'node:assert/strict';
import { city, makeGraph, streetWidth } from './cityMap.js';
import { radiusAt } from './streetProfiles.js';
import { pavementIndex, customRoute } from './mission.js';
import { laneWidth } from './roadPlanner.js';

const near = (a, b, eps = 1e-7) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('all roads at a shared map node agree on width and bound the edge slope', () => {
  const sizes = new Map();
  for (const street of city.streets) {
    const base = streetWidth(street) / 2;
    for (const [j, point] of street.points.entries()) {
      const r = street.surface?.[street.indices[j]][2] ?? base;
      if (sizes.has(point)) near(r, sizes.get(point));
      sizes.set(point, r);
    }
    const p = street.surface ?? [];
    for (let i = 1; i < p.length; i++) {
      const [x, y, a] = p[i - 1],
        [u, v, b] = p[i],
        d = Math.hypot(u - x, v - y);
      assert.ok(d > 0 && Math.abs(a - b) <= 0.225 * d + 1e-7);
      assert.ok(b >= base - 1e-7);
    }
  }
  assert.equal(sizes.size, city.nodes.length);
});

test('two through lanes and their divider stay aligned through a third lane opening and closing', () => {
  const nodes = [
    [0, 0],
    [50, 0],
    [100, 0],
    [150, 0],
  ];
  const { streets } = makeGraph({
    nodes,
    ways: [2, 3, 2].map((n, i) => ['motorway', 'A', 1, [i, i + 1], n]),
  });
  const [a, b, c] = streets;
  const road = customRoute({ nodes, segments: streets });
  for (const [k, line] of b.stripes.entries()) {
    near(a.stripes[k].at(-1)[1], line[0][1]);
    near(c.stripes[k][0][1], line.at(-1)[1]);
  }
  near(a.stripes[1][0][1], -laneWidth);
  near(c.stripes[1].at(-1)[1], -laneWidth);
  for (const street of streets)
    for (const [x, y] of street.stripes[0]) {
      const k1 = road.samples[Math.round(x)].offset;
      near(k1 - y, laneWidth / 2, 0.15);
      near(y - (k1 - laneWidth), laneWidth / 2, 0.15);
    }
  const paved = pavementIndex(streets);
  assert.ok(!paved(20, 4));
  assert.ok(paved(48, 4));
  assert.ok(radiusAt(a, 1, 0.96, laneWidth) > 4);
});

test('short links carry lane transitions through a fork without following a side ramp', () => {
  const {
    streets: [a, b, c, ramp],
  } = makeGraph({
    nodes: [
      [0, 0],
      [50, 0],
      [52, 0],
      [100, 0],
      [80, 10],
    ],
    ways: [
      ['motorway', 'A', 1, [0, 1], 2],
      ['motorway', 'A', 1, [1, 2], 3],
      ['motorway', 'A', 1, [2, 3], 2],
      ['motorway_link', 'B', 1, [1, 4], 1],
    ],
  });
  near(a.stripes[0].at(-1)[1], b.stripes[0][0][1]);
  near(b.stripes[0].at(-1)[1], c.stripes[0][0][1]);
  assert.equal(ramp.stripes.length, 0);
  assert.ok(Math.abs(b.stripes[0][0][1]) < 0.2);
});

test('Stockholm through dividers meet at unambiguous one-way joins', () => {
  const ends = new Map(),
    starts = new Map();
  for (const street of city.streets) {
    if (!street.oneWay) continue;
    for (const [map, point] of [
      [ends, street.points.at(-1)],
      [starts, street.points[0]],
    ])
      map.set(point, map.has(point) ? null : street);
  }
  let checked = 0;
  for (const [point, a] of ends) {
    const b = starts.get(point);
    if (!a || !b) continue;
    const [x, y] = point,
      [u, v] = a.points.at(-2),
      [r, s] = b.points[1];
    if (Math.cos(Math.atan2(y - v, x - u) - Math.atan2(s - y, r - x)) < 0.7) continue;
    const count = (street) => street.lanes ?? (street.kind === 'motorway' ? 3 : 1);
    const n = Math.min(count(a), count(b));
    for (let i = 0; i < n - 1; i++) {
      const left = a.stripes[i].at(-1),
        right = b.stripes[i][0];
      near(left[0], right[0]);
      near(left[1], right[1]);
      checked++;
    }
  }
  assert.ok(checked > 100);
});
