import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  initialHighway,
  planHighway,
  roadCenter,
  speedLimit,
  stepHighway,
  targetSpeed,
} from './highwayPlanner.js';

const bank = JSON.parse(
  readFileSync(new URL('../../data/models/continuous-speed-bank.json', import.meta.url)),
);

test('scores every dictionary action against current traffic and advances one step', () => {
  const state = initialHighway();
  const plan = planHighway(bank, state.ego, state.traffic);
  assert.equal(plan.paths.length, 256);
  assert.equal(plan.best.score, Math.max(...plan.paths.map((path) => path.score)));
  const next = stepHighway(bank, state);
  assert.ok(next.ego.x > state.ego.x);
  assert.ok(next.traffic[0].x > state.traffic[0].x);
  assert.equal(state.ego.x, 0);
});

test('keeps rollout and actor speeds within the neighborhood limit on a winding road', () => {
  let state = initialHighway();
  assert.ok(targetSpeed >= 0 && targetSpeed <= speedLimit && speedLimit <= 20);
  for (let i = 0; i < 120; i++) {
    state = stepHighway(bank, state);
    assert.ok(state.ego.speed >= 0 && state.ego.speed <= speedLimit);
    assert.ok(state.traffic.every((car) => car.speed >= 0 && car.speed <= speedLimit));
    assert.ok(
      state.plan.paths.every((path) => path.rollout.speeds.every((speed) => speed <= speedLimit)),
    );
    assert.ok(Math.abs(state.ego.y - roadCenter(state.ego.x)) < 3.4);
    assert.equal(state.collision, false);
  }
  assert.ok(state.ego.x > 50);
});
