import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trajectoryHeadings, trajectoryPose } from './trajectoryPose.js';

test('playback interpolates positions and clamps to the recorded endpoints', () => {
  const path = [
    [0, 0],
    [1, 0],
    [3, 0],
  ];
  const headings = trajectoryHeadings(path);
  assert.deepEqual(trajectoryPose(path, headings, -1), [0, 0, 0]);
  assert.deepEqual(trajectoryPose(path, headings, 1.25), [1.5, 0, 0]);
  assert.deepEqual(trajectoryPose(path, headings, 10), [3, 0, 0]);
});

test('a stopped car keeps a finite heading and angles stay continuous across pi', () => {
  const stationary = Array.from({ length: 10 }, () => [0, 0]);
  assert.deepEqual(trajectoryPose(stationary, trajectoryHeadings(stationary), 4.5), [0, 0, 0]);

  const bend = Array.from({ length: 12 }, (_, i) => [-i, -0.02 * (i - 5) ** 2]);
  const headings = trajectoryHeadings(bend);
  assert.ok(headings[0] > 3 && headings.at(-1) > Math.PI);
  assert.ok(headings.every((heading, i) => i === 0 || Math.abs(heading - headings[i - 1]) < 0.1));
});
