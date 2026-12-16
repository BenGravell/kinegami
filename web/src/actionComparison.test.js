import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compareActionModels, comparePayloads, rolloutActions } from './actionComparison.js';

const report = JSON.parse(
  readFileSync(new URL('../../data/models/action-primitives.json', import.meta.url)),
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

test('the storage comparison uses the Lagom rollout and a stored initial state', () => {
  const drive = report.examples.find(({ id }) => id === 52175);
  const bank = report.banks[report.candidates[report.selected_index].family];
  const rows = comparePayloads(drive, bank, report.sample_rate);
  const { models } = compareActionModels(drive, bank, report.sample_rate);
  const lookup = (bytes) => rows.find((row) => row.bytes === bytes);
  assert.equal(lookup(16).sampled, null);
  assert.equal(lookup(16).splines, lookup(16).positions);
  assert.equal(lookup(32).splines.toFixed(5), '0.04075');
  assert.equal(lookup(48).splines.toFixed(5), '0.01247');
  assert.equal(lookup(48).sampled.toFixed(5), '0.83595');
  assert.ok(lookup(64).polynomial < lookup(64).splines);
  assert.equal(rows.at(-1).splines, 0);
  assert.equal(lookup(16).polynomial, null);
  assert.equal(lookup(32).polynomial, models[0].meanGap);
  assert.equal(lookup(184).polynomial, models[1].meanGap);
  assert.equal(lookup(48).polynomial, models[2].meanGap);
  assert.equal(lookup(48).positions.toFixed(5), '0.03398');
  assert.equal(rows.at(-1).positions, 0);
  assert.equal(rows.at(-1).bytes, drive.actions.length * 8);
  assert.ok(rows.at(-1).polynomial > 0);
  for (const row of rows.slice(1)) {
    assert.equal(row.bytes, 4 * (row.coefficients + 4));
    assert.equal(row.coefficients, 2 * (row.degree + 1));
    assert.equal(row.polynomial < row.positions, row.bytes >= 48 && row.bytes < 408);
  }
});
