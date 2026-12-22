import test from 'node:test';
import assert from 'node:assert/strict';
import { rollout } from './rollout.js';

test('signed velocity crosses zero and reverses the direction of motion and heading', () => {
  const result = rollout(5, () => [-1, 0.1], 1, 1, Infinity, -Infinity);
  assert.deepEqual(result.speeds, [1, 0, -1, -2, -3]);
  assert.ok(result.points[2][0] < result.points[1][0]);
  assert.ok(result.heading < 0);
  assert.deepEqual(
    result.headings.map((heading) => Math.round(heading * 100)),
    [0, 5, 0, -15, -40],
  );
});
