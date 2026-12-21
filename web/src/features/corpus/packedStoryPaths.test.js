import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { loadPackedStoryPaths, packStoryPaths, unpackStoryPaths } from './packedStoryPaths.js';

test('packed story paths preserve representative order and geometry in both build modes', () => {
  const catalog = { frames: 2, positionScale: 0.25, count: 100 };
  const first = Int16Array.of(0, 0, 12, 4);
  const second = Int16Array.of(-32768, 32767, 32767, -32768);
  const third = Int16Array.of(4, -4, 8, -8);
  const bytes = packStoryPaths(catalog, [second, third]);
  const full = packStoryPaths(catalog, [second, third], [first, third, second]);
  assert.deepEqual(unpackStoryPaths(full.buffer), unpackStoryPaths(bytes.buffer));
  assert.deepEqual(unpackStoryPaths(bytes.buffer), {
    catalog,
    representatives: [
      {
        path: [
          [-8192, 8191.75],
          [8191.75, -8192],
        ],
      },
      {
        path: [
          [1, -1],
          [2, -2],
        ],
      },
    ],
  });
  assert.throws(() => unpackStoryPaths(bytes.buffer.slice(0, -2)), /Incomplete packaged paths/);
});

test('loads packaged paths with or without browser decompression', async () => {
  const representative = Int16Array.of(0, 0, 1, 0);
  const catalog = { frames: 2, positionScale: 1 };
  const packed = packStoryPaths(catalog, [representative]);
  const expected = unpackStoryPaths(packed.buffer);
  for (const body of [packed, gzipSync(packed)]) {
    const url = `data:application/octet-stream;base64,${Buffer.from(body).toString('base64')}`;
    assert.deepEqual(await loadPackedStoryPaths(url, new AbortController().signal), expected);
  }
});
