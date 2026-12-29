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
import { trafficRecycleDistance } from './roadPlanner.js';

function drive(kind = 'residential') {
  const state = startMission(
    0,
    'custom',
    {
      nodes: [
        [0, 0],
        [1200, 0],
      ],
      segments: [{ kind, name: 'Test street', oneWay: kind === 'motorway' ? 1 : 0 }],
    },
    1,
  );
  // The straight test street is outside the mapped pavement.
  delete state.road.onWorldPavement;
  return state;
}

test('destination drives refill vacant traffic slots beyond the planning horizon', () => {
  let state = drive('motorway');
  assert.ok(state.traffic.length > 3);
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
  assert.ok(Math.abs(atLane.y - worldPose(road, blocking.station).y) < 1e-6);
  assert.deepEqual(atLane, pedestrianPose(blocking, blocking.pauseAt + 1));
  assert.ok(
    pedestrianPose(blocking, blocking.duration).y < -road.samples[blocking.station].halfWidth,
  );

  state.ego.station = nextCrossing - 90;
  const scheduled = updatePedestrians({ ...state, nextCrossing });
  const walker = scheduled.pedestrians[0];
  assert.equal(walker.antagonistic, false);
  assert.ok(scheduled.pedestrians.length <= pedestrianLimit);
  const started = updatePedestrians({ ...state, ...scheduled, time: walker.scheduled });
  assert.equal(started.pedestrians[0].startTime, walker.scheduled);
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
  state.ego = { ...worldPose(road, 8), station: 8, lateral: 0, speed: 5 };
  state.traffic = [
    { x: 0, lane: 0, speed: 5.4, pace: 0.8 },
    { x: 15, lane: 0, speed: 4.4, pace: 0.8 },
  ];
  const {
    pedestrians: [walker],
    nextCrossing,
  } = updatePedestrians(state);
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
