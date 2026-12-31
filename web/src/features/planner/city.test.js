import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import nvdb from './atlas/city/nvdb.json' with { type: 'json' };
import { cityCrossings, makeGraph, streetWidth } from './cityMap.js';
import { city, cityBounds, routeTrip, snapRoad } from './city.js';
import { pedestrianPose, updatePedestrians } from './destinationActors.js';
import { drawCrossings } from './stockholmAtlas.js';
import { missionFrame } from './missionFrame.js';
import {
  packSamples,
  redirectMission,
  customRoute,
  startMission,
  stepMission,
  stockholmRoute,
  worldPose,
} from './mission.js';

test('NVDB indices match the Stockholm export and all roads have usable widths', () => {
  const raw = readFileSync(new URL('./atlas/city/roads.json', import.meta.url), 'utf8');
  assert.equal(createHash('sha256').update(raw.replaceAll('\r\n', '\n')).digest('hex'), nvdb.atlas);
  const ways = JSON.parse(raw).ways;
  for (const [i, street] of city.streets.entries()) {
    assert.ok(streetWidth(street) > 0);
    if (street.widthSource === 'NVDB') assert.equal(street.width, nvdb.widths[i]);
    if (nvdb.lanes[i]) {
      assert.ok(ways[i][2] && !ways[i][4]);
      assert.equal(street.lanes, nvdb.lanes[i]);
    }
  }
  assert.ok(city.streets.some((s) => s.widthSource === 'NVDB' && s.name === 'Hammarbytunneln'));
});

test('narrow, widened and inferred crosswalks span the local pavement exactly', () => {
  for (const [x, y, halfWidth] of [
    [-1949.7, -29.5, 2.4],
    [1447, -4901.6, 6],
    [2648.023887483724, -4289.915167985918, 2.4387755102040845],
  ]) {
    const mark = cityCrossings.find(([u, v]) => Math.hypot(u - x, v - y) < 0.01);
    assert.ok(Math.abs(mark[3] - halfWidth) < 1e-6);
    const stripes = [];
    let selected = false;
    drawCrossings(
      {
        save() {},
        restore() {},
        translate(u, v) {
          selected = u === mark[0] && v === mark[1];
        },
        rotate() {},
        fillRect(left, top, width, height) {
          if (selected) stripes.push([top, top + height]);
        },
      },
      { x, y, radius: 0 },
    );
    assert.ok(Math.abs(stripes[0][0] + halfWidth) < 1e-6);
    assert.ok(Math.abs(stripes.at(-1)[1] - halfWidth) < 1e-6);
  }
});

test('pedestrians traverse the rendered stripes on mapped crossing ways and unmarked crossings', () => {
  // Strandvägen has a crossing tagged on the footway. Djurgårdsvägen has
  // an unmarked crossing node and permits travel in either direction.
  for (const [x, y, heading, direction] of [
    [3053.2, -3521.5, 3.09, 1],
    [5912.6, -2581.7, -0.07, 1],
    [5912.6, -2581.7, -0.07, -1],
  ]) {
    const at = (d) =>
      snapRoad({ x: x + d * Math.cos(heading), y: y + d * Math.sin(heading), heading });
    const trip = routeTrip(at(-50 * direction), at(50 * direction));
    const state = startMission(0, 'custom', trip, 1);
    const { pedestrians } = updatePedestrians(state);
    assert.equal(pedestrians.length, 1);
    const stripes = [];
    drawCrossings(
      {
        save() {},
        restore() {},
        translate(u, v) {
          assert.deepEqual([u, v], [x, y]);
        },
        rotate(angle) {
          assert.equal(angle, heading);
        },
        fillRect(left, top, width, height) {
          stripes.push([left + width / 2, top, top + height]);
        },
      },
      { x, y, radius: 0 },
    );
    const walker = { ...pedestrians[0], startTime: 0 };
    const ends = [0, walker.duration].map((time) => {
      const pose = pedestrianPose(walker, time);
      const dx = pose.x - x;
      const dy = pose.y - y;
      assert.ok(Math.abs(dx * Math.cos(heading) + dy * Math.sin(heading) - stripes[0][0]) < 1e-6);
      return dy * Math.cos(heading) - dx * Math.sin(heading);
    });
    assert.ok(Math.abs(Math.min(...ends) - stripes[0][1]) < 1e-6);
    assert.ok(Math.abs(Math.max(...ends) - stripes.at(-1)[2]) < 1e-6);
  }
});

test('widths fall back to OSM then nominal pavement when the lane layout cannot fit', () => {
  const map = {
    nodes: [
      [0, 0],
      [20, 0],
    ],
    ways: [['motorway', '', 1, [0, 1], 3]],
    widths: { 0: 10.8 },
  };
  const overlay = { widths: { 0: 5 }, lanes: {} };
  assert.equal(streetWidth(makeGraph(map, overlay).streets[0]), 10.8);
  map.widths[0] = 4;
  assert.equal(streetWidth(makeGraph(map, overlay).streets[0]), 3 * 3.4);
});

test('Stockholm circular coverage has imagery and routable streets in every direction', () => {
  const { x, y, radius } = cityBounds;
  assert.equal(radius, 5750);
  assert.ok(city.nodes.every(([a, b]) => Math.hypot(a - x, b - y) <= radius + 0.01));
  assert.equal(snapRoad({ x: x + radius + 1, y }, 1000), null);
  for (let i = 0; i < 17; i++)
    for (let j = 0; j < 17; j++) {
      const dx = Math.max(0, Math.abs(i * 768 - 3840 + 384 - x) - 384);
      const dy = Math.max(0, Math.abs(j * 768 - 8960 + 384 - y) - 384);
      if (Math.hypot(dx, dy) < radius)
        assert.ok(existsSync(new URL('./atlas/city/' + i + '-' + j + '.webp', import.meta.url)));
    }
  const start = snapRoad(worldPose(stockholmRoute, 0, 0, 0, true));
  for (const [x, y] of [
    [-2500, -3000],
    [3300, -6900],
    [5800, -1200],
    [3200, 1800],
  ]) {
    const end = snapRoad({ x, y }, 300);
    const trip = routeTrip(start, end);
    assert.deepEqual(trip.nodes.at(-1), end.point);
    const state = startMission(0, 'custom', trip, 1);
    assert.ok(state.road.length > 1000);
    assert.ok(state.road.samples.every((p) => Number.isFinite(p.tangent)));
    assert.ok(routeTrip(end, start));
  }
});

test('partial one-way segments take a detour in reverse and can finish a short drive', () => {
  const at = (s) => snapRoad(worldPose(stockholmRoute, s, 0, 0, true));
  const a = at(10),
    b = at(25);
  assert.equal(a.street.oneWay, 1);
  assert.equal(a.a, b.a);
  const trip = routeTrip(a, b);
  assert.deepEqual(trip.nodes, [a.point, b.point]);
  assert.equal(trip.segments[0].lanes, 3);
  assert.ok(routeTrip(b, a).segments.length > 1);
  assert.equal(routeTrip(a, a), null);
  let state = startMission(0, 'custom', trip, 1);
  assert.equal(state.road.samples[0].lanes, 3);
  for (let i = 0; i < 30 && !state.complete; i++) state = stepMission(state);
  assert.ok(state.complete);
  assert.ok(!state.collision);
});

test('live reroutes preserve the car, camera lookahead, traffic and clock across repeated changes', () => {
  for (const leg of [0, 3, 6, 11]) {
    let state = startMission(leg);
    state.traffic.forEach((car, i) => {
      car.id = i;
    });
    for (let i = 0; i < 8; i++) state = stepMission(state);
    for (const [x, y] of [
      [2000, -2750],
      [3300, -6900],
    ]) {
      const { road, ego } = state;
      const start = Math.floor(ego.station);
      const join = start + Math.ceil(14 + ego.speed * 2);
      const departure = worldPose(road, join, 0, 0, true);
      const trip = routeTrip(snapRoad(departure, 12), snapRoad({ x, y }, 300), departure.heading);
      const { samples, legs } = customRoute(trip);
      const before = missionFrame(state);
      const redirected = redirectMission(state, {
        start,
        join,
        values: packSamples(samples),
        legs,
        size: trip.size,
        viewBox: trip.viewBox,
      });
      assert.equal(redirected.road.samples[join].lanes, samples[0].lanes);
      assert.equal(redirected.road.samples[join].twoWay, samples[0].twoWay);
      const after = missionFrame(redirected);
      assert.deepEqual(after.car, before.car);
      assert.deepEqual(after.ego, before.ego);
      const pose = ({ id, x, y, heading }) => ({ id, x, y, heading });
      assert.deepEqual(after.actors.map(pose), before.actors.map(pose));
      assert.equal(after.distance, before.distance);
      assert.equal(after.time, before.time);
      const span = 5 + ego.speed * 0.45;
      for (const s of [ego.station - span, ego.station + span * 1.65])
        assert.deepEqual(worldPose(road, s, 0, 0, true), worldPose(redirected.road, s, 0, 0, true));
      state = stepMission(redirected);
      const next = missionFrame(state);
      assert.ok(next.time > before.time);
      assert.ok(Math.abs(next.ego.speed - before.ego.speed) < 2);
      assert.ok(Math.hypot(next.car.x - before.car.x, next.car.y - before.car.y) < 3);
      assert.ok(next.actors.every((a) => Number.isFinite(a.x + a.y + a.heading)));
      assert.ok(next.distance >= before.distance);
      if (ego.speed > 2) assert.ok(next.distance > before.distance);
    }
  }
});

test('a moving vehicle on Hallvägen goes around the block instead of reversing at a shape point', () => {
  const departure = worldPose(stockholmRoute, 2248, 0, 0, true);
  const from = snapRoad(departure, 12);
  const to = snapRoad({ x: 2000, y: -2750 }, 10);
  const { nodes } = routeTrip(from, to, departure.heading);
  const [[x, y], [u, v], [a, b]] = nodes;
  assert.ok((u - x) * Math.cos(departure.heading) + (v - y) * Math.sin(departure.heading) > 0);
  assert.ok((u - x) * (a - u) + (v - y) * (b - v) > 0);
});
