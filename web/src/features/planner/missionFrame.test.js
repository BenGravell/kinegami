import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startMission, stepMission, worldPose } from './mission.js';
import { missionFrame, interpolateFrame, interpolatePose } from './missionFrame.js';

test('interpolation takes the short turn and matches actors by identity', () => {
  const a = { x: 1, y: 3, heading: Math.PI - 0.1 },
    b = { x: 3, y: 7, heading: -Math.PI + 0.1 };
  assert.deepEqual(interpolatePose(a, b, 0.5), { x: 2, y: 5, heading: Math.PI });
  const from = {
    car: a,
    ego: { x: 1, speed: 5 },
    actors: [
      { ...a, id: 1 },
      { ...a, id: 2 },
    ],
  };
  const to = {
    car: b,
    ego: { x: 3, speed: 7 },
    actors: [
      { ...b, id: 2 },
      { ...b, id: 3 },
    ],
  };
  const frame = interpolateFrame(from, to, 0.5);
  assert.equal(frame.actors[0], from.actors[0]);
  assert.equal(frame.actors[1].x, 2);
  assert.equal(frame.ego.speed, 6);
  assert.equal(interpolateFrame(from, null, 0.5), from);
});

test('worker payload transfers world paths and preserves selection without the road or rollouts', () => {
  const bank = JSON.parse(
    readFileSync(new URL('../../../../data/models/continuous-speed-bank.json', import.meta.url)),
  );
  const state = stepMission(bank, startMission(0, 'stockholm'));
  const frame = missionFrame(state);
  const { plan } = structuredClone(frame, { transfer: [frame.plan.coordinates.buffer] });
  assert.equal(frame.plan.coordinates.byteLength, 0);
  assert.equal(plan.best, plan.paths[state.plan.paths.indexOf(state.plan.best)]);
  assert.equal(plan.best.rollout, undefined);
  assert.equal(frame.road, undefined);
  for (const [i, [s, d]] of state.plan.best.points.entries()) {
    const { x, y } = worldPose(state.road, s, d);
    assert.equal(plan.coordinates[plan.best.offset + 2 * i], x);
    assert.equal(plan.coordinates[plan.best.offset + 2 * i + 1], y);
  }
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
