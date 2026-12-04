import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packStoryPaths, unpackStoryPaths } from './packedStoryPaths.js';

test('packed story paths preserve group order, samples and representative geometry', () => {
  const catalog = { frames: 2, positionScale: 0.25, count: 100 };
  const first = Int16Array.of(0, 0, 12, 4);
  const second = Int16Array.of(-32768, 32767, 32767, -32768);
  const third = Int16Array.of(4, -4, 8, -8);
  const bytes = packStoryPaths(catalog, [
    { members: [first, second], representative: second },
    { members: [third], representative: third },
  ]);

  assert.deepEqual(unpackStoryPaths(bytes.buffer), {
    catalog,
    clusters: [
      {
        members: [first, second],
        path: [
          [-8192, 8191.75],
          [8191.75, -8192],
        ],
      },
      {
        members: [third],
        path: [
          [1, -1],
          [2, -2],
        ],
      },
    ],
  });
  assert.throws(() => unpackStoryPaths(bytes.buffer.slice(0, -2)), /Incomplete packaged paths/);
});
