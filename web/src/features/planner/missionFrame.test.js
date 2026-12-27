import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startMission, stepMission, worldPose } from './mission.js';
import {
  missionFrame,
  interpolateFrame,
  interpolatePose,
  selectedTrajectory,
  shortenFrame,
} from './missionFrame.js';

test('interpolation takes the short turn and matches actors by identity', () => {
  const a = { x: 1, y: 3, heading: Math.PI - 0.1 },
    b = { x: 3, y: 7, heading: -Math.PI + 0.1 };
  assert.deepEqual(interpolatePose(a, b, 0.5), { x: 2, y: 5, heading: Math.PI });
  const from = {
    car: a,
    ego: { ...a, station: 1, lateral: 0, speed: 5 },
    actors: [
      { ...a, id: 1 },
      {
        ...a,
        id: 2,
        prediction: [
          [1, 3],
          [3, 5],
          [5, 7],
        ],
      },
    ],
  };
  const to = {
    car: b,
    ego: { ...b, station: 3, lateral: 0, speed: 7 },
    actors: [
      {
        ...b,
        id: 2,
        prediction: [
          [3, 7],
          [5, 9],
        ],
      },
      { ...b, id: 3, prediction: [[100, 100]] },
    ],
  };
  const frame = interpolateFrame(from, to, 0.5);
  assert.equal(frame.actors[0], from.actors[0]);
  assert.equal(frame.actors[1].x, 2);
  assert.deepEqual(frame.actors[1].prediction, [
    [2, 5],
    [4, 7],
    [5, 8],
  ]);
  assert.deepEqual(interpolateFrame(from, to, 1).actors[1].prediction, to.actors[0].prediction);
  assert.equal(frame.ego.speed, 6);
  assert.equal(interpolateFrame(from, null, 0.5), from);
});

test('the selected trajectory interpolates while ego candidates stay fixed', () => {
  const car = { x: 0, y: 0, heading: 0, speed: 1 };
  const frame = (x) => ({
    car,
    ego: car,
    actors: [],
    plan: {
      future: [
        [x, 0],
        [x + 2, x],
      ],
      paths: [{ score: x }],
    },
  });
  const from = frame(2);
  const to = frame(6);
  const mid = interpolateFrame(from, to, 0.5);
  assert.deepEqual(selectedTrajectory(mid), [
    [4, 0],
    [6, 4],
  ]);
  assert.equal(mid.plan, from.plan);
  assert.deepEqual(mid.plan.paths, [{ score: 2 }]);
  assert.equal(selectedTrajectory(from), from.plan.future);
  assert.deepEqual(selectedTrajectory(interpolateFrame(from, to, 1)), to.plan.future);
  assert.deepEqual(selectedTrajectory({}), []);
});

test('worker payload transfers world paths and preserves selection without the road or rollouts', () => {
  const bank = JSON.parse(
    readFileSync(new URL('../../../../data/models/continuous-speed-bank.json', import.meta.url)),
  );
  const state = stepMission(bank, startMission(0, 'stockholm'));
  const frame = missionFrame(state);
  for (const [index, actor] of frame.actors.entries()) {
    const [s, d] = state.plan.predictions[index][0];
    const { x, y } = worldPose(state.road, s, d);
    assert.deepEqual(actor.prediction[0], [x, y]);
  }
  const { plan } = structuredClone(frame, { transfer: [frame.plan.coordinates.buffer] });
  assert.equal(frame.plan.coordinates.byteLength, 0);
  assert.equal(plan.best, plan.paths[state.plan.paths.indexOf(state.plan.best)]);
  assert.equal(plan.best.rollout, undefined);
  assert.equal(frame.road, undefined);
  for (const [i, [x, y]] of state.plan.best.worldPoints.entries()) {
    assert.equal(plan.coordinates[plan.best.offset + 2 * i], x);
    assert.equal(plan.coordinates[plan.best.offset + 2 * i + 1], y);
  }
});

test('all trajectories end at the finish, including a shortened buffered drive', () => {
  const state = startMission();
  const road = { ...state.road, length: 10 };
  const best = {
    points: [
      [9, 0],
      [11, 0.4],
      [20, 1],
    ],
  };
  const other = {
    points: [
      [9, 0],
      [10, 0],
      [30, 0],
    ],
  };
  for (const path of [best, other]) {
    path.worldPoints = path.points.map(([s, d]) => {
      const { x, y } = worldPose(road, s, d);
      return [x, y];
    });
  }
  const frame = missionFrame({
    ...state,
    road,
    traffic: [],
    plan: { best, paths: [best, other], predictions: [] },
  });
  const [a, b] = best.worldPoints;
  const finish = { x: a[0] + (b[0] - a[0]) / 2, y: a[1] + (b[1] - a[1]) / 2 };
  for (const [index, [x, y]] of [[finish.x, finish.y], other.worldPoints[1]].entries()) {
    const offset = frame.plan.paths[index].offset;
    assert.deepEqual([...frame.plan.coordinates.slice(offset + 2, offset + 6)], [x, y, x, y]);
  }
  const previous = { ego: { ...state.ego, ...worldPose(road, 9), station: 9 } };
  const next = {
    ...frame,
    ego: { ...state.ego, ...worldPose(road, 11, 0.4), station: 11, lateral: 0.4 },
  };
  const stopped = shortenFrame(next, previous, road);
  assert.equal(stopped.ego.station, road.length);
  assert.equal(stopped.ego.speed, 0);
  assert.equal(stopped.car.x, finish.x);
  assert.equal(stopped.car.y, finish.y);
  assert.equal(stopped.car.lateral, 0.2);
  assert.equal(stopped.plan, undefined);
});

test('reusing candidate storage leaves the published snapshot and subsequent scores intact', () => {
  const bank = JSON.parse(
    readFileSync(new URL('../../../../data/models/continuous-speed-bank.json', import.meta.url)),
  );
  const workspace = [];
  const first = stepMission(bank, startMission(0, 'stockholm'), workspace);
  const snapshot = missionFrame(first);
  const original = structuredClone(snapshot);
  const expected = stepMission(bank, first);
  const actual = stepMission(bank, first, workspace);
  assert.equal(first.plan.paths[0].points, actual.plan.paths[0].points);
  assert.equal(first.plan.paths[0].rollout.speeds, actual.plan.paths[0].rollout.speeds);
  assert.deepEqual(snapshot, original);
  assert.deepEqual(actual.plan, expected.plan);
});
