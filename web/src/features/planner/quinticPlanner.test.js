import test from 'node:test';
import assert from 'node:assert/strict';
import { axis } from './quinticAxis.js';
import { initialHighway, planHighway, stepHighway } from './roadPlanner.js';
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
