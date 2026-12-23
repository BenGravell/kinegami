import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guppyColor } from '../../colormaps/guppy.js';
import { candidateCostColors } from './candidateCostColors.js';

const paths = (scores) => scores.map((score) => ({ score }));

test('maps the worst elite to the Guppy midpoint despite a long tail of penalties', () => {
  const colors = candidateCostColors(paths([92, -50000, 100, 92, 75, -100, 100]), 92);
  assert.equal(colors.get(100), guppyColor(0.881));
  assert.equal(colors.get(92), guppyColor(0.5));
  assert.equal(colors.get(-50000), guppyColor(0.15));
  assert.equal(colors.size, 5);
});

test('the cutoff remains the midpoint when it ties the best or worst score', () => {
  const scores = paths([10, 10, 0, 0]);
  const tiedBest = candidateCostColors(scores, 10);
  assert.equal(tiedBest.get(10), guppyColor(0.5));
  assert.equal(tiedBest.get(0), guppyColor(0.15));

  const tiedWorst = candidateCostColors(scores, 0);
  assert.equal(tiedWorst.get(10), guppyColor(0.881));
  assert.equal(tiedWorst.get(0), guppyColor(0.5));

  assert.equal(candidateCostColors(paths([10, 10]), 10).get(10), guppyColor(0.5));
  assert.equal(candidateCostColors([], undefined).size, 0);
});
