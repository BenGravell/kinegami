import assert from 'node:assert/strict';
import test from 'node:test';
import { selectRepresentatives } from './selectRepresentatives.js';

test('uses recorded paths touching the border mid-drive, then fills interior gaps', () => {
  const corner = Int16Array.of(0, 0, 20, 20, 18, 18);
  const middle = Int16Array.of(0, 0, 5, 1, 14, 6);
  const near = Int16Array.of(0, 0, 5, 5, 14, 13);
  const catalog = {
    positionScale: 0.5,
    hull: [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ],
  };
  const chosen = selectRepresentatives([near, corner, middle], catalog, 2);
  assert.equal(chosen[0], corner);
  assert.equal(chosen[1], middle);
});

test('coverage selects 32 distinct source windows and is deterministic', () => {
  const paths = Array.from({ length: 100 }, (_, i) =>
    Int16Array.of(0, 0, 1 + (i % 10), 1 + Math.floor(i / 10)),
  );
  const catalog = {
    positionScale: 1,
    hull: [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
  };
  const selected = selectRepresentatives(paths, catalog);
  assert.equal(new Set(selected).size, 32);
  assert.ok(selected.every((p) => paths.includes(p)));
  assert.deepEqual(selectRepresentatives(paths, catalog), selected);
});

test('splits the 32 drives evenly and spreads interior finishes across travel distances', () => {
  const hull = [
    [-10, -10],
    [110, -10],
    ...Array.from({ length: 16 }, (_, i) => [105 - i * 7, 40]),
    [-10, 40],
  ];
  const edge = hull.slice(2, 18).map(([x, y]) => Int16Array.of(0, 0, x, y));
  const inside = [];
  for (let x = 5; x <= 100; x += 5) {
    for (const y of [0, 5, 15, 25, 35]) inside.push(Int16Array.of(0, 0, x, y));
  }
  const chosen = selectRepresentatives([...edge, ...inside], { hull, positionScale: 1 });
  assert.equal(chosen.length, 32);
  assert.equal(chosen.filter((p) => edge.includes(p)).length, 16);
  const interior = chosen.slice(16);
  assert.equal(interior.filter((p) => Math.hypot(p[2], p[3]) <= 12).length, 2);
  assert.ok(interior.filter((p) => p[2] >= 15 && p[3] === 0).length >= 4);
  assert.ok(interior.some((p) => p[2] > 30 && p[2] < 70));
  assert.ok(interior.some((p) => p[2] >= 75));
});
