import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { city, cityBounds, routeTrip, snapRoad } from './city.js';
import { startMission, stepMission, stockholmRoute, worldPose } from './mission.js';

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
    const state = startMission(0, 'custom', trip);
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
  assert.ok(routeTrip(b, a).segments.length > 1);
  assert.equal(routeTrip(a, a), null);
  const bank = JSON.parse(
    readFileSync(new URL('../../../../data/models/continuous-speed-bank.json', import.meta.url)),
  );
  let state = startMission(0, 'custom', trip);
  for (let i = 0; i < 30 && !state.complete; i++) state = stepMission(bank, state);
  assert.ok(state.complete);
  assert.ok(!state.collision);
});
