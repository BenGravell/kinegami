import test from 'node:test';
import assert from 'node:assert/strict';
import {
  city,
  cityBounds,
  canFinishOnApproach,
  disallowedStretches,
  snapDestination,
  roundedTrip,
  snapRoad,
  routeTrip,
  visibleCorners,
} from './city.js';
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

test('the quay admits a destination only when heading away from its dead end', () => {
  const end = snapRoad(cityBounds, 1);
  const start = snapRoad({ x: 2010, y: -2651 }, 1);
  const departure = worldPose(stockholmRoute, 48, 0, 0, true);
  assert.equal(roundedTrip(snapRoad(departure, 12), end, departure.heading), null);
  assert.deepEqual(routeTrip(start, end, Math.PI).nodes, [start.point, end.point]);
  assert.equal(canFinishOnApproach({ ...cityBounds, heading: 0 }), false);
  assert.equal(canFinishOnApproach({ ...cityBounds, heading: Math.PI }), true);
});

test('a shape point before a dead end and a blocked exit both rule out forward arrival', () => {
  for (const pose of [
    { x: 4114.3, y: -4442.5, heading: -2.767 }, // Borgvägen
    { x: 68.5, y: 2428.25, heading: -1.757 }, // Gamla Huddingevägen
  ]) {
    assert.equal(canFinishOnApproach(pose), false);
    assert.equal(canFinishOnApproach({ ...pose, heading: pose.heading + Math.PI }), true);
  }
});

test('destination clicks match the hatched pavement, including caps at junctions', () => {
  const end = snapRoad(cityBounds, 1);
  const start = city.nodes[end.a];
  const quay = [...disallowedStretches()].find(({ points }) => points.includes(city.nodes[end.b]));
  assert.deepEqual(quay.points, [start, city.nodes[end.b]]);
  const [x, y] = start;
  assert.equal(snapDestination(cityBounds, 0).blocked, true);
  assert.equal(snapDestination({ x: x - quay.width / 2 + 0.1, y }, 0).blocked, true);
  assert.equal(snapDestination({ x: x - quay.width / 2 - 0.1, y }, 0).street.name, end.street.name);
  assert.equal(snapDestination({ x: 4114.3, y: -4442.5 }, 0).blocked, true);
  // The opposite approach to Gamla Huddingevägen is reachable and has an exit.
  const allowed = snapDestination({ x: 68.5, y: 2428.25 }, 0);
  assert.equal(allowed.street.name, 'Gamla Huddingevägen');
  const departure = worldPose(stockholmRoute, 48, 0, 0, true);
  assert.ok(roundedTrip(snapRoad(departure, 12), allowed, departure.heading));
});

test('the approach to Riddarholmen avoids a compound hairpin', () => {
  const departure = worldPose(stockholmRoute, 48, 0, 0, true);
  const end = snapRoad({ x: 1900, y: -2650 }, 10);
  const road = roundedTrip(snapRoad(departure, 12), end, departure.heading);
  assert.equal(road.legs.at(-1).name, 'Södra Riddarholmshamnen');
  assert.ok(withinCurvatureLimit(road.samples));
});
