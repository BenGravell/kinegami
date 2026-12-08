import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  initialHighway,
  planHighway,
  predictTraffic,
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
  assert.ok(state.traffic.every((car) => car.speed >= 0 && car.speed <= speedLimit));
  const plan = planHighway(bank, state.ego, state.traffic);
  assert.equal(plan.paths.length, 512);
  for (let i = 0; i < plan.paths.length; i += 2) {
    const original = plan.paths[i].rollout;
    const mirror = plan.paths[i + 1].rollout;
    assert.deepEqual(mirror.speeds, original.speeds);
    for (let j = 0; j < original.points.length; j++) {
      assert.equal(mirror.points[j][0], original.points[j][0]);
      assert.ok(Math.abs(mirror.points[j][1] + original.points[j][1]) < 1e-10);
    }
  }
  assert.equal(plan.best.score, Math.max(...plan.paths.map((path) => path.score)));
  const next = stepHighway(bank, state);
  assert.ok(next.ego.x > state.ego.x);
  assert.ok(next.traffic[0].x > state.traffic[0].x);
  assert.equal(state.ego.x, 0);
});

test('predicts constant acceleration and curvature with bounded speed', () => {
  const straight = predictTraffic(
    { x: 0, y: 0, heading: 0, speed: 2, acceleration: 2, curvature: 0 },
    3,
    1,
  );
  assert.deepEqual(straight, [
    [0, 0],
    [3, 0],
    [8, 0],
  ]);
  const turning = predictTraffic(
    { x: 0, y: 0, heading: 0, speed: 10, acceleration: 0, curvature: 0.1 },
    3,
    1,
  );
  assert.ok(turning[2][1] > turning[1][1]);
  assert.ok(turning[2][0] < 20);
  const capped = predictTraffic(
    { x: 0, y: 0, heading: 0, speed: 20, acceleration: 5, curvature: 0 },
    2,
    1,
  );
  assert.equal(capped[1][0], 20);
});

test('scores candidates against moving traffic at the matching future time', () => {
  const state = initialHighway();
  const car = { x: 25, lane: 1, speed: 0 };
  const stopped = planHighway(bank, state.ego, [car]);
  const moving = planHighway(bank, state.ego, [{ ...car, speed: 10 }]);
  assert.notDeepEqual(stopped.predictions[0].at(-1), moving.predictions[0].at(-1));
  assert.ok(stopped.paths.some((path, i) => path.score !== moving.paths[i].score));
});

test('slows for the lead car in the default traffic scenario', () => {
  let state = initialHighway();
  let closestGap = Infinity;
  for (let i = 0; i < 200; i++) {
    state = stepHighway(bank, state);
    assert.equal(state.collision, false, `collision at step ${i}`);
    closestGap = Math.min(closestGap, state.traffic[0].x - state.ego.x);
  }
  assert.ok(state.ego.x > 100);
  assert.ok(closestGap > 5);
  assert.ok(state.ego.speed < 12);
});

test('ends the simulation when the ego vehicle crosses the road boundary', () => {
  const state = initialHighway();
  state.traffic = [];
  state.ego.y = roadCenter(state.ego.x) + 4;
  state.ego.speed = 0;
  const next = stepHighway(bank, state);
  assert.equal(next.collision, true);
  assert.equal(next.collisionReason, 'road boundary');
});

test('follows a winding road without traffic while keeping rollout speeds within the limit', () => {
  let state = initialHighway();
  state.traffic = [];
  assert.ok(targetSpeed >= 0 && targetSpeed <= speedLimit && speedLimit <= 20);
  for (let i = 0; i < 120; i++) {
    state = stepHighway(bank, state);
    assert.ok(state.ego.speed >= 0 && state.ego.speed <= speedLimit);
    assert.ok(
      state.plan.paths.every((path) => path.rollout.speeds.every((speed) => speed <= speedLimit)),
    );
    assert.ok(Math.abs(state.ego.y - roadCenter(state.ego.x)) < 3.4);
    assert.equal(state.collision, false);
  }
  assert.ok(state.ego.x > 50);
});
