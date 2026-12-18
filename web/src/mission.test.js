import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { missions, routes, worldPose, startMission, stepMission } from './mission.js';
const bank = JSON.parse(
  readFileSync(new URL('../../data/models/continuous-speed-bank.json', import.meta.url)),
);
test('every connected Davis mission leaves and rejoins I-80 via directed ramps', () => {
  for (const [index, route] of routes.entries()) {
    const { edges, legs, samples } = route;
    assert.equal(edges[0].street.kind, 'motorway');
    assert.equal(edges.at(-1).street.kind, 'motorway');
    assert.ok(legs.some((leg) => leg.name === missions[index].name));
    assert.ok(edges.some((edge) => edge.street.kind === 'residential'));
    assert.equal(
      legs.filter((leg) => leg.name.includes('I-80') || leg.name.startsWith('Exit')).length,
      4,
    );
    for (const [i, { from, to, street }] of edges.entries()) {
      if (i) assert.equal(edges[i - 1].to, from);
      assert.notEqual(from, to);
      assert.ok(street.points.length >= 2);
    }
    for (let s = 1; s < samples.length; s++) {
      const a = worldPose(route, s - 1),
        b = worldPose(route, s);
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 2);
      assert.ok(samples[s].limit > 0 && samples[s].limit <= 20);
    }
  }
});
test('cross traffic is predicted and the final leg reaches the mission finish', () => {
  const state = startMission(0, 3);
  state.ego.x = state.road.crossings[0] - 45;
  state.traffic = [];
  const next = stepMission(bank, state);
  assert.ok(next.road.crossCar);
  assert.equal(next.plan.predictions.length, 1);
  assert.ok(next.plan.predictions[0].at(-1)[1] > 0);
  let final = startMission(0, routes[0].legs.length - 1);
  for (let i = 0; i < 650 && !final.complete; i++) final = stepMission(bank, final);
  assert.ok(final.complete);
});

test('the mapped freeway planner overtakes slow traffic and lines up for the ramp', () => {
  let state = startMission();
  const lead = state.traffic[0];
  let movedLeft = false;
  for (let i = 0; i < 470 && state.distance < state.road.exit; i++) {
    state = stepMission(bank, state);
    if (i === 0)
      assert.deepEqual(
        state.plan.baselines.map((b) => b.lane),
        [0, -2, -4],
      );
    assert.equal(state.collision, false, 'contact at step ' + i);
    if (state.ego.x < lead.x + lead.speed * state.time && state.ego.y < -2.5) movedLeft = true;
  }
  assert.ok(movedLeft);
  assert.ok(state.passes >= 2);
  assert.ok(state.distance >= state.road.exit);
  assert.ok(Math.abs(state.ego.y) < 0.45);
  assert.equal(state.plan.baselines.length, 1);
});
