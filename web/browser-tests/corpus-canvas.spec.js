import { test, expect } from '@playwright/test';
import { packStoryPaths } from '../src/features/corpus/packedStoryPaths.js';

test('recorded drives use colored scene vehicles and support playback and seeking', async ({
  page,
}) => {
  // The dev server omits the generated corpus asset, so provide a small packed dataset.
  const catalog = {
    frames: 51,
    sampleRate: 10,
    timeStart: 0,
    positionScale: 0.1,
    bounds: [
      [0, 0],
      [800, 250],
    ],
    hull: [
      [0, 0],
      [80, 0],
      [80, 25],
      [0, 25],
    ],
  };
  const groups = [0, 1, 2].map((index) => {
    const path = Int16Array.from(
      Array.from({ length: catalog.frames }, (_, frame) => [
        frame * (8 + 4 * index),
        Math.round((index * frame ** 2) / 20),
      ]).flat(),
    );
    return { representative: path, members: [path] };
  });
  const url = `data:application/octet-stream;base64,${Buffer.from(packStoryPaths(catalog, groups)).toString('base64')}`;
  await page.route(
    (url) => decodeURIComponent(url.pathname).includes('virtual:story-corpus'),
    (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `export const pathsUrl = ${JSON.stringify(url)};`,
      }),
  );
  await page.addInitScript(() => {
    const context = CanvasRenderingContext2D.prototype;
    const fillRect = context.fillRect;
    const fill = context.fill;
    const stroke = context.stroke;
    const isScene = (ctx) => ctx.canvas.classList.contains('representative-paths');
    context.fillRect = function (...args) {
      if (isScene(this)) window.recordedScene = { fills: [], strokes: [] };
      return fillRect.apply(this, args);
    };
    context.fill = function (...args) {
      if (isScene(this)) window.recordedScene.fills.push(this.fillStyle);
      return fill.apply(this, args);
    };
    context.stroke = function (...args) {
      if (isScene(this)) window.recordedScene.strokes.push(this.strokeStyle);
      return stroke.apply(this, args);
    };
  });
  await page.goto('/#dataset');
  const canvas = page.locator('.representative-paths');
  await expect(canvas).toBeVisible();
  const controls = page.getByRole('region', { name: 'Playback' });
  const slider = controls.getByRole('slider');
  await expect(slider).toBeEnabled();
  const initial = await canvas.evaluate((surface) => surface.toDataURL());
  await slider.focus();
  await slider.press('End');
  await expect(controls.locator('output')).toHaveText('5.0 s');
  expect(await canvas.evaluate((surface) => surface.toDataURL())).not.toBe(initial);
  const { fills, strokes } = await page.evaluate(() => window.recordedScene);
  const count = Number(await page.locator('.cluster-view-caption strong').textContent());
  expect(new Set(fills.filter((paint) => strokes.includes(paint))).size).toBeGreaterThanOrEqual(
    count,
  );
  await controls.getByRole('button', { name: 'Play' }).click();
  await expect(controls.getByRole('button', { name: 'Pause' })).toBeVisible();
  await controls.getByRole('button', { name: 'Pause' }).click();
  await expect(controls.getByRole('button', { name: 'Play' })).toBeVisible();
});
