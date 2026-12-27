import test from 'node:test';
import assert from 'node:assert/strict';
import { city, cityBounds, roundedTrip, snapRoad, routeTrip, visibleCorners } from './city.js';
import { stockholmRoute, worldPose, customRoute } from './mission.js';
import corners from './atlas/city/corners.json' with { type: 'json' };
import { junctionWidth, minimumInnerRadius, withinCurvatureLimit } from './roadGeometry.js';

test('Stockholm bends have at least seven metres of inner radius', () => {
  assert.equal(minimumInnerRadius, 7);
  assert.ok(withinCurvatureLimit(stockholmRoute.samples));
  for (const centered of [true, false]) {
    let p = worldPose(stockholmRoute, 0, 0, 0, centered);
    for (let i = 1; i < stockholmRoute.samples.length; i++) {
      const q = worldPose(stockholmRoute, i, 0, 0, centered);
      const turn = q.heading - p.heading;
      const k =
        Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) / Math.hypot(q.x - p.x, q.y - p.y);
      const halfWidth = centered ? stockholmRoute.samples[i].halfWidth : junctionWidth / 2;
      assert.ok(1 / k - halfWidth >= minimumInnerRadius, `station ${i} curvature ${k}`);
      p = q;
    }
  }
  for (const patch of stockholmRoute.cutouts) {
    for (let i = patch.start; i <= patch.end; i++)
      assert.ok(stockholmRoute.onPavement(i, 0, 0), String(i));
  }
  const corner = worldPose(stockholmRoute, stockholmRoute.legs[4].s);
  assert.ok(visibleCorners(corner, 15).size > 0);
});

test('generated Stockholm turn audit covers every directed non-reversing pair', () => {
  let turns = 0;
  for (const edges of city.graph)
    for (const a of edges)
      for (const b of city.graph[a.to]) {
        if (a.from !== b.to) turns++;
      }
  assert.equal(corners.summary.roads, city.streets.length);
  assert.equal(corners.summary.turns, turns);
  assert.equal(corners.summary.blocked, corners.blocked.length);
  assert.ok(corners.summary.minRadius >= minimumInnerRadius);
});

test('a restricted hairpin cannot be selected through partial origin and destination edges', () => {
  const [a, b, c] = corners.blocked[0];
  const midpoint = (from, to) => {
    const edge = city.graph[from].find((e) => e.to === to);
    const point = city.nodes[from].map((x, i) => (x + city.nodes[to][i]) / 2);
    return { a: from, b: to, street: edge.street, t: 0.5, point };
  };
  const trip = routeTrip(midpoint(a, b), midpoint(b, c));
  if (trip)
    assert.notDeepEqual(trip.nodes, [midpoint(a, b).point, city.nodes[b], midpoint(b, c).point]);
});

test('short consecutive shape edges share the rounding on a custom route', () => {
  const nodes = [
    [0, 0],
    [25, 0],
    [26, 0],
    [26, 1],
    [26, 32],
  ];
  const segments = nodes.slice(1).map(() => ({ kind: 'residential', name: 'test' }));
  const road = customRoute({ nodes, segments });
  assert.ok(road.cutouts.length);
  assert.ok(withinCurvatureLimit(road.samples));
});

test('the approach to Riddarholmen avoids a compound hairpin', () => {
  const departure = worldPose(stockholmRoute, 48, 0, 0, true);
  const road = roundedTrip(snapRoad(departure, 12), snapRoad(cityBounds, 1), departure.heading);
  assert.equal(road.legs.at(-1).name, 'Södra Riddarholmshamnen');
  assert.ok(withinCurvatureLimit(road.samples));
});
