import test from 'node:test';
import assert from 'node:assert/strict';
import { axis, duration } from './quinticAxis.js';
import { referenceLine } from './frenetReference.js';
import { laneTrackingMargin, vehicleLimits } from './roadGeometry.js';
import { initialHighway, laneWidth, planHighway, stepHighway } from './roadPlanner.js';
import { carWidth } from '../../visualization/carGeometry.js';
import { startMission, stepMission, worldPose } from './mission.js';
import dictionary from './terminalStates.json' with { type: 'json' };

import { frames, sampleRate, learnedTrajectories } from './quinticPlanner.js';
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
    let brakeBeatQuintic = false;
    for (let i = 1; i <= 70; i++) {
      const before = state.ego;
      state = stepHighway(state);
      const { best } = state.plan;
      assert.ok(best.safetyFeasible && best.quintic);
      assert.equal(state.collision, false);
      if (i === 1) {
        assert.equal(best.lane, blocked ? 1 : -1);
        if (!blocked) assert.ok(best.skew > 0);
      }
      if (i === 30) assert.equal(state.ego.y < 0, !blocked);
      const feasible = state.plan.paths.filter((path) => path.safetyFeasible);
      assert.equal(best.score, Math.max(...feasible.map((path) => path.score)));
      if (best.constantAcceleration !== null) {
        if (best.brake) {
          brakeBeatQuintic ||= feasible.some(
            (path) => path.constantAcceleration === null && path.score < best.score,
          );
        }
        near(state.ego.speed, Math.max(0, before.speed + best.constantAcceleration / sampleRate));
        continue;
      }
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
    if (!blocked) {
      assert.ok(brakeBeatQuintic);
      assert.ok(state.ego.x > state.traffic[0].x + 5);
    }
  }
});

test('every signed acceleration tracks both lane centers with the same steering law', () => {
  const ego = { x: 0, y: 0.4, speed: 8, heading: 0.02 };
  const { paths } = planHighway(ego, [], { straight: true });
  const followers = paths.filter((p) => p.constantAcceleration !== null);
  const levels = [-6, -4.5, -3, -2, -1, -0.5, 0, 0.5, 1, 2, 3];
  assert.equal(followers.length, 2 * levels.length);
  for (const a of levels) {
    const pair = followers.filter((p) => p.constantAcceleration === a);
    assert.equal(pair.length, 2);
    for (const [j, path] of pair.entries()) {
      const target = (j - 0.5) * laneWidth;
      const length = 1.5 * ego.speed;
      for (const [i, heading] of path.rollout.headings.entries()) {
        const t = i / sampleRate;
        if (ego.speed + a * t <= 0) {
          near(heading, path.rollout.headings[i - 1]);
          continue;
        }
        const u = (ego.speed * t + 0.5 * a * t ** 2) / length;
        near(
          heading + ego.heading,
          ((1 - u) * ego.heading + (u * (target - ego.y)) / length) * Math.exp(-u),
        );
      }
    }
  }
});

test('constant braking covers crawling and highway speeds and holds after stopping', () => {
  for (const speed of [0, 0.13, 2.85, 20]) {
    const ego = { x: 0, y: 1.7, speed, heading: 0 };
    const { paths } = planHighway(ego, [], { straight: true });
    const braking = paths.filter((p) => p.brake && p.terminal.lateral === ego.y);
    assert.equal(braking.length, speed ? 6 : 0);
    if (!speed) {
      const holds = paths.filter((p) => p.constantAcceleration === 0);
      assert.equal(holds.length, 1);
      assert.ok(holds[0].worldPoints.every(([x, y]) => x === 0 && y === ego.y));
    }
    for (const path of braking) {
      assert.ok(path.safetyFeasible);
      assert.equal(path.worldPoints.length, frames);
      for (const [i, [x, y]] of path.worldPoints.entries()) {
        const time = i / sampleRate;
        const elapsed = Math.min(time, speed / path.brake);
        near(x, elapsed * (speed - 0.5 * path.brake * elapsed));
        near(y, ego.y);
        near(path.rollout.speeds[i], Math.max(0, speed - path.brake * time));
        near(path.rollout.headings[i], 0);
      }
      near(path.terminal.speed, path.rollout.speeds.at(-1));
      if (speed <= path.brake / sampleRate)
        assert.deepEqual(Math.hypot(path.quintic.x, path.quintic.y), 0);
    }
  }
});

test('normal driving rejects a terminal pose too close to a narrowing to return', () => {
  const road = {
    straight: true,
    samples: Array.from({ length: 100 }, (_, x) => ({ x, y: 0, tangent: 0, offset: 0, lanes: 1 })),
    onWorldPavement: (x, y) => x <= 26 || Math.abs(y) <= 0.1,
  };
  const ego = { x: 0, y: 0.8, speed: 5, heading: 0 };
  const { paths, best } = planHighway(ego, [], road);
  const cruise = paths.find(
    (path) =>
      path.constantAcceleration === null &&
      path.terminal.speed === 5 &&
      path.terminal.lateral > 0.79,
  );
  assert.ok(cruise.worldPoints.every(([x, y]) => road.onWorldPavement(x, y)));
  assert.ok(cruise.roadInfeasible && !cruise.safetyFeasible);
  assert.ok(best.safetyFeasible);
  assert.ok(Math.abs(best.terminal.lateral) <= 0.1);
});

test('a stopped queue ranks feasible brakes by score', () => {
  const road = {
    straight: true,
    samples: Array.from({ length: 100 }, (_, x) => ({ x, y: 0, tangent: 0, offset: 0, lanes: 1 })),
  };
  const ego = { x: 0, y: 0, speed: 3, heading: 0 };
  const traffic = [{ x: 8, speed: 0, lane: 0, targetSpeed: 0 }];
  const { paths, best } = planHighway(ego, traffic, road);
  assert.ok(paths.some((p) => p.brake === 1 && p.trafficInfeasible));
  const gentle = paths.find((p) => p.brake === 2);
  assert.ok(gentle.safetyFeasible && best.score > gentle.score);
  assert.equal(best.score, Math.max(...paths.filter((p) => p.safetyFeasible).map((p) => p.score)));
  assert.ok(best.safetyFeasible);
  near(best.quintic.x, -best.brake);
  const distance = ego.speed ** 2 / (2 * best.brake);
  near(best.terminal.distance, distance);
  for (const [x, y] of best.worldPoints.slice(Math.ceil((ego.speed * sampleRate) / best.brake))) {
    near(x, distance);
    near(y, 0);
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
  const { paths } = planHighway(ego, [], road);
  const stop = paths.find((p) => p.brake === 3);
  assert.ok(stop?.safetyFeasible);
  for (const [x, y] of stop.worldPoints) near(Math.hypot(x, 40 - y), 37, 0.002);
  for (const heading of stop.rollout.headings.slice(34)) near(heading, stop.rollout.headings[34]);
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
    assert.equal(actions.length, frames - 1);
    let penalty = 0;
    for (const [i, action] of actions.entries()) {
      const mean = (speeds[i] + speeds[i + 1]) / 2;
      near(speeds[i] + action.acceleration / sampleRate, speeds[i + 1]);
      near(headings[i] + (mean * action.curvature) / sampleRate, headings[i + 1]);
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
  const { paths } = planHighway(ego, [], road);
  const cruise = paths.filter(
    (p) => p.quintic && p.terminal.lateral === 0 && Math.abs(p.terminal.speed - 12) < 1e-6,
  );
  assert.ok(cruise.length);
  for (const path of cruise) {
    for (const [, d] of path.points) near(d, 0, 0.002);
  }
});

test('high-speed smoothing reduces curvature variation over the same road', () => {
  function peakChange(limit) {
    const samples = Array.from({ length: 180 }, (_, x) => ({
      x,
      y: 0.1 * Math.sin((Math.PI * x) / 10),
      offset: 0,
      tangent: 0,
      limit,
    }));
    const line = referenceLine({ samples });
    const curvature = (s) => line(s).turn / line(s).length;
    let peak = 0;
    for (let s = 50; s < 130; s++) {
      peak = Math.max(peak, Math.abs(curvature(s + 1) - curvature(s)));
    }
    return peak;
  }
  assert.ok(peakChange(20) < 0.1 * peakChange(11));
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
  const { paths } = planHighway(ego, [], road);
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

test('quintics advance on synthetic bends and restart off-center on Hallvägen', () => {
  const next = stepHighway(initialHighway());
  assert.ok(next.ego.quintic && next.ego.x > 0);
  const { road } = startMission(6);
  const ego = { x: 2958, y: -0.28, speed: 0, heading: 0.01 };
  const { best } = planHighway(ego, [], road);
  assert.ok(best.quintic && best.safetyFeasible && best.points[1][0] > ego.x);
});

test('a stopped car can restart on a bend without turning in place', () => {
  const { road } = startMission();
  const station = 1896.6;
  const lateral = 0.04;
  const ego = { ...worldPose(road, station, lateral, -0.02), station, lateral, speed: 0 };
  const next = stepHighway({ road, ego, traffic: [] });
  assert.ok(next.plan.best.safetyFeasible);
  assert.ok(next.ego.station > station);
  const { best } = next.plan;
  assert.ok(best.quintic);
  const launches = next.plan.paths.filter(
    (path) => path.constantAcceleration > 0 && path.safetyFeasible,
  );
  assert.ok(launches.length >= 2);
  for (const path of launches) {
    const [x, y] = path.worldPoints[1];
    near(Math.atan2(y - ego.y, x - ego.x), ego.heading, 0.001);
    near(path.rollout.headings[1], 0, 0.001);
    near(path.rollout.speeds.at(-1), path.terminal.speed);
    assert.ok(path.points[1][0] > station);
  }
});

function stoppedMission(leg, station, lateral, yaw) {
  const initial = startMission(leg);
  const ego = {
    ...worldPose(initial.road, station, lateral, yaw),
    station,
    lateral,
    speed: 0,
    quintic: { x: 0, y: 0 },
  };
  return { ...initial, ego, distance: station, traffic: [] };
}

function replan(state, ticks) {
  for (let tick = 0; tick < ticks; tick++) {
    state = stepMission(state);
    assert.ok(!state.collision && state.plan.best.quintic, `station ${state.ego.station}`);
  }
  return state;
}

test('a stopped car can merge out of the narrowing lane at Sofielundsmotet', () => {
  const station = 3724.136;
  const state = stoppedMission(9, station, -2.342, -0.004);
  const { ego, road } = state;
  const { paths, best } = planHighway(ego, [], road);
  const hold = paths.find((path) => path.constantAcceleration === 0);
  assert.ok(hold.safetyFeasible && best.safetyFeasible && best.score > hold.score);
  assert.ok(best.points[1][0] > station);
  assert.ok(best.points.at(-1)[0] > station + 8);
  assert.ok(best.constantAcceleration > 0);
  assert.ok(Math.abs(best.points.at(-1)[1]) < Math.abs(ego.lateral));
  const next = replan(state, 50);
  assert.ok(next.ego.station > station + 10);
  assert.ok(Math.abs(next.ego.lateral) < laneTrackingMargin);
});

for (const [leg, station, lateral, yaw, queueHead] of [
  [5, 2740, -0.24, 0, 1],
  [6, 2958, -0.28, 0.01, 2],
]) {
  test(`Stockholm at ${station} m waits for the queue then resumes after release`, () => {
    const state = stoppedMission(leg, station, lateral, yaw);
    state.traffic = [{ x: station + 7, lane: 0, speed: 0, cruise: 11, queueHead, releaseAt: 1 }];
    const waiting = replan(state, 10);
    near(waiting.ego.station, station);
    near(waiting.ego.speed, 0);
    const moving = replan(waiting, 65);
    assert.ok(moving.ego.station > station + 8 && moving.ego.speed > 2);
  });
}

test('infeasible Stockholm paths stay in the quintic candidate set', () => {
  const { road } = startMission();
  const ego = { x: 100, y: 0, heading: 0, speed: 5 };
  const blocked = [{ x: 103, lane: 0, speed: 0 }];
  const { paths, best } = planHighway(ego, blocked, road);
  assert.ok(!best.safetyFeasible && paths.includes(best));
  assert.ok(paths.every((path) => path.quintic));
});

test('a backwards pose with no forward candidates brakes to rest', () => {
  const { road } = startMission();
  const ego = { x: 100, y: 0, heading: Math.PI, speed: 5 };
  const { best } = planHighway(ego, [], road);
  assert.ok(best.emergency);
  near(best.rollout.speeds.at(-1), 0);
});

test('road-following acceleration uses the same kinematics from rest to highway speed', () => {
  for (const speed of [0, 0.13, 2.85, 20]) {
    const ego = { x: 0, y: laneWidth / 2, heading: 0, speed };
    const { paths } = planHighway(ego, [], { straight: true });
    const straight = paths.filter(
      (p) => p.constantAcceleration > 0 && p.terminal.lateral === ego.y,
    );
    assert.deepEqual(
      straight.map((p) => p.constantAcceleration),
      [0.5, 1, 2, vehicleLimits.acceleration],
    );
    for (const path of straight) {
      const a = path.constantAcceleration;
      near(path.quintic.x, a);
      near(path.terminal.speed, speed + a * duration);
      for (const [i, [x, y]] of path.worldPoints.entries()) {
        const t = i / sampleRate;
        near(x, speed * t + 0.5 * a * t ** 2);
        near(y, ego.y);
        near(path.rollout.speeds[i], speed + a * t);
      }
    }
  }
});

test('every gap includes both centers, the divider and intermediate offsets with varied timing', () => {
  const ego = { x: 0, y: 1.7, speed: 14, heading: 0 };
  const { paths } = planHighway(ego, [], { straight: true });
  const grid = paths.filter((path) => path.constantAcceleration === null);
  const targets = new Map();
  for (const path of grid) {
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
  checkGrid(grid, -laneWidth / 2, laneWidth / 2);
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
    const { paths } = planHighway(ego, [], road);
    const targets = new Set();
    for (const path of paths) {
      assert.ok(path.quintic);
      assert.ok(path.lane <= 0 && path.lane >= -2 * (count - 1));
      const d = path.terminal.lateral;
      assert.ok(Math.abs(d - path.lane * 1.7) <= 1.7 + 1e-6);
      if (path.safetyFeasible) targets.add(Math.round(d * 100));
    }
    checkGrid(
      paths.filter((path) => path.constantAcceleration === null),
      -(count - 1) * laneWidth,
      0,
    );
    for (let i = -10 * (count - 1); i <= 0; i++) assert.ok(targets.has(i * 34));
    for (const d of [27, 53]) {
      assert.ok(targets.has(d));
      assert.ok(targets.has(-340 * (count - 1) - d));
    }
  }
});

test('the story reproduces the learned speed, distance and skew combinations on a straight road', () => {
  const speed = 12;
  const paths = learnedTrajectories(speed, [laneWidth]);
  assert.equal(paths.length, dictionary.longitudinal.length * dictionary.skew.length);
  for (const [change, residual] of dictionary.longitudinal) {
    const distance = duration * (speed + change / 2) + residual;
    for (const skew of dictionary.skew) {
      const match = paths.find(
        (path) => path.skew === skew && Math.abs(path.terminal.speed - speed - change) < 1e-6,
      );
      near(match.points.at(-1)[0], distance);
      near(match.points.at(-1)[1], laneWidth);
      near(match.points[25][1], axis(0, 0, 0, laneWidth, 0, skew)(duration / 2).p);
    }
  }
});
