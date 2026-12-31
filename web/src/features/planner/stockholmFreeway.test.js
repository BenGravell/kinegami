import test from 'node:test';
import assert from 'node:assert/strict';
import { stockholmRoute, startMission, stepMission } from './mission.js';

test('the mapped freeway planner overtakes slow traffic and lines up for the ramp', () => {
  let state = startMission(0, 'stockholm');
  assert.equal(state.road, stockholmRoute);
  const lead = state.traffic[0];
  let movedLeft = false;
  for (let i = 0; i < 750 && state.distance < state.road.exit; i++) {
    state = stepMission(state);
    assert.equal(state.collision, false, 'contact at step ' + i);
    if (state.ego.station < lead.x + lead.speed * state.time && state.ego.lateral < -2.5)
      movedLeft = true;
  }
  assert.ok(movedLeft);
  assert.ok(state.passes >= 2);
  assert.ok(state.distance >= state.road.exit);
  assert.ok(Math.abs(state.ego.lateral) < 0.45);
  assert.ok(state.plan.paths.every(({ lane }) => lane === 0));
});
