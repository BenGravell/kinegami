import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { interpolateCurvature, mengerCurvature } from './mengerCurvature.js';

test('Menger curvature gives signed inverse radius and handles degenerate triples', () => {
  assert.ok(Math.abs(mengerCurvature([1, 0], [0, 1], [-1, 0]) - 1) < 1e-12);
  assert.ok(Math.abs(mengerCurvature([-1, 0], [0, 1], [1, 0]) + 1) < 1e-12);
  assert.equal(mengerCurvature([0, 0], [1, 0], [2, 0]), 0);
  assert.equal(mengerCurvature([0, 0], [0, 0], [1, 0]), null);
});

test('interpolates and extrapolates using the nearest two estimates', () => {
  const estimates = [
    { time: 1, curvature: 0.02 },
    { time: 3, curvature: 0.06 },
  ];
  assert.ok(Math.abs(interpolateCurvature(estimates, 0)) < 1e-12);
  assert.ok(Math.abs(interpolateCurvature(estimates, 2) - 0.04) < 1e-12);
  assert.ok(Math.abs(interpolateCurvature(estimates, 4) - 0.08) < 1e-12);
  assert.equal(interpolateCurvature([estimates[0]], 4), 0.02);
  assert.equal(interpolateCurvature([], 2), null);
});
