import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compareActionModels, rolloutActions } from './actionComparison.js';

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
