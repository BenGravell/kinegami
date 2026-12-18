import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { loadPackedStoryPaths, packStoryPaths, unpackStoryPaths } from './packedStoryPaths.js';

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

test('large groups retain their representative and a bounded spread of members', () => {
  const catalog = { frames: 1, positionScale: 1 };
  const members = Array.from({ length: 1000 }, (_, i) => Int16Array.of(i, 0));
  const bytes = packStoryPaths(catalog, [{ members, representative: members[999] }]);
  const [group] = unpackStoryPaths(bytes.buffer).clusters;
  assert.ok(group.members.length <= 32);
  assert.deepEqual(group.path, [[999, 0]]);
  assert.ok(group.members.some((path) => path[0] < 30));
  assert.ok(group.members.some((path) => path[0] > 970));
});

test('loads packaged paths with or without browser decompression', async () => {
  const representative = Int16Array.of(0, 0, 1, 0);
  const catalog = { frames: 2, positionScale: 1 };
  const packed = packStoryPaths(catalog, [{ members: [representative], representative }]);
  const expected = unpackStoryPaths(packed.buffer);
  for (const body of [packed, gzipSync(packed)]) {
    const url = `data:application/octet-stream;base64,${Buffer.from(body).toString('base64')}`;
    assert.deepEqual(await loadPackedStoryPaths(url, new AbortController().signal), expected);
  }
});
