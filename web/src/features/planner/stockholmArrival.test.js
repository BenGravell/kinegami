import test from 'node:test';
import assert from 'node:assert/strict';
import { stockholmRoute, startMission, stepMission } from './mission.js';

test('the last Stockholm leg stops at the end of Johanneshovsbron', () => {
  const { legs } = stockholmRoute;
  let final = startMission(legs.length - 1, 'stockholm');
  for (let i = 0; i < 1000 && !final.complete; i++) {
    final = stepMission(final);
    assert.equal(final.collision, false);
  }
  assert.ok(final.complete);
  assert.equal(final.distance, stockholmRoute.length);
  assert.equal(final.ego.station, stockholmRoute.length);
  assert.equal(final.ego.speed, 0);
});
