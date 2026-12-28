import test from 'node:test';
import assert from 'node:assert/strict';
import { axis, duration } from './quinticAxis.js';
import { laneTrackingMargin, vehicleLimits } from './roadGeometry.js';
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
        before.quintic?.y ?? 0,
        best.points.at(-1)[1],
        0,
        best.skew,
      );
      near(state.ego.y, y(0.1).p);
      near(state.ego.quintic.y, y(0.1).a);
    }
    if (!blocked) assert.ok(state.ego.x > state.traffic[0].x + 5);
  }
});

test('a Frenet cruise follows an offset circular lane and carries centripetal acceleration', () => {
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
  const ego = { x: 25, y: 0, heading: 0, speed: 10 };
  const { paths } = planHighway(bank, ego, [], road, [], 'quintic');
  const cruise = paths.filter(
    (p) => p.quintic && p.terminal.lateral === 0 && p.terminal.speed === 10,
  );
  assert.ok(cruise.length);
  for (const path of cruise) {
    near(path.terminal.distance, 50);
    // The lane runs 3 m inside the 40 m reference circle.
    for (const [i, [x, y]] of path.worldPoints.entries()) {
      near(Math.hypot(x, 40 - y), 37, 0.002);
      near(path.rollout.speeds[i], 10, 0.002);
    }
    near(path.points.at(-1)[0], 25 + (50 * 40) / 37, 0.002);
    near(Math.hypot(path.quintic.x, path.quintic.y), 100 / 37, 0.003);
    near(path.rollout.headings.at(-1), 50 / 37, 0.001);
    // Constant offset still requires steering and incurs the comfort cost.
    const { actions, speeds, headings } = path.rollout;
    assert.equal(actions.length, bank.frames - 1);
    let penalty = 0;
    for (const [i, action] of actions.entries()) {
      const mean = (speeds[i] + speeds[i + 1]) / 2;
      near(speeds[i] + action.acceleration / bank.sample_rate_hz, speeds[i + 1]);
      near(headings[i] + (mean * action.curvature) / bank.sample_rate_hz, headings[i + 1]);
      near(action.lateralAcceleration, mean ** 2 * action.curvature);
      near(action.lateralAcceleration, 100 / 37, 0.003);
      penalty += 0.08 * (action.lateralAcceleration - 2.5) ** 2;
    }
    near(path.costTerms.roadPenalty, penalty);
  }
});

test('a bend at station zero retains its curvature across skew timings', () => {
  const radius = 150;
  const road = {
    straight: true,
    samples: Array.from({ length: 101 }, (_, s) => ({
      x: radius * Math.sin(s / radius),
      y: radius * (1 - Math.cos(s / radius)),
      tangent: s / radius,
      offset: 0,
      lanes: 1,
    })),
  };
  const ego = { x: 0, y: 0, speed: 12, heading: 0, quintic: { x: 0, y: 144 / radius } };
  const { paths } = planHighway(bank, ego, [], road, [], 'quintic');
  const cruise = paths.filter(
    (p) => p.quintic && p.terminal.lateral === 0 && Math.abs(p.terminal.speed - 12) < 1e-6,
  );
  assert.ok(cruise.length);
  for (const path of cruise) {
    for (const [, d] of path.points) near(d, 0, 0.002);
  }
});

test('mapped lane noise is smoothed for motion and retained for road checks', () => {
  const road = {
    straight: true,
    limitAt: () => 10,
    samples: Array.from({ length: 130 }, (_, x) => ({
      x,
      y: 0.18 * Math.sin((Math.PI * x) / 3),
      tangent: 0,
      offset: 0,
      lanes: 2,
      laneSpan: laneWidth,
    })),
  };
  const ego = { x: 30, y: 0, heading: 0, speed: 10 };
  const { paths } = planHighway(bank, ego, [], road, [], 'quintic');
  const path = paths.find((p) => p.quintic && p.terminal.lateral === 0 && p.terminal.speed === 10);
  assert.ok(path?.safetyFeasible);
  assert.ok(path.costTerms.roadPenalty < 1);
  for (const [i, [x, y]] of path.worldPoints.entries()) {
    near(y, 0, 0.005);
    const [station, d] = path.points[i];
    near(station, x, 1e-5);
    near(worldPose(road, station, d).y, y, 1e-5);
  }
  assert.ok(path.points.some(([, d]) => Math.abs(d) > 0.15));
});

test('synthetic bends advance, and an off-center stopped car can use the cubic restart', () => {
  const next = stepHighway(bank, initialHighway(), [], 'quintic');
  assert.ok(next.ego.quintic && next.ego.x > 0);
  const { road } = startMission(6);
  const ego = { x: 2958, y: -0.28, speed: 0, heading: 0.01 };
  const { best } = planHighway(bank, ego, [], road, [], 'quintic');
  assert.ok(best.safetyFeasible && best.points[1][0] > ego.x);
});

test('a stopped car can restart on a bend without turning in place', () => {
  const { road } = startMission();
  const station = 1896.6;
  const lateral = 0.04;
  const ego = { ...worldPose(road, station, lateral, -0.02), station, lateral, speed: 0 };
  const next = stepHighway(bank, { road, ego, traffic: [] }, [], 'quintic');
  assert.ok(next.plan.best.safetyFeasible);
  assert.ok(next.ego.station > station);
  const { best } = next.plan;
  assert.ok(best.quintic);
  const [slow, fast] = next.plan.paths.map((path) => path.terminal);
  assert.equal(next.plan.paths.length, 2);
  near(slow.speed, fast.speed / 2);
  assert.ok(fast.speed <= Math.sqrt(vehicleLimits.lateral / vehicleLimits.curvature));
  for (const path of next.plan.paths) {
    assert.ok(Math.abs(path.terminal.lateral) <= laneTrackingMargin);
    const [x, y] = path.worldPoints[1];
    near(Math.atan2(y - ego.y, x - ego.x), ego.heading, 0.001);
    near(path.rollout.headings[1], 0, 0.001);
    near(path.rollout.speeds.at(-1), path.terminal.speed);
    assert.ok(path.points[1][0] > station);
  }
});

test('pull-away samples respect the road limit and the tightest steering radius', () => {
  const ego = { x: 0, y: 0, heading: 0, speed: 0 };
  const cornerSpeed = Math.sqrt(vehicleLimits.lateral / vehicleLimits.curvature);
  for (const limit of [3, 10]) {
    const road = {
      straight: true,
      limitAt: () => limit,
      samples: Array.from({ length: 100 }, (_, x) => ({
        x,
        y: 0,
        offset: 0,
        tangent: 0,
        lanes: 1,
      })),
    };
    const { paths } = planHighway(bank, ego, [], road, [], 'quintic');
    const fastest = Math.min(limit, cornerSpeed);
    for (const speed of [fastest / 2, fastest]) {
      const path = paths.find(
        (p) =>
          p.terminal.speed === speed &&
          p.terminal.lateral === 0 &&
          p.terminal.distance === (speed * duration) / 2,
      );
      assert.ok(path?.safetyFeasible);
      near(path.rollout.speeds.at(-1), speed);
    }
  }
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
  const values = [...new Set(paths.map((path) => +path.terminal.lateral.toFixed(7)))].sort(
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
      const d = path.terminal.lateral;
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
