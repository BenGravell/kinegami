import assert from 'node:assert/strict';
import test from 'node:test';
import earcut from 'earcut';
import { concaveHull } from './concaveHull.js';

test('a concave hull is closed and triangulates without filling its notch', () => {
  const points = [
    [0, 0],
    [100, 0],
    [100, 100],
    [70, 100],
    [70, 30],
    [30, 30],
    [30, 100],
    [0, 100],
    [50, 0],
  ];
  const hull = concaveHull(points, 20);
  assert.deepEqual(hull[0], hull.at(-1));
  assert.ok(hull.length > 5);
  const indices = earcut(hull.flat());
  const area = indices.reduce((sum, _, i) => {
    if (i % 3) return sum;
    const [a, b, c] = indices.slice(i, i + 3).map((index) => hull[index]);
    return sum + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
  }, 0);
  assert.ok(area < 10000);
});
