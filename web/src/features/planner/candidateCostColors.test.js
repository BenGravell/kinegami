import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guppyColor } from '../../colormaps/guppy.js';
import { candidateCostColors } from './candidateCostColors.js';

const paths = (scores, safetyFeasible = true) => scores.map((score) => ({ score, safetyFeasible }));

test('spans cropped Guppy for feasible costs independently of infeasible costs', () => {
  const feasible = paths([92, 100, 92, 75, -100, 100]);
  const infeasible = paths([-50000, 100, 92, 1000], false);
  const colors = candidateCostColors([...feasible, ...infeasible]);
  const feasibleOnly = candidateCostColors(feasible);
  assert.equal(colors.get(feasible[1]), guppyColor(0.881));
  assert.equal(colors.get(feasible[0]), colors.get(feasible[2]));
  assert.equal(colors.get(feasible[4]), guppyColor(0.15));
  for (const path of feasible) assert.equal(colors.get(path), feasibleOnly.get(path));
  for (const path of infeasible) assert.equal(colors.get(path), guppyColor(0.15));
});

test('anchors the midpoint to the 64th feasible score when it is inside the range', () => {
  const candidates = paths(Array.from({ length: 65 }, (_, i) => i));
  const colors = candidateCostColors(candidates);
  assert.equal(colors.get(candidates[1]), guppyColor(0.5));
});

test('uses the full range when the cutoff ties the best or worst score', () => {
  for (const n of [2, 64]) {
    const candidates = paths([...Array(n).fill(10), ...Array(64).fill(0)]);
    const colors = candidateCostColors(candidates);
    for (const candidate of candidates) {
      assert.equal(colors.get(candidate), guppyColor(candidate.score === 10 ? 0.881 : 0.15));
    }
  }
});

test('handles identical feasible costs, all infeasible candidates and empty plans', () => {
  const tied = paths([10, 10]);
  for (const color of candidateCostColors(tied).values()) assert.equal(color, guppyColor(0.881));
  const infeasible = paths([10, -20], false);
  for (const color of candidateCostColors(infeasible).values())
    assert.equal(color, guppyColor(0.15));
  assert.equal(candidateCostColors([]).size, 0);
});
