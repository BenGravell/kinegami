import test from 'node:test';
import assert from 'node:assert/strict';
import {
  carLimit,
  pedestrianLimit,
  pedestrianPose,
  pedestrianClearance,
  updatePedestrians,
} from './destinationActors.js';
import { startMission, stepMission, worldPose } from './mission.js';
import { missionFrame, interpolateFrame } from './missionFrame.js';
import { stepTraffic, trafficRecycleDistance } from './roadPlanner.js';

function drive(kind = 'residential') {
  // Align the straight test road with atlas crossings near Strandvägen.
  const angle = -0.042;
  const point = (s) => [3330 + (s - 35) * Math.cos(angle), -3604.7 + (s - 35) * Math.sin(angle)];
  const state = startMission(
    0,
    'custom',
    {
      nodes: [point(0), point(1200)],
      segments: [{ kind, name: 'Test street', oneWay: kind === 'motorway' ? 1 : 0 }],
    },
    1,
  );
  // Isolate the traffic model from the surrounding street geometry.
  delete state.road.onWorldPavement;
  return state;
}

test('destination drives refill vacant traffic slots beyond the planning horizon', () => {
  let state = drive('motorway');
  assert.ok(state.traffic.length > 3);
  assert.ok(state.traffic.every((car) => !car.oncoming));
  const initial = state.traffic;
  for (const station of [340, 680, 1020]) {
    state.ego = { ...state.ego, ...worldPose(state.road, station), station };
    state = stepMission(state);
    state = stepMission(state);
    assert.ok(state.traffic.length > 0 && state.traffic.length <= carLimit);
    assert.ok(state.traffic.every((car) => car.x > station + trafficRecycleDistance));
    assert.equal(state.pedestrians.length, 0);
    assert.equal(state.plan.predictions.length, state.traffic.length);
  }
  assert.ok(state.traffic.every((car) => car.x > initial.at(-1).x));
});

test('oncoming cars face and travel toward ego in the opposite lane', () => {
  const state = drive();
  const { road } = state;
  const index = state.traffic.findIndex((car) => car.oncoming);
  assert.ok(index >= 0);
  const car = state.traffic[index];
  const actor = missionFrame(state).actors[index];
  const center = worldPose(road, car.x, 0, 0, true);
  const lane = worldPose(road, car.x);
  assert.ok(Math.abs(actor.x + lane.x - 2 * center.x) < 1e-6);
  assert.ok(Math.abs(actor.y + lane.y - 2 * center.y) < 1e-6);
  assert.ok(Math.cos(actor.heading - lane.heading) < -0.999);

  const next = stepMission(state);
  assert.ok(next.traffic[index].x < car.x);
  const prediction = next.plan.predictions[index];
  assert.ok(prediction.at(-1)[0] < prediction[0][0]);
  assert.ok(prediction.every(([, lateral]) => lateral < 0));
  assert.equal(next.collision, false);
});

test('oncoming drivers brake while pulling over and wait for the ambulance to pass', () => {
  const { road, ego, traffic } = drive();
  ego.emergencyMode = true;
  const approaching = traffic.find((car) => car.oncoming);
  let [car] = stepTraffic([approaching], 0.1, ego, road);
  assert.ok(car.laneChange && car.speed < approaching.speed);
  for (let i = 0; i < 50; i++) [car] = stepTraffic([car], 0.1, ego, road);
  assert.equal(car.speed, 0);
  assert.equal(car.laneChange, null);
  assert.ok(car.lane < approaching.lane);
  assert.ok(car.x > ego.station + 8);
  const [waiting] = stepTraffic([car], 0.1, { ...ego, station: car.x }, road);
  assert.equal(waiting.x, car.x);
  const [resuming] = stepTraffic([waiting], 0.1, { ...ego, station: car.x + 6 }, road);
  assert.ok(resuming.x < car.x);
});

test('oncoming cars only creep past a stalled ambulance with room to pass', () => {
  const { road, ego, traffic } = drive();
  ego.emergencyMode = true;
  const stopped = { ...ego, speed: 0, stoppedTicks: 50 };
  const approaching = { ...traffic.find((car) => car.oncoming), x: 15 };
  let car = approaching;
  for (let i = 0; i < 50; i++) [car] = stepTraffic([car], 0.1, ego, road);
  const [blocked] = stepTraffic([car], 0.1, { ...stopped, lateral: -3.4 }, road);
  assert.equal(blocked.speed, 0);
  const [moving] = stepTraffic([car], 0.1, stopped, road);
  assert.ok(moving.x < car.x);
  assert.ok(moving.speed <= 1.5);
});

test('oncoming drivers brake for a crossing and their followers keep a gap', () => {
  const { road, traffic } = drive();
  const car = traffic.find((car) => car.oncoming);
  const crossing = { station: 35, startTime: 0, duration: 10, radius: 0.4 };
  let cars = [
    { ...car, x: 45 },
    { ...car, x: 60 },
  ];
  for (let i = 0; i < 80; i++) {
    cars = stepTraffic(cars, 0.1, null, road, [crossing], i / 10);
    assert.ok(cars[0].x > crossing.station + 4);
    assert.ok(cars[1].x - cars[0].x >= 4.5);
  }
  assert.ok(cars.every((car) => car.speed < 0.1));
});

test('the approach triggers a pause in the lane, while an independent walker follows a clock', () => {
  const state = drive();
  state.traffic = [];
  const { road } = state;
  const {
    pedestrians: [waiting],
    nextCrossing,
  } = updatePedestrians(state);
  assert.equal(waiting.startTime, null);
  state.ego.station = waiting.station - 17;
  const {
    pedestrians: [blocking],
  } = updatePedestrians({ ...state, pedestrians: [waiting], nextCrossing });
  assert.equal(blocking.startTime, state.time);
  const atLane = pedestrianPose(blocking, blocking.pauseAt);
  const lane = worldPose(road, blocking.station);
  assert.ok(Math.hypot(atLane.x - lane.x, atLane.y - lane.y) < 1e-6);
  assert.deepEqual(atLane, pedestrianPose(blocking, blocking.pauseAt + 1));
  const end = pedestrianPose(blocking, blocking.duration);
  assert.ok(Math.hypot(end.x - 3330, end.y + 3604.7) > 2.65);

  state.ego.station = nextCrossing - 50;
  const scheduled = updatePedestrians({ ...state, nextCrossing });
  const walker = scheduled.pedestrians[0];
  assert.equal(walker.antagonistic, false);
  assert.ok(scheduled.pedestrians.length <= pedestrianLimit);
  const started = updatePedestrians({ ...state, ...scheduled, time: walker.scheduled });
  assert.equal(started.pedestrians[0].startTime, walker.scheduled);
});

test('a waiting pedestrian steps clear of the ambulance and crosses after it passes', () => {
  let state = drive();
  state.traffic = [];
  const {
    pedestrians: [walker],
    nextCrossing,
  } = updatePedestrians(state);
  state.ego.emergencyMode = true;
  state.nextCrossing = nextCrossing;
  state.pedestrians = [
    {
      ...walker,
      antagonistic: false,
      scheduled: 1,
      pause: 0,
      duration: walker.duration - walker.pause,
    },
  ];
  let waiting;
  for (let i = 0; i < 80; i++) {
    state = stepMission(state);
    assert.equal(state.collision, false);
    const [p] = state.pedestrians;
    if (p.startTime !== null) break;
    waiting = p;
    assert.ok(p.waitingForAmbulance);
    if (state.time > 2) {
      const forecast = state.plan.pedestrianPredictions[0];
      assert.deepEqual(forecast.at(-1), pedestrianPose(p, state.time));
    }
  }
  const [crossing] = state.pedestrians;
  assert.ok(state.ego.station > walker.station + 4.5);
  assert.ok(crossing.startTime > walker.scheduled);
  const clear = pedestrianPose(waiting, crossing.startTime);
  assert.ok(Math.hypot(clear.x - walker.start.x, clear.y - walker.start.y) > 1);
  assert.deepEqual(pedestrianPose(crossing, crossing.startTime), clear);
  const end = pedestrianPose(crossing, crossing.startTime + crossing.duration);
  const originalEnd = pedestrianPose({ ...walker, startTime: 0 }, walker.duration);
  assert.ok(Math.hypot(end.x - originalEnd.x, end.y - originalEnd.y) < 1e-6);
});

test('a pedestrian paused in the lane clears it when the siren comes on', () => {
  let state = drive();
  state.traffic = [];
  const {
    pedestrians: [walker],
    nextCrossing,
  } = updatePedestrians(state);
  const paused = { ...walker, startTime: 0 };
  state.time = walker.pauseAt + 0.5;
  state.nextCrossing = nextCrossing;
  state.ego = {
    ...worldPose(state.road, 28),
    station: 28,
    lateral: 0,
    speed: 0,
    emergencyMode: true,
  };
  state.pedestrians = [paused];
  const before = pedestrianPose(paused, state.time);
  state = stepMission(state);
  const [clearing] = state.pedestrians;
  assert.deepEqual(pedestrianPose(clearing, state.time - 0.1), before);
  const after = pedestrianPose(clearing, state.time);
  assert.ok(Math.hypot(after.x - before.x, after.y - before.y) > 0.1);
  assert.deepEqual(state.plan.pedestrianPredictions[0][1], after);
  for (let i = 0; i < 50; i++) {
    state = stepMission(state);
    assert.equal(state.collision, false);
  }
  assert.ok(state.ego.station > walker.station);
  assert.equal(state.pedestrians.length, 0);
});

test('disk contact includes rounded corners and respects the car heading', () => {
  const clearance = (x, y) => pedestrianClearance(0, 0, Math.PI / 2, { x, y }, 0.4);
  assert.ok(clearance(1.1, 2.45) < 0);
  assert.ok(clearance(1.25, 2.6) > 0);
  assert.ok(clearance(0, 2.6) < 0);
});

test('a follower yields to ego when the lead car brakes for a pedestrian', () => {
  let state = drive();
  const { road } = state;
  const {
    pedestrians: [walker],
    nextCrossing,
  } = updatePedestrians(state);
  state.ego = { ...worldPose(road, 8), station: 8, lateral: 0, speed: 5 };
  state.traffic = [
    { x: 0, lane: 0, speed: 5.4, pace: 0.8 },
    { x: 15, lane: 0, speed: 4.4, pace: 0.8 },
  ];
  state.nextCrossing = nextCrossing;
  state.pedestrians = [{ ...walker, startTime: 0 }];
  for (let i = 0; i < 80; i++) {
    state = stepMission(state);
    assert.equal(state.collision, false);
    assert.ok(state.traffic[0].x < state.ego.station - 4.5);
    assert.ok(state.traffic[1].x > state.ego.station + 4.5);
  }
  assert.ok(state.traffic[0].speed < 5.4);
});

test('ego yields to a crossing disk and playback keeps its footprint and forecast', () => {
  let state = drive();
  state.traffic = [];
  let slowest = Infinity;
  let rejected = false;
  let frame;
  for (let i = 0; i < 140 && state.distance < 45; i++) {
    state = stepMission(state);
    assert.equal(state.collision, false);
    rejected ||= state.plan.paths.some((path) => path.trafficInfeasible);
    slowest = Math.min(slowest, state.ego.speed);
    const next = missionFrame(state);
    if (frame && state.pedestrians.length) {
      const disk = interpolateFrame(frame, next, 0.5).actors.find(
        (a) => a.id === state.pedestrians[0].id,
      );
      assert.equal(disk.radius, state.pedestrians[0].radius);
      assert.ok(disk.prediction.length > 0);
    }
    frame = next;
  }
  assert.ok(rejected);
  assert.ok(slowest < 2);
  assert.ok(state.distance >= 45);
  assert.equal(state.pedestrians.length, 0);
});
