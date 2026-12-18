import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { orientWindowLeft, samplePathGroups } from './storyPathSample.js';

test('window orientation matches the shared Python parity cases', async () => {
  const cases = JSON.parse(
    await readFile(
      new URL('../../../../tests/window_orientation_cases.json', import.meta.url),
      'utf8',
    ),
  );
  for (const fixture of cases) {
    const result = orientWindowLeft(fixture.actions, fixture.speed, fixture.rate);
    for (const [actual, expected] of [
      [result.actions, fixture.expected_actions],
      [result.path, fixture.expected_path],
    ]) {
      for (let i = 0; i < expected.length; i++) {
        for (let axis = 0; axis < 2; axis++) {
          assert.ok(Math.abs(actual[i][axis] - expected[i][axis]) < 1e-12, fixture.name);
        }
      }
    }
  }
});

test('samples six five-second windows at one-second intervals and excludes incomplete spans', async () => {
  const catalog = {
    sampleRate: 1,
    positionScale: 1,
    actionStart: 0,
    actionEnd: 11,
    groups: { a: { count: 2 } },
  };
  const positions = Int16Array.from({ length: 22 }, (_, i) => (i % 2 ? 0 : (i / 2) ** 2));
  const actions = Array(22).fill(0);
  const invalid = [...actions];
  invalid[12] = NaN;
  const groups = await samplePathGroups(catalog, async () => [
    { positions_q: positions, actions },
    { positions_q: positions, actions: invalid },
  ]);
  const members = groups.flatMap((group) => group.members);
  assert.equal(members.length, 6);
  assert.equal(members[0].length, 12);
  assert.equal(members[0][0], 0);
  assert.deepEqual(
    members.map((path) => path.at(-2)).sort((a, b) => a - b),
    [5, 15, 25, 35, 45, 55],
  );
});

test('rolls out the fitting actions from zero position and yaw for each window', async () => {
  const catalog = {
    sampleRate: 1,
    positionScale: 0.01,
    actionStart: 0,
    actionEnd: 11,
    groups: { a: { count: 1 } },
  };
  const positions = Int16Array.from({ length: 22 }, (_, i) =>
    i % 2 ? Math.floor(i / 2) * 100 : 500,
  );
  const actions = Array(22).fill(0);
  actions[11] = 0.1;
  const groups = await samplePathGroups(catalog, async () => [{ positions_q: positions, actions }]);
  const paths = groups.flatMap(({ members }) => members);
  assert.equal(paths.length, 6);
  for (const path of paths) assert.deepEqual([...path.slice(0, 2)], [0, 0]);
  assert.ok(paths.some((path) => path[2] === 100 && path[3] === 0));
  assert.ok(paths.some((path) => path[2] === 100 && path[3] > 0));
});

test('mirrors each five-second rollout independently when its endpoint is to the right', async () => {
  const catalog = {
    sampleRate: 1,
    positionScale: 0.01,
    actionStart: 0,
    actionEnd: 11,
    groups: { a: { count: 1 } },
  };
  const positions = Int16Array.from({ length: 22 }, (_, i) => (i % 2 ? 0 : (i / 2) * 100));
  const actions = Array(22).fill(0);
  for (let frame = 0; frame < 5; frame++) actions[frame * 2 + 1] = -0.1;
  for (let frame = 6; frame < 11; frame++) actions[frame * 2 + 1] = 0.1;
  const groups = await samplePathGroups(catalog, async () => [{ positions_q: positions, actions }]);
  const paths = groups.flatMap(({ members }) => members);
  assert.equal(paths.length, 6);
  assert.ok(paths.every((path) => path.at(-1) >= 0));
  assert.ok(paths.some((path) => path.at(-1) > 0));
});
