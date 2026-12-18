import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  compareActionModels,
  comparePayloads,
  inferControls,
  replaySamples,
  rolloutActions,
} from './actionComparison.js';

const report = JSON.parse(
  readFileSync(new URL('../../../data/models/action-primitives.json', import.meta.url)),
);

test('models fit the recorded actions and measure path errors against their rollout', () => {
  const drive = report.examples[3];
  const { family } = report.candidates[report.selected_index];
  const rate = report.sample_rate;
  const { models, referencePath } = compareActionModels(drive, report.banks[family], rate);
  assert.deepEqual(
    models.map(({ terms }) => terms),
    [4, 42, 8],
  );
  assert.deepEqual(referencePath, rolloutActions(drive.actions, drive.speed, rate));
  const [linear, complex, cubic] = models;

  function actionError({ fitted }, channel) {
    return fitted.reduce(
      (sum, pair, i) => sum + (pair[channel] - drive.actions[i][channel]) ** 2,
      0,
    );
  }
  for (const channel of [0, 1]) {
    assert.ok(actionError(complex, channel) > 1e-10);
    assert.ok(actionError(complex, channel) < actionError(cubic, channel));
  }
  assert.ok(actionError(cubic, 1) < actionError(linear, 1));
  for (const model of models) {
    assert.deepEqual(model.path, rolloutActions(model.fitted, drive.speed, rate));
    const gaps = referencePath.map(([x, y], i) =>
      Math.hypot(x - model.path[i][0], y - model.path[i][1]),
    );
    assert.equal(model.meanGap, gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length);
    assert.equal(model.endpointGap, gaps.at(-1));
  }
});

test('action samples hold both means over each segment and exclude the terminal action', () => {
  const drive = {
    speed: 10,
    actions: [
      [1, 0],
      [2, 0.03],
      [3, 0],
      [-4, -0.02],
      [0, 0],
      [99, 99],
    ],
  };
  const first = [2, 0.01];
  const second = [-2, -0.01];
  const { times, path } = replaySamples(drive, 10, 2);
  assert.deepEqual(times, [0, 3]);
  assert.deepEqual(path, rolloutActions([first, first, first, second, second, null], 10, 10));
  assert.deepEqual(replaySamples(drive, 10, 5).path, rolloutActions(drive.actions, 10, 10));
});

test('XY fits match the starting position, heading and speed in the normalized frame', () => {
  const drive = report.examples.find(({ id }) => id === 52175);
  const bank = report.banks[report.candidates[report.selected_index].family];
  const { models, referencePath } = compareActionModels(drive, bank, report.sample_rate, [1, 2, 3]);
  // This forward derivative is exact for polynomials through degree five.
  for (const { xyPath } of models) {
    assert.deepEqual(xyPath[0], referencePath[0]);
    const derivative = (channel) =>
      [-137, 300, -300, 200, -75, 12].reduce(
        (sum, weight, i) => sum + weight * xyPath[i][channel],
        0,
      ) / 60;
    assert.ok(Math.abs(derivative(0) * report.sample_rate - drive.speed) < 1e-10);
    assert.ok(Math.abs(derivative(1)) < 1e-12);
  }
});

test('the storage comparison uses the Lagom rollout and a shared initial state', () => {
  const drive = report.examples.find(({ id }) => id === 52175);
  const bank = report.banks[report.candidates[report.selected_index].family];
  const rows = comparePayloads(drive, bank, report.sample_rate);
  const { models } = compareActionModels(drive, bank, report.sample_rate);
  const lookup = (bytes) => rows.find((row) => row.bytes === bytes);
  assert.equal(lookup(16).polynomial, models[0].meanGap);
  assert.equal(lookup(168).polynomial, models[1].meanGap);
  const cubic = lookup(32);
  assert.equal(cubic.polynomial, models[2].meanGap);
  assert.equal(cubic.positions.toFixed(5), '0.05068');
  assert.equal(cubic.xyPolynomial.toFixed(5), '0.01569');
  assert.equal(cubic.sampled.toFixed(5), '0.08534');
  for (const row of rows) {
    assert.equal(row.bytes, 8 * (row.actionDegree + 1));
    assert.equal(row.bytes, 8 * (row.xyDegree - 1));
    assert.equal(row.bytes, 8 * (row.positionsCount - 1));
    assert.ok(Number.isFinite(row.sampled));
  }
  assert.equal(rows.at(-1).sampled, 0);
  assert.equal(rows.at(-1).bytes, 400);
  assert.ok(rows.at(-1).polynomial > 0 && rows.at(-1).polynomial < 1e-6);
  assert.equal(rows.at(-1).positions, 0);
  assert.equal(rows.at(-1).xyPolynomial, 0);
});

test('inferred controls measure speed and heading changes at interior frames', () => {
  const values = inferControls(
    [
      [0, 0],
      [1, 0],
      [3, 0],
      [3, 2],
      [3, 2],
    ],
    2,
  );
  assert.deepEqual(values, [
    [4, 0],
    [0, Math.PI / 4],
    [-8, 0],
  ]);
});
