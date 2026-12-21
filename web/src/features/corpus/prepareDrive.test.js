import assert from 'node:assert/strict';
import test from 'node:test';
import { driveWindows } from './prepareDrive.js';

test('the opening takes overlapping five-second windows and tests turns in each starting frame', () => {
  const { drive, windows } = driveWindows({
    exampleDrive: Array.from({ length: 101 }, (_, i) => [i, Math.min(i, 20)]).flat(),
    positionScale: 0.1,
    frames: 51,
    windowStrideFrames: 10,
  });
  assert.equal(windows.length, 6);
  windows.forEach(({ points }, i) => {
    assert.equal(points.length, 51);
    assert.equal(points[0], drive[i * 10]);
    assert.equal(points.at(-1), drive[i * 10 + 50]);
  });
  assert.equal(windows[0].angle, Math.PI / 4);
  assert.deepEqual(
    windows.map(({ right }) => right),
    [true, true, false, false, false, false],
  );
});
