import assert from 'node:assert/strict';
import test from 'node:test';
import report from '../../../data/models/position-fits.json' with { type: 'json' };
import { fitPosition, samplePairs } from './positionFit.js';

test('position fits share the initial state and improve as the degree increases', () => {
  const { example, rate } = report;
  let previous = Infinity;
  for (const degree of [3, 5, 21]) {
    const { path, coefficients } = fitPosition(example, rate, degree);
    assert.deepEqual(path[0], [0, 0]);
    assert.equal(coefficients.length, 2 * (degree - 1));
    const error = path.reduce(
      (sum, [x, y], i) => sum + Math.hypot(x - example.path[i][0], y - example.path[i][1]),
      0,
    );
    assert.ok(error < previous);
    previous = error;
  }
});

test('the 32 byte representations both store eight floats beyond the starting state', () => {
  const { example, rate } = report;
  const { times, path, knots } = samplePairs(example.path, 5);
  assert.deepEqual(times, [0, 13, 25, 38, 50]);
  assert.deepEqual(
    times.map((t) => path[t]),
    knots,
  );
  assert.equal(knots.slice(1).flat().length, 8);
  assert.equal(fitPosition(example, rate, 5).coefficients.length, 8);
});
