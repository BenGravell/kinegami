import test from 'node:test';
import assert from 'node:assert/strict';
import { carCenterOffset } from '../../visualization/carGeometry.js';
import {
  initialHighway,
  randomHighway,
  advanceTraffic,
  planHighway,
  predictTraffic,
  roadCenter,
  roadHeading,
  speedLimit,
  stepHighway,
  stepTraffic,
  idmAcceleration,
  trafficCollisionCost,
  trafficSeparation,
  trafficPose,
} from './roadPlanner.js';

test('randomized scenes are reproducible, distinct, and persist while stepping', () => {
  const scene = randomHighway(() => 0.25);
  const other = randomHighway(() => 0.75);
  assert.notEqual(scene.road.phase, other.road.phase);
  assert.notEqual(roadCenter(0, scene.road), roadCenter(0, other.road));
  assert.notDeepEqual(scene.traffic, other.traffic);
  assert.equal(scene.ego.y, roadCenter(0, scene.road) + 1.7);
  assert.ok(scene.traffic.every((car) => car.speed >= 10 && car.speed <= 18));
  const next = stepHighway(scene);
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
  const next = stepHighway(state);
  assert.ok(next.traffic[0].x < 300);
  assert.ok(next.traffic[1].x - next.traffic[0].x > 200);
});

test('traffic recycling stays outside the five-second planning window', () => {
  const nearby = initialHighway();
  nearby.ego = { x: 300, y: roadCenter(300) + 1.7, heading: roadHeading(300), speed: 10 };
  nearby.traffic = [{ x: 220, lane: 1, speed: 10 }];
  const unchanged = stepHighway(nearby);
  assert.ok(unchanged.traffic[0].x < unchanged.ego.x);

  const state = initialHighway();
  state.ego = { x: 300, y: roadCenter(300) + 1.7, heading: roadHeading(300), speed: 10 };
  state.traffic = [{ x: 100, lane: 1, speed: 10 }];
  const next = stepHighway(state);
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
  const blocked = stepHighway(state);
  assert.ok(!blocked.traffic[0].laneChange);
  state.traffic[1].x = 100;
  const clear = stepHighway(state);
  assert.ok(clear.traffic[0].laneChange);
});

test('traffic envelope fades smoothly and is zero for a clear pass', () => {
  assert.equal(trafficCollisionCost(8, 0), 0);
  assert.equal(trafficCollisionCost(0, 2.3), 0);
  assert.ok(trafficCollisionCost(7, 0) > 0);
  assert.ok(trafficCollisionCost(0, 1.9) > 0);
  assert.ok(trafficCollisionCost(0, 0) > trafficCollisionCost(4, 0));
});

test('a close pass is feasible up to body contact and still incurs a traffic penalty', () => {
  const road = { straight: true };
  const traffic = [{ x: 0, lane: 0, speed: 0 }];
  for (const [y, speed] of [
    [1.8, 0],
    [1.85, 0.5],
  ]) {
    const ego = { x: 0, y, heading: 0, speed };
    const next = stepHighway({ ego, traffic, road });
    assert.ok(next.plan.best.safetyFeasible);
    assert.ok(next.plan.best.costTerms.trafficPenalty > 0);
    assert.equal(next.collision, false);
  }
  const ego = { x: 0, y: 1.79, heading: 0, speed: 0 };
  const next = stepHighway({ ego, traffic, road });
  assert.ok(next.plan.paths.every((path) => path.trafficInfeasible));
  assert.equal(next.collision, true);
});

test('the same closest approach costs more as relative speed increases', () => {
  const ego = { x: 0, y: 1.85, heading: 0, speed: 0 };
  const road = { straight: true };
  function penalty(speed) {
    const plan = planHighway(ego, [{ x: 0, lane: 0, speed }], road);
    const hold = plan.paths.find((path) => path.constantAcceleration === 0);
    assert.ok(hold.safetyFeasible);
    return hold.costTerms.trafficPenalty;
  }
  const stationary = penalty(0);
  const creeping = penalty(1.5);
  assert.ok(stationary > 0 && stationary < creeping && creeping < penalty(8));
});

test('feasibility and collision reports use the actual orientation of a crossing car', () => {
  const ego = { x: 0, y: 0, heading: 0, speed: 0 };
  const traffic = [{ x: 0, lane: 0, speed: 0, track: {} }];
  for (const [dx, dy, overlap] of [
    [3.2, 0, false],
    [0, 3.2, false],
    [0, 2.5, true],
    [3.15, 3.15, false],
    [3.14, 3.14, true],
  ]) {
    const road = {
      straight: true,
      actorPose: () => ({ x: carCenterOffset + dx, y: dy - carCenterOffset, heading: Math.PI / 2 }),
    };
    const next = stepHighway({ ego, traffic, road });
    const hold = next.plan.paths.find((path) => path.costTerms.progress === 0);
    assert.equal(hold.trafficInfeasible, overlap);
    assert.equal(
      next.collisions.some((collision) => collision.type === 'traffic'),
      overlap,
    );
  }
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

test('scores skewed quintic candidates and advances one step', () => {
  const state = initialHighway();
  assert.ok(state.traffic.every((car) => car.speed >= 0 && car.speed <= speedLimit));
  const plan = planHighway(state.ego, state.traffic);
  assert.ok(plan.paths.some((path) => path.lane === 1 && path.skew > 0));
  assert.ok(plan.paths.some((path) => path.lane === -1 && path.skew < 0));
  assert.ok(plan.paths.every((path) => Number.isFinite(path.score)));
  const feasible = plan.paths.filter((path) => path.safetyFeasible);
  assert.ok(feasible.length > 0 && feasible.length < plan.paths.length);
  const highestScore = Math.max(...feasible.map((path) => path.score));
  assert.equal(
    plan.best,
    feasible.find((path) => path.score === highestScore),
  );
  const next = stepHighway(state);
  assert.ok(next.ego.x > state.ego.x);
  assert.ok(next.traffic[0].x > state.traffic[0].x);
  assert.equal(state.ego.x, 0);
});

test('deferred paths retain the original traffic and ego state and the first highest score', () => {
  const { ego, traffic } = initialHighway();
  const road = { straight: true };
  ego.heading = 0;
  const plan = planHighway(ego, traffic, road);
  const expected = planHighway(ego, traffic, road).paths;
  const { best } = plan;
  ego.speed = 0;
  traffic[0].x = -100;
  traffic[0].speed = 0;
  assert.deepEqual(plan.paths, expected);
  assert.equal(plan.paths, plan.paths);
  assert.equal(
    best,
    plan.paths.find((path) => path.safetyFeasible && path.score === best.score),
  );
  assert.ok(plan.paths.every((path) => !path.safetyFeasible || path.score <= best.score));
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
  const stopped = planHighway(state.ego, [car]);
  const moving = planHighway(state.ego, [{ ...car, speed: 10 }]);
  assert.notDeepEqual(stopped.predictions[0].at(-1), moving.predictions[0].at(-1));
  assert.ok(stopped.paths.some((path, i) => path.score !== moving.paths[i].score));
});

test('passes a slow vehicle in a clear lane without colliding', () => {
  let state = initialHighway();
  state.traffic = [{ x: 40, lane: 1, speed: 5 }];
  let passed = false;
  for (let i = 0; i < 100; i++) {
    state = stepHighway(state);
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
    const initialSpeed = state.ego.speed;
    state.traffic = [
      { x: 18, lane: 1, speed },
      { x: 18, lane: -1, speed },
    ];
    for (let i = 0; i < 10; i++) {
      state = stepHighway(state);
      assert.equal(state.collision, false, `lead speed ${speed}, step ${i}`);
      assert.ok(state.ego.x < state.traffic[0].x - 4.5);
    }
    assert.ok(state.ego.speed < initialSpeed, `lead speed ${speed}`);
  }
});

test('reports collision areas and keeps advancing after a collision', () => {
  const state = initialHighway();
  state.traffic = [{ x: 0, lane: 1, speed: 0 }];
  const first = stepHighway(state);
  assert.ok(first.collisions.some((collision) => collision.type === 'traffic'));
  const second = stepHighway(first);
  assert.notDeepEqual(second.ego, first.ego);

  state.traffic = [];
  state.ego.y = roadCenter(state.ego.x) + 4;
  const offRoad = stepHighway(state);
  assert.ok(offRoad.collisions.some((collision) => collision.type === 'road boundary'));
});

test('retains off-road candidates for plotting and uses a fallback when all are infeasible', () => {
  const state = initialHighway();
  state.traffic = [];
  state.ego.y = roadCenter(state.ego.x) + 4;
  state.ego.speed = 0;
  const plan = planHighway(state.ego, state.traffic);
  assert.ok(plan.paths.length > 0);
  assert.ok(plan.paths.every((path) => Number.isFinite(path.score)));
  assert.ok(plan.paths.every((path) => path.roadInfeasible && !path.safetyFeasible));
  assert.ok(plan.paths.includes(plan.best));
  assert.equal(
    plan.best.costTerms.roadPenalty,
    Math.min(...plan.paths.map((path) => path.costTerms.roadPenalty)),
  );
});

test('breaks ties in emergency safety cost by score when all candidates collide', () => {
  const state = initialHighway();
  const clear = planHighway(state.ego, []);
  const blocked = planHighway(state.ego, [{ x: 0, lane: 1, speed: 0 }]);
  assert.equal(blocked.paths.length, clear.paths.length);
  assert.ok(blocked.paths.every((path, i) => path.score < clear.paths[i].score));
  assert.ok(blocked.paths.every((path) => path.trafficInfeasible && !path.safetyFeasible));
  const safetyCost = (path) => path.costTerms.roadPenalty + path.costTerms.trafficPenalty;
  const minimum = Math.min(...blocked.paths.map(safetyCost));
  const safest = blocked.paths.filter((path) => safetyCost(path) === minimum);
  assert.ok(safest.includes(blocked.best));
  assert.equal(blocked.best.score, Math.max(...safest.map((path) => path.score)));
});

test('distant traffic ahead and behind does not change candidate scores', () => {
  const state = initialHighway();
  const clear = planHighway(state.ego, []);
  for (const x of [-1000, 1000]) {
    const distant = planHighway(state.ego, [{ x, lane: 1, speed: 0 }]);
    assert.deepEqual(
      distant.paths.map((path) => path.score),
      clear.paths.map((path) => path.score),
    );
  }
});

test('speed limit is a soft cost for candidate and selected trajectories', () => {
  const state = initialHighway();
  state.ego.speed = speedLimit + 2;
  const plan = planHighway(state.ego, []);
  assert.ok(plan.paths.some((path) => path.rollout.speeds[1] > speedLimit));
  for (const path of plan.paths) {
    const { progress, roadPenalty, trafficPenalty, speedLimitPenalty } = path.costTerms;
    assert.ok(speedLimitPenalty > 0);
    assert.equal(path.score, progress - roadPenalty - trafficPenalty - speedLimitPenalty);
  }
  const below = planHighway(initialHighway().ego, []);
  assert.ok(below.paths.some((path) => path.costTerms.speedLimitPenalty === 0));
});

test('straight-road progress does not reward speeding', () => {
  const state = initialHighway();
  state.road = { straight: true };
  state.traffic = [];
  state.ego = { x: 0, y: 1.7, heading: 0, speed: speedLimit };
  const plan = planHighway(state.ego, [], state.road);
  const straight = plan.paths.filter((path) => path.costTerms.roadPenalty < 1e-8);
  const legal = straight.filter((path) => path.costTerms.speedLimitPenalty === 0);
  const speeding = straight.filter((path) => path.costTerms.speedLimitPenalty > 0);
  assert.ok(legal.length && speeding.length);
  assert.ok(
    Math.max(...legal.map((path) => path.score)) > Math.max(...speeding.map((path) => path.score)),
  );
  const next = stepHighway(state);
  assert.ok(next.ego.speed <= speedLimit + 1e-6);
  assert.ok(next.ego.speed > speedLimit - 1);
});
