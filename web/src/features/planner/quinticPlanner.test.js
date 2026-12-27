import test from 'node:test';
import assert from 'node:assert/strict';
import { axis } from './quinticAxis.js';
import { initialHighway, laneWidth, planHighway, stepHighway } from './roadPlanner.js';
import { carWidth } from '../../visualization/carSprite.js';
import { startMission, worldPose } from './mission.js';
import dictionary from './terminalStates.json' with { type: 'json' };

const bank = { frames: 51, sample_rate_hz: 10 };
function near(a, b, tolerance = 1e-7) {
  assert.ok(Math.abs(a - b) < tolerance, `${a} vs ${b}`);
}

test('skew preserves both physical boundary states and analytic derivatives', () => {
  for (const k of [...dictionary.skew, 0]) {
    const curve = axis(1, 2, -0.4, 8, 1.3, k);
    for (const [t, p, v, a] of [
      [0, 1, 2, -0.4],
      [5, 8, 1.3, 0],
    ]) {
      const sample = curve(t);
      near(sample.p, p);
      near(sample.v, v);
      near(sample.a, a);
    }
    for (const t of [0.1, 1, 2.5, 4.9]) {
      const h = 0.00001;
      near((curve(t + h).p - curve(t - h).p) / (2 * h), curve(t).v);
      near((curve(t + h).v - curve(t - h).v) / (2 * h), curve(t).a);
    }
    near(axis(0, 0, 0, 1, 0, k)(5 / (1 + Math.exp(k))).p, 0.5);
  }
});

test('passing uses early skew with a clear lane and waits for a car alongside', () => {
  for (const blocked of [false, true]) {
    let state = {
      ego: { x: 0, y: 1.7, speed: 18, heading: 0 },
      road: { straight: true },
      traffic: [{ x: 20, lane: 1, speed: 11, targetSpeed: 11 }],
    };
    if (blocked) state.traffic.push({ x: 0, lane: -1, speed: 18, targetSpeed: 18 });
    for (let i = 1; i <= 40; i++) {
      const before = state.ego;
      state = stepHighway(bank, state, [], 'quintic');
      const { best } = state.plan;
      assert.ok(best.safetyFeasible && best.quintic);
      assert.equal(state.collision, false);
      if (i === 1) {
        assert.equal(best.lane, blocked ? 1 : -1);
        if (!blocked) assert.ok(best.skew > 0);
      }
      if (i === 20) assert.equal(state.ego.y < 0, !blocked);
      const y = axis(
        before.y,
        before.speed * Math.sin(before.heading),
        before.quintic?.across ?? 0,
        best.points.at(-1)[1],
        0,
        best.skew,
      );
      near(state.ego.y, y(0.1).p);
      near(state.ego.quintic.across, y(0.1).a);
    }
    if (!blocked) assert.ok(state.ego.x > state.traffic[0].x + 5);
  }
});

test('a lane offset on a circular map preserves physical cruising speed', () => {
  const road = {
    straight: true,
    limitAt: () => 10,
    samples: Array.from({ length: 100 }, (_, s) => ({
      x: 40 * Math.sin(s / 40),
      y: 40 * (1 - Math.cos(s / 40)),
      tangent: s / 40,
      offset: 3,
      lanes: 1,
    })),
  };
  const ego = { x: 5, y: 0, heading: 0, speed: 10 };
  const { paths } = planHighway(bank, ego, [], road, [], 'quintic');
  const path = paths.find(
    (p) => p.quintic && p.rollout.speeds.every((v) => Math.abs(v - 10) < 1e-6),
  );
  assert.ok(path);
  const poses = path.points.map(([s, d]) => worldPose(road, s, d));
  for (let i = 1; i < poses.length; i++)
    near(Math.hypot(poses[i].x - poses[i - 1].x, poses[i].y - poses[i - 1].y), 1, 0.003);
});

test('synthetic bends advance, and an off-center stopped car can use the cubic restart', () => {
  const next = stepHighway(bank, initialHighway(), [], 'quintic');
  assert.ok(next.ego.quintic && next.ego.x > 0);
  const { road } = startMission(6);
  const ego = { x: 2958, y: -0.28, speed: 0, heading: 0.01 };
  const { best } = planHighway(bank, ego, [], road, [], 'quintic');
  assert.ok(best.safetyFeasible && best.points[1][0] > ego.x);
});

test('every gap includes both centers, the divider and intermediate offsets with varied timing', () => {
  const ego = { x: 0, y: 1.7, speed: 14, heading: 0 };
  const { paths } = planHighway(bank, ego, [], { straight: true }, [], 'quintic');
  const targets = new Map();
  for (const path of paths) {
    const d = Math.round(path.points.at(-1)[1] * 100);
    if (!targets.has(d)) targets.set(d, []);
    targets.get(d).push(path);
  }
  assert.equal(targets.size, 17);
  for (const [d, group] of targets) {
    assert.ok(
      group.some((path) => path.safetyFeasible),
      `no feasible target at ${d} cm`,
    );
    const cruise = group.filter((path) => Math.abs(path.rollout.speeds.at(-1) - ego.speed) < 1e-6);
    assert.deepEqual(
      cruise.map((path) => path.skew),
      d === 170 ? [0] : dictionary.skew,
    );
    const speeds = new Set(group.map((path) => path.rollout.speeds.at(-1).toFixed(3)));
    for (const [dv] of dictionary.longitudinal) assert.ok(speeds.has((ego.speed + dv).toFixed(3)));
  }
  checkGrid(paths, -laneWidth / 2, laneWidth / 2);
});

function checkGrid(paths, left, right) {
  const clearance = (laneWidth - carWidth) / 2;
  const values = [...new Set(paths.map((path) => +path.points.at(-1)[1].toFixed(7)))].sort(
    (a, b) => a - b,
  );
  const expected = [];
  for (let i = 3; i > 0; i--) expected.push(left - (clearance * i) / 3);
  for (let i = 0; i <= Math.round((right - left) / laneWidth) * 10; i++)
    expected.push(left + (laneWidth * i) / 10);
  for (let i = 1; i <= 3; i++) expected.push(right + (clearance * i) / 3);
  assert.equal(values.length, expected.length);
  values.forEach((value, i) => near(value, expected[i]));
}

test('mapped single and multi-lane roads get a continuous grid with valid lane labels', () => {
  const { road } = startMission();
  for (const [x, count] of [
    [100, 3],
    [2600, 1],
  ]) {
    const ego = { x, y: 0, heading: 0, speed: road.limitAt(x) * 0.85 };
    const { paths } = planHighway(bank, ego, [], road, [], 'quintic');
    const targets = new Set();
    for (const path of paths) {
      assert.ok(path.quintic);
      assert.ok(path.lane <= 0 && path.lane >= -2 * (count - 1));
      const d = path.points.at(-1)[1];
      assert.ok(Math.abs(d - path.lane * 1.7) <= 1.7 + 1e-6);
      if (path.safetyFeasible) targets.add(Math.round(d * 100));
    }
    checkGrid(paths, -(count - 1) * laneWidth, 0);
    for (let i = -10 * (count - 1); i <= 0; i++) assert.ok(targets.has(i * 34));
    for (const d of [27, 53]) {
      assert.ok(targets.has(d));
      assert.ok(targets.has(-340 * (count - 1) - d));
    }
  }
});
