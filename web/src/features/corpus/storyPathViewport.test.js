import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carLength, carWidth, rearOverhang } from '../../visualization/carGeometry.js';
import { cartesianFrame, plotPoint, upwardViewport } from '../../visualization/cartesianPlot.js';
import { mix } from '../../visualization/trajectoryPose.js';
import { prepareStoryCamera } from './storyPathViewport.js';

const bounds = cartesianFrame(
  [
    [-10, -5],
    [120, 40],
  ],
  1,
);
const tracks = Array.from({ length: 32 }, (_, i) => ({
  path: Array.from({ length: 51 }, (_, frame) => {
    const t = frame / 50;
    return [t * (120 - 4 * i), t * t * (17.5 + 22.5 * Math.sin(i + 5 * t))];
  }),
}));

test('the camera follows all 32 cars between samples and restores the opening composition', () => {
  const camera = prepareStoryCamera(bounds, tracks);
  const radius = Math.hypot(carLength - rearOverhang, carWidth / 2) + 0.08;
  for (const [width, height] of [
    [900, 600],
    [320, 600],
    [280, 900],
    [900, 300],
  ]) {
    const full = upwardViewport(bounds, width, height, 0.94);
    assert.deepEqual(camera(width, height, 0), full);
    assert.deepEqual(camera(width, height, 1), full);
    const close = camera(width, height, 0.25);
    assert.ok(close.scale > camera(width, height, 0.12).scale);
    assert.ok(close.scale > camera(width, height, 0.6).scale);
    assert.ok(close.scale > full.scale);
    let previousScale = full.scale;
    for (let step = 0; step <= 600; step++) {
      const view = camera(width, height, step / 600);
      assert.ok(step <= 150 ? view.scale >= previousScale : view.scale <= previousScale);
      previousScale = view.scale;
      const frame = Math.min(49, Math.floor(step / 12));
      const t = step / 12 - frame;
      for (const { path } of tracks) {
        const point = path[frame].map((value, axis) => mix(value, path[frame + 1][axis], t));
        const [x, y] = plotPoint(...point, view);
        assert.ok(Math.min(x, width - x, y, height - y) >= radius * view.scale);
      }
    }
  }
});

test('pan and zoom ease to rest and keep continuous velocity and acceleration at the zoom reversal', () => {
  const camera = prepareStoryCamera(bounds, tracks);
  const h = 0.00001;
  for (const key of ['x0', 'y0', 'scale']) {
    const value = (t) => camera(800, 600, t)[key];
    for (const t of [0, 0.25, 1]) {
      const left = value(t) - value(t - h);
      const right = value(t + h) - value(t);
      assert.ok(Math.abs(left - right) / h < 0.1);
      const before = left - (value(t - h) - value(t - 2 * h));
      const after = value(t + 2 * h) - value(t + h) - right;
      assert.ok(Math.abs(before - after) / h ** 2 < 5);
    }
  }
});
