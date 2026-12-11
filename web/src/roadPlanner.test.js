import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  initialHighway,
  randomHighway,
  advanceTraffic,
  eliteWeightSets,
  planHighway,
  predictTraffic,
  roadCenter,
  roadFollowingCoefficients,
  roadHeading,
  speedLimit,
  stepHighway,
  stepTraffic,
  idmAcceleration,
  trafficCollisionCost,
  trafficSeparation,
  trafficPose,
} from './roadPlanner.js';
import { rolloutCoefficients } from './rollout.js';

const bank = JSON.parse(
  readFileSync(new URL('../../data/models/continuous-speed-bank.json', import.meta.url)),
);

test('randomized scenes are reproducible, distinct, and persist while stepping', () => {
  const scene = randomHighway(() => 0.25);
  const other = randomHighway(() => 0.75);
  assert.notEqual(scene.road.phase, other.road.phase);
  assert.notEqual(roadCenter(0, scene.road), roadCenter(0, other.road));
  assert.notDeepEqual(scene.traffic, other.traffic);
  assert.equal(scene.ego.y, roadCenter(0, scene.road) + 1.7);
  assert.ok(scene.traffic.every((car) => car.speed >= 10 && car.speed <= 18));
  const next = stepHighway(bank, scene);
  assert.deepEqual(next.road, scene.road);
  assert.ok(next.ego.x > scene.ego.x);
});

test('traffic speeds span 10 to 18 m/s', () => {
  assert.deepEqual(
    initialHighway().traffic.map((car) => car.speed),
    [10, 12, 14, 16, 18],
  );
});

test('IDM slows for a lead vehicle and accelerates toward its target speed', () => {
  const car = { x: 0, lane: 1, speed: 15, targetSpeed: 18 };
  assert.ok(idmAcceleration(car, null) > 0);
  assert.ok(idmAcceleration(car, { x: 20, speed: 8 }) < 0);
  assert.ok(idmAcceleration({ ...car, speed: 18 }, null) === 0);
});

test('traffic actors follow without overlapping and recover their desired speed', () => {
  let cars = [
    { x: 0, lane: 1, speed: 18, targetSpeed: 18 },
    { x: 35, lane: 1, speed: 10, targetSpeed: 10 },
  ];
  for (let i = 0; i < 400; i++) {
    cars = stepTraffic(cars, 0.1);
    assert.ok(cars[1].x - cars[0].x >= 5 - 1e-9, `step ${i}`);
  }
  assert.ok(cars[0].speed < 11);
  const slowed = cars[0].speed;
  cars = [cars[0]];
  for (let i = 0; i < 200; i++) cars = stepTraffic(cars, 0.1);
  assert.ok(cars[0].speed > slowed + 2);
  assert.ok(cars[0].speed <= cars[0].targetSpeed);
});

test('traffic keeps actors separated through repeated lane changes', () => {
  let cars = initialHighway().traffic;
  let changes = 0;
  for (let i = 0; i < 5000; i++) {
    const previous = cars;
    cars = stepTraffic(cars, 0.1);
    changes += cars.filter((car, index) => car.laneChange && !previous[index].laneChange).length;
    for (let a = 0; a < cars.length; a++) {
      for (let b = a + 1; b < cars.length; b++) {
        const first = trafficPose(cars[a]);
        const second = trafficPose(cars[b]);
        const gap = trafficSeparation(first.x, first.y, second.x, second.y);
        assert.ok(Math.abs(gap.longitudinal) >= 4.5 || Math.abs(gap.lateral) >= 1.9);
      }
    }
  }
  assert.ok(changes > 0);
});

test('traffic recycling waits until its destination is clear', () => {
  const state = initialHighway();
  state.ego = { x: 300, y: roadCenter(300) + 1.7, heading: roadHeading(300), speed: 10 };
  state.traffic = [
    { x: 150, lane: 1, speed: 10 },
    { x: 420, lane: 1, speed: 10 },
  ];
  const next = stepHighway(bank, state);
  assert.ok(next.traffic[0].x < 300);
  assert.ok(next.traffic[1].x - next.traffic[0].x > 200);
});

test('traffic recycling stays outside the five-second planning window', () => {
  const nearby = initialHighway();
  nearby.ego = { x: 300, y: roadCenter(300) + 1.7, heading: roadHeading(300), speed: 10 };
  nearby.traffic = [{ x: 220, lane: 1, speed: 10 }];
  const unchanged = stepHighway(bank, nearby);
  assert.ok(unchanged.traffic[0].x < unchanged.ego.x);

  const state = initialHighway();
  state.ego = { x: 300, y: roadCenter(300) + 1.7, heading: roadHeading(300), speed: 10 };
  state.traffic = [{ x: 100, lane: 1, speed: 10 }];
  const next = stepHighway(bank, state);
  assert.ok(next.traffic[0].x >= next.ego.x + 120);
});

test('lane changes are smooth and predictions target the destination lane', () => {
  let car = { x: 50, lane: 1, speed: 12, laneChange: { from: 1, to: -1, elapsed: 0, duration: 4 } };
  const pose = trafficPose({ ...car, laneChange: { ...car.laneChange, elapsed: 1 } });
  const prediction = predictTraffic(pose, 51, 10, { straight: true });
  const keeping = predictTraffic({ ...pose, laneChange: null }, 51, 10, { straight: true });
  assert.ok(Math.abs(prediction.at(-1)[1] + 1.7) < 0.01);
  assert.ok(Math.abs(keeping.at(-1)[1] - 1.7) < 0.01);
  let previousOffset = trafficPose(car).y - roadCenter(car.x);
  for (let i = 1; i <= 40; i++) {
    car = advanceTraffic(car, 0.1);
    const pose = trafficPose(car);
    const offset = pose.y - roadCenter(car.x);
    assert.ok(offset <= previousOffset + 1e-10);
    assert.ok(Math.abs(offset - previousOffset) < 0.2);
    previousOffset = offset;
  }
  assert.equal(car.lane, -1);
  assert.ok(Math.abs(previousOffset + 1.7) < 1e-9);
});

test('scheduled lane changes wait for a clear target lane', () => {
  const state = initialHighway();
  state.traffic = [
    { x: 60, lane: 1, speed: 12, nextChange: 0, changeInterval: 30 },
    { x: 65, lane: -1, speed: 12 },
  ];
  const blocked = stepHighway(bank, state);
  assert.ok(!blocked.traffic[0].laneChange);
  state.traffic[1].x = 100;
  const clear = stepHighway(bank, state);
  assert.ok(clear.traffic[0].laneChange);
});

test('traffic envelope fades smoothly and is zero for a clear pass', () => {
  assert.equal(trafficCollisionCost(8, 0), 0);
  assert.equal(trafficCollisionCost(0, 2.3), 0);
  assert.ok(trafficCollisionCost(7, 0) > 0);
  assert.ok(trafficCollisionCost(0, 1.9) > 0);
  assert.ok(trafficCollisionCost(0, 0) > trafficCollisionCost(4, 0));
});

test('road-aligned separation recognizes lanes through bends', () => {
  for (const x of [0, 60, 120, 200]) {
    const actorX = x + 7;
    const y = roadCenter(x) + 1.7;
    const sameLane = trafficSeparation(x, y, actorX, roadCenter(actorX) + 1.7);
    const otherLane = trafficSeparation(x, y, actorX, roadCenter(actorX) - 1.7);
    assert.ok(Math.abs(sameLane.lateral) < 1e-10);
    assert.ok(trafficCollisionCost(sameLane.longitudinal, sameLane.lateral) > 0);
    assert.equal(trafficCollisionCost(otherLane.longitudinal, otherLane.lateral), 0);
  }
});

test('road-following baseline tracks bends and corrects a lateral offset', () => {
  for (const x of [0, 60, 120, 200]) {
    const ego = { x, y: roadCenter(x) + 2.2, heading: roadHeading(x), speed: 10 };
    const coefficients = roadFollowingCoefficients(bank, ego, 1);
    assert.deepEqual(coefficients.slice(0, 4), [0, 0, 0, 0]);
    const rollout = rolloutCoefficients(bank, coefficients, ego.speed);
    const [localX, localY] = rollout.points.at(-1);
    const worldX = x + localX * Math.cos(ego.heading) - localY * Math.sin(ego.heading);
    const worldY = ego.y + localX * Math.sin(ego.heading) + localY * Math.cos(ego.heading);
    assert.ok(Math.abs(worldY - roadCenter(worldX) - 1.7) < 0.8, `baseline at x=${x}`);
  }
});

test('lane baselines steer toward their respective lane centers', () => {
  const ego = { x: 60, y: roadCenter(60), heading: roadHeading(60), speed: 10 };
  const offsets = [-1, 1].map((lane) => {
    const rollout = rolloutCoefficients(
      bank,
      roadFollowingCoefficients(bank, ego, lane),
      ego.speed,
    );
    const [dx, dy] = rollout.points.at(-1);
    const x = ego.x + dx * Math.cos(ego.heading) - dy * Math.sin(ego.heading);
    const y = ego.y + dx * Math.sin(ego.heading) + dy * Math.cos(ego.heading);
    return y - roadCenter(x);
  });
  assert.ok(offsets[0] < -1 && offsets[1] > 1);
});

test('candidate actions include mirrored deviations around both lane baselines', () => {
  const state = initialHighway();
  const { paths, baselines } = planHighway(bank, state.ego, []);
  assert.deepEqual(
    baselines.map(({ lane }) => lane),
    [-1, 1],
  );
  assert.notDeepEqual(baselines[0].coefficients, baselines[1].coefficients);
  for (const [index, { lane, coefficients: baseline }] of baselines.entries()) {
    const first = paths[index * 128];
    const mirror = paths[index * 128 + 1];
    assert.equal(first.lane, lane);
    assert.deepEqual(first.coefficients.slice(0, 4), mirror.coefficients.slice(0, 4));
    for (let i = 4; i < 8; i++) {
      assert.ok(
        Math.abs((first.coefficients[i] + mirror.coefficients[i]) / 2 - baseline[i]) < 1e-9,
      );
    }
  }
});

test('scores all dictionary actions and advances one step', () => {
  const state = initialHighway();
  assert.ok(state.traffic.every((car) => car.speed >= 0 && car.speed <= speedLimit));
  const plan = planHighway(bank, state.ego, state.traffic);
  assert.equal(plan.paths.length, 262);
  assert.equal(plan.paths.filter((path) => path.lane === -1).length, 131);
  assert.equal(plan.paths.filter((path) => path.lane === 1).length, 131);
  assert.ok(plan.paths.every((path) => Number.isFinite(path.score)));
  assert.ok(
    plan.paths.every(
      (path) =>
        bank.decoder.scale[1] *
          path.coefficients.slice(4).reduce((sum, value) => sum + Math.abs(value), 0) <=
        bank.speed_model.curvature_limit_per_m + 1e-12,
    ),
  );
  assert.ok(plan.best.score >= Math.max(...plan.paths.map((path) => path.score)));
  assert.equal(plan.elites.length, 64);
  assert.equal(plan.hybrids.length, 6);
  assert.equal(plan.finalists.length, 8);
  assert.equal(plan.best.score, Math.max(...plan.finalists.map((path) => path.score)));
  assert.ok(plan.elites.every((path, i) => i === 0 || path.score <= plan.elites[i - 1].score));
  for (let i = 0; i < 8; i++) {
    const mean = plan.elites.reduce((sum, path) => sum + path.coefficients[i], 0) / 64;
    assert.ok(Math.abs(plan.average.coefficients[i] - mean) < 1e-10);
  }
  const next = stepHighway(bank, state);
  assert.ok(next.ego.x > state.ego.x);
  assert.ok(next.traffic[0].x > state.traffic[0].x);
  assert.equal(state.ego.x, 0);
});

test('elite temperatures span intermediate weight concentrations, including score ties', () => {
  const elites = Array.from({ length: 64 }, (_, i) => ({ score: i < 2 ? 0 : -(i ** 2) }));
  const sets = eliteWeightSets(elites);
  let previousEffective = 2;
  for (const { temperature, weights } of sets) {
    assert.ok(Number.isFinite(temperature) && temperature > 0);
    assert.ok(Math.abs(weights.reduce((a, b) => a + b, 0) - 1) < 1e-12);
    const effective = Math.exp(
      -weights.reduce((sum, weight) => sum + (weight ? weight * Math.log(weight) : 0), 0),
    );
    assert.ok(effective > previousEffective && effective < 64);
    previousEffective = effective;
  }
  const tied = eliteWeightSets(elites.map(() => ({ score: 0 })));
  assert.ok(tied.every(({ weights }) => weights.every((weight) => weight === 1 / 64)));
});

test('predicts the current lane at the five-second constant-speed target', () => {
  const road = { straight: true };
  const car = trafficPose({ x: 0, lane: 1, speed: 10, acceleration: 2 }, road);
  const prediction = predictTraffic(car, 51, 10, road);
  assert.ok(Math.abs(prediction.at(-1)[0] - 50) < 0.01);
  assert.ok(Math.abs(prediction.at(-1)[1] - 1.7) < 0.01);
  const stopped = trafficPose({ x: 2, lane: -1, speed: 0 }, road);
  assert.deepEqual(predictTraffic(stopped, 51, 10, road).at(-1), [2, -1.7]);
  const curved = trafficPose({ x: 50, lane: -1, speed: 12 });
  const curvedPrediction = predictTraffic(curved, 51, 10);
  const [targetX, targetY] = curvedPrediction.at(-1);
  assert.ok(Math.abs(targetY - (roadCenter(targetX) - 1.7)) < 0.02);
  const previous = curvedPrediction.at(-2);
  const finalHeading = Math.atan2(targetY - previous[1], targetX - previous[0]);
  assert.ok(Math.abs(finalHeading - roadHeading(targetX)) < 0.02);
});

test('scores candidates against moving traffic at the matching future time', () => {
  const state = initialHighway();
  const car = { x: 25, lane: 1, speed: 0 };
  const stopped = planHighway(bank, state.ego, [car]);
  const moving = planHighway(bank, state.ego, [{ ...car, speed: 10 }]);
  assert.notDeepEqual(stopped.predictions[0].at(-1), moving.predictions[0].at(-1));
  assert.ok(stopped.paths.some((path, i) => path.score !== moving.paths[i].score));
});

test('continues the default simulation through collisions', () => {
  let state = initialHighway();
  for (let i = 0; i < 200; i++) {
    state = stepHighway(bank, state);
  }
  assert.ok(state.ego.x > 20);
});

test('passes a slow vehicle in a clear lane without colliding', () => {
  let state = initialHighway();
  state.traffic = [{ x: 40, lane: 1, speed: 5 }];
  let passed = false;
  for (let i = 0; i < 100; i++) {
    state = stepHighway(bank, state);
    assert.equal(state.collision, false, `collision at step ${i}`);
    if (state.ego.x > state.traffic[0].x + 5) {
      passed = true;
      break;
    }
  }
  assert.ok(passed);
});

test('brakes for vehicles blocking both lanes', () => {
  for (const speed of [0, 5]) {
    let state = initialHighway();
    state.traffic = [
      { x: 40, lane: 1, speed },
      { x: 40, lane: -1, speed },
    ];
    for (let i = 0; i < 200; i++) {
      state = stepHighway(bank, state);
      assert.equal(state.collision, false, `lead speed ${speed}, step ${i}`);
      assert.ok(state.ego.x < state.traffic[0].x - 4.5);
    }
    assert.ok(state.ego.speed <= speed + 1);
  }
});

test('reports collision areas and keeps advancing after a collision', () => {
  const state = initialHighway();
  state.traffic = [{ x: 0, lane: 1, speed: 0 }];
  const first = stepHighway(bank, state);
  assert.ok(first.collisions.some((collision) => collision.type === 'traffic'));
  const second = stepHighway(bank, first);
  assert.notDeepEqual(second.ego, first.ego);

  state.traffic = [];
  state.ego.y = roadCenter(state.ego.x) + 4;
  const offRoad = stepHighway(bank, state);
  assert.ok(offRoad.collisions.some((collision) => collision.type === 'road boundary'));
});

test('scores off-road candidates instead of filtering them out', () => {
  const state = initialHighway();
  state.traffic = [];
  state.ego.y = roadCenter(state.ego.x) + 4;
  state.ego.speed = 0;
  const plan = planHighway(bank, state.ego, state.traffic);
  assert.equal(plan.paths.length, 262);
  assert.ok(plan.paths.every((path) => Number.isFinite(path.score)));
});

test('predicted collisions reduce candidate scores without excluding them', () => {
  const state = initialHighway();
  const clear = planHighway(bank, state.ego, []);
  const blocked = planHighway(bank, state.ego, [{ x: 0, lane: 1, speed: 0 }]);
  assert.equal(blocked.paths.length, 262);
  assert.ok(blocked.paths.every((path, i) => path.score < clear.paths[i].score));
});

test('distant traffic ahead and behind does not change candidate scores', () => {
  const state = initialHighway();
  const clear = planHighway(bank, state.ego, []);
  for (const x of [-1000, 1000]) {
    const distant = planHighway(bank, state.ego, [{ x, lane: 1, speed: 0 }]);
    assert.deepEqual(
      distant.paths.map((path) => path.score),
      clear.paths.map((path) => path.score),
    );
  }
});

test('follows a winding road without traffic while scoring speed limit violations', () => {
  let state = initialHighway();
  state.traffic = [];
  assert.ok(speedLimit > 0 && speedLimit <= 20);
  for (let i = 0; i < 120; i++) {
    state = stepHighway(bank, state);
    assert.ok(state.ego.speed >= 0);
    assert.ok(state.plan.paths.every((path) => path.costTerms.speedLimitPenalty >= 0));
    assert.ok(Math.abs(state.ego.y - roadCenter(state.ego.x)) < 3.4);
    assert.equal(state.collision, false);
  }
  assert.ok(state.ego.x > 50);
});

test('speed limit is a soft cost for candidate and selected trajectories', () => {
  const state = initialHighway();
  state.ego.speed = speedLimit + 2;
  const plan = planHighway(bank, state.ego, []);
  assert.ok(plan.paths.some((path) => path.rollout.speeds[1] > speedLimit));
  for (const path of [...plan.paths, ...plan.finalists]) {
    const { progress, roadPenalty, trafficPenalty, speedLimitPenalty } = path.costTerms;
    assert.ok(speedLimitPenalty > 0);
    assert.equal(path.score, progress - roadPenalty - trafficPenalty - speedLimitPenalty);
  }
  const below = planHighway(bank, initialHighway().ego, []);
  assert.ok(below.paths.some((path) => path.costTerms.speedLimitPenalty === 0));
});

test('limits speed on winding roads with moving traffic', () => {
  for (const seed of [1, 2, 3]) {
    let value = seed;
    const random = () => {
      value = (value * 1664525 + 1013904223) >>> 0;
      return value / 4294967296;
    };
    let state = randomHighway(random);
    let maxSpeed = 0;
    for (let i = 0; i < 300; i++) {
      state = stepHighway(bank, state);
      maxSpeed = Math.max(maxSpeed, state.ego.speed);
      assert.equal(state.collision, false, `seed ${seed}, step ${i}`);
    }
    assert.ok(maxSpeed <= speedLimit + 1.2, `seed ${seed}, max speed ${maxSpeed}`);
    assert.ok(state.ego.x > 450, `seed ${seed}, progress ${state.ego.x}`);
  }
});

test('straight-road progress does not reward speeding', () => {
  let state = initialHighway();
  state.road = { straight: true };
  state.traffic = [];
  state.ego = { x: 0, y: 1.7, heading: 0, speed: speedLimit };
  const plan = planHighway(bank, state.ego, [], state.road);
  const straight = plan.paths.filter((path) => path.costTerms.roadPenalty < 1e-8);
  const legal = straight.filter((path) => path.costTerms.speedLimitPenalty === 0);
  const speeding = straight.filter((path) => path.costTerms.speedLimitPenalty > 0);
  assert.ok(legal.length && speeding.length);
  assert.ok(
    Math.max(...legal.map((path) => path.score)) > Math.max(...speeding.map((path) => path.score)),
  );
  for (let i = 0; i < 100; i++) {
    state = stepHighway(bank, state);
    assert.ok(state.ego.speed <= speedLimit + 1e-6, `speed ${state.ego.speed} at step ${i}`);
  }
  assert.ok(state.ego.speed > speedLimit - 1);
});

test('accelerates to a stable speed near the limit on an empty straight road', () => {
  let state = initialHighway();
  state.road = { straight: true };
  state.traffic = [];
  state.ego = { x: 0, y: 1.7, heading: 0, speed: 10 };
  const steadySpeeds = [];
  for (let i = 0; i < 180; i++) {
    state = stepHighway(bank, state);
    if (i >= 80) steadySpeeds.push(state.ego.speed);
  }
  assert.ok(Math.min(...steadySpeeds) > speedLimit - 0.5);
  assert.ok(Math.max(...steadySpeeds) <= speedLimit + 0.1);
  assert.ok(Math.max(...steadySpeeds) - Math.min(...steadySpeeds) < 0.1);
});
