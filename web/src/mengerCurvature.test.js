import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mengerCurvature } from './mengerCurvature.js';

test('Menger curvature gives signed inverse radius and handles degenerate triples', () => {
  assert.ok(Math.abs(mengerCurvature([1, 0], [0, 1], [-1, 0]) - 1) < 1e-12);
  assert.ok(Math.abs(mengerCurvature([-1, 0], [0, 1], [1, 0]) + 1) < 1e-12);
  assert.equal(mengerCurvature([0, 0], [1, 0], [2, 0]), 0);
  assert.equal(mengerCurvature([0, 0], [0, 0], [1, 0]), null);
});
