import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carLength, carWidth } from '../../visualization/carSprite.js';
import { cartesianFrame, plotPoint, upwardViewport } from '../../visualization/cartesianPlot.js';
import { storyPathViewport } from './storyPathViewport.js';

test('playback follows the cars and restores the opening viewport', () => {
  const bounds = cartesianFrame(
    [
      [-10, -5],
      [120, 40],
    ],
    1,
  );
  const origin = [[0, 0, 0]];
  const early = [
    [1, 0, 0],
    [8, 2, 0.3],
  ];
  const later = [
    [10, -2, 0],
    [70, 18, 0.5],
  ];
  const end = [
    [20, -4, 0],
    [120, 40, 0.4],
  ];

  for (const [width, height] of [
    [900, 600],
    [320, 600],
  ]) {
    const full = upwardViewport(bounds, width, height, 0.94);
    assert.deepEqual(storyPathViewport(bounds, origin, width, height, 0), full);
    assert.deepEqual(storyPathViewport(bounds, end, width, height, 1), full);

    const zoomingIn = storyPathViewport(bounds, early, width, height, 0.12);
    const close = storyPathViewport(bounds, early, width, height, 0.2);
    const moving = storyPathViewport(bounds, later, width, height, 0.6);
    assert.ok(zoomingIn.scale > full.scale && zoomingIn.scale < close.scale);
    assert.ok(close.scale > moving.scale && moving.scale > full.scale);
    for (const [view, point] of [
      [close, [4.5, 1]],
      [moving, [40, 8]],
    ]) {
      const [px, py] = plotPoint(...point, view);
      assert.ok(Math.abs(px - width / 2) < 1e-8);
      assert.ok(Math.abs(py - height / 2) < 1e-8);
    }

    const radius = Math.hypot(carLength, carWidth) / 2;
    for (const [poses, progress] of [
      [early, 0.06],
      [later, 0.6],
      [end, 0.9],
    ]) {
      const view = storyPathViewport(bounds, poses, width, height, progress);
      for (const [x, y] of poses) {
        const [px, py] = plotPoint(x, y, view);
        const margin = radius * view.scale;
        assert.ok(px >= margin && px <= width - margin);
        assert.ok(py >= margin && py <= height - margin);
      }
    }
  }
});
