import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  initialHighway,
  planHighway,
  predictTraffic,
  roadCenter,
  roadHalfWidth,
  speedLimit,
  stepHighway,
  targetSpeed,
} from './highwayPlanner.js';

const bank = JSON.parse(
  readFileSync(new URL('../../data/models/continuous-speed-bank.json', import.meta.url)),
);

test('scores only feasible dictionary actions and advances one step', () => {
  const state = initialHighway();
  assert.ok(state.traffic.every((car) => car.speed >= 0 && car.speed <= speedLimit));
  const plan = planHighway(bank, state.ego, state.traffic);
  assert.ok(plan.paths.length > 0 && plan.paths.length < 512);
  for (const path of plan.paths) {
    path.points.forEach(([x, y], i) => {
      assert.ok(Math.abs(y - roadCenter(x)) <= roadHalfWidth - 1);
      assert.ok(
        plan.predictions.every(
          (prediction) =>
            Math.abs(prediction[i][0] - x) >= 5 || Math.abs(prediction[i][1] - y) >= 2.2,
        ),
      );
    });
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
  assert.notEqual(stopped.paths.length, moving.paths.length);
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

test('stops safely when no trajectory is feasible', () => {
  const state = initialHighway();
  state.traffic = [];
  state.ego.y = roadCenter(state.ego.x) + 4;
  state.ego.speed = 0;
  const next = stepHighway(bank, state);
  assert.equal(next.noFeasiblePath, true);
  assert.equal(next.plan.paths.length, 0);
  assert.deepEqual(next.ego, state.ego);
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
