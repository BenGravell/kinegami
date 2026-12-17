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
  assert.equal(lookup(16).polynomial, models[0].meanGap);
  assert.equal(lookup(168).polynomial, models[1].meanGap);
  const cubic = lookup(32);
  assert.equal(cubic.polynomial, models[2].meanGap);
  assert.equal(cubic.actionBytes, 48);
  assert.equal(cubic.positions.toFixed(5), '0.09757');
  assert.equal(cubic.xyPolynomial.toFixed(5), '0.03491');
  assert.equal(cubic.sampled.toFixed(5), '0.83595');
  assert.ok(cubic.polynomial < cubic.xyPolynomial);
  assert.ok(lookup(cubic.actionBytes).xyPolynomial < cubic.polynomial);
  for (const row of rows) {
    assert.equal(row.bytes, 4 * row.coefficients);
    assert.equal(row.actionBytes, row.bytes + 16);
    assert.equal(row.coefficients, 2 * (row.degree + 1));
  }
  for (const key of ['positions', 'xyPolynomial', 'sampled', 'polynomial'])
    assert.equal(rows.at(-1)[key], 0);
});
