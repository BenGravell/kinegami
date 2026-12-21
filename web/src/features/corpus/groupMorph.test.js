import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareGroupMorph } from './groupMorph.js';

test('moving paths keep every fourth point and the endpoint, then settle on full representatives', () => {
  const path = Array.from({ length: 51 }, (_, i) => [i, i]);
  const member = Int16Array.from(path.flatMap(([x]) => [2 * x, 0]));
  const frames = [];
  const ctx = {
    canvas: { width: 400, height: 400 },
    clearRect() {
      frames.push([]);
    },
    beginPath() {
      this.points = [];
    },
    lineTo(x, y) {
      this.points.push([x, y]);
    },
    stroke() {
      frames.at(-1).push(this.points);
    },
  };
  const draw = prepareGroupMorph(
    ctx,
    [{ members: [member, member], path }],
    0.5,
    { x0: 200, y0: 300, scale: 2, upward: true },
    1,
  );
  draw(0);
  draw(0);
  draw(0.5);
  draw(1);
  draw(1);
  assert.deepEqual(
    frames.map((frame) => frame.length),
    [2, 3, 1],
  );
  const indices = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 50];
  assert.deepEqual(
    frames[1][0],
    indices.map((i) => [200 - i, 300 - 2 * i]),
  );
  assert.deepEqual(
    frames[2][0],
    path.map(([x, y]) => [200 - 2 * y, 300 - 2 * x]),
  );
});
