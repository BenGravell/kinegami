import test from 'node:test';
import assert from 'node:assert/strict';
import { cubicAxis } from './cubicPlanner.js';
import { initialHighway, planHighway, stepHighway } from './roadPlanner.js';
import { startMission, stepMission, worldPose } from './mission.js';
import { missionFrame } from './missionFrame.js';

const bank = { frames: 51, sample_rate_hz: 10 };
const near = (a, b, tolerance = 1e-7) => assert.ok(Math.abs(a - b) < tolerance, `${a} vs ${b}`);

test('cubic matches both positions and velocities and has linear acceleration', () => {
  const x = cubicAxis(5, 12, 38, 2, 5);
  near(x(0).p, 5);
  near(x(0).v, 12);
  near(x(5).p, 38);
  near(x(5).v, 2);
  near(x(2.5).a, (x(0).a + x(5).a) / 2);
});

test('straight road lattice includes stopping, cruising and the speed limit', () => {
  const { ego } = initialHighway();
  ego.heading = 0;
  const { paths } = planHighway(bank, ego, [], { straight: true }, undefined, 'cubic');
  for (const speed of [0, 10, 20]) {
    assert.ok(
      paths.some(
        ({ points, rollout }) =>
          Math.abs(rollout.speeds.at(-1) - speed) < 1e-7 &&
          Math.abs(points.at(-1)[0] - 2.5 * (10 + speed)) < 1e-7 &&
          Math.abs(points.at(-1)[1] - ego.y) < 1e-7,
      ),
    );
  }
  for (const { points, rollout } of paths) {
    assert.equal(points.length, 51);
    for (let i = 1; i < 51; i++) {
      assert.ok(points[i][0] >= points[i - 1][0] - 1e-7);
      const a = 10 * (rollout.speeds[i] - rollout.speeds[i - 1]);
      assert.ok(a >= -6.00001 && a <= 3.00001);
    }
  }
});

test('mapped cubic midpoint is Cartesian and the first tick follows that curve', () => {
  const state = startMission(2);
  const next = stepMission(bank, state, [], 'cubic');
  const { best } = next.plan;
  assert.equal(best.emergency, false);
  const { road, ego } = state;
  const start = worldPose(road, ego.x, ego.y, ego.heading);
  const end = worldPose(road, ...best.points.at(-1));
  const mid = worldPose(road, ...best.points[25]);
  for (const [key, dir] of [
    ['x', Math.cos],
    ['y', Math.sin],
  ]) {
    const v0 = ego.speed * dir(start.heading),
      v1 = best.rollout.speeds.at(-1) * dir(end.heading);
    near(mid[key], (start[key] + end[key]) / 2 + (5 * (v0 - v1)) / 8, 0.0001);
  }
  near(next.ego.x, best.points[1][0]);
  near(next.ego.y, best.points[1][1]);
  assert.ok(missionFrame(next).plan.coordinates.every(Number.isFinite));
});

test('a stopped car cannot pivot to reach a lateral target', () => {
  const state = initialHighway();
  state.road = { straight: true };
  state.ego.speed = 0;
  state.ego.heading = 1;
  const next = stepHighway(bank, state, [], 'cubic');
  assert.ok(next.plan.paths.every((path) => path.rollout.speeds.every((v) => v < 1e-6)));
  near(next.ego.heading, 1);
  near(next.ego.speed, 0);
});

test('a stopped car can pull away along its heading between lane targets', () => {
  const { road } = startMission(6);
  const ego = { x: 2958, y: -0.28, speed: 0, heading: 0.01 };
  const { best } = planHighway(bank, ego, [], road, undefined, 'cubic');
  assert.ok(best.safetyFeasible);
  assert.ok(best.points[1][0] > ego.x);
  const start = worldPose(road, ego.x, ego.y, ego.heading);
  const next = worldPose(road, ...best.points[1]);
  near(Math.atan2(next.y - start.y, next.x - start.x), start.heading, 1e-4);
});

test('synthetic bends run without a learned bank or fallback', () => {
  const next = stepHighway(bank, initialHighway(), [], 'cubic');
  assert.ok(next.ego.x > 0);
  assert.equal(next.plan.best.emergency, false);
  assert.ok(next.plan.best.safetyFeasible);
});
