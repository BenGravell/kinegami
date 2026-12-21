import { test, expect } from '@playwright/test';
import { packStoryPaths } from '../src/features/corpus/packedStoryPaths.js';

test.use({ reducedMotion: 'no-preference' });

test('recorded drives reuse painted paths and pause and resume with the story', async ({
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
  const paths = [0, 1, 2].map((index) => {
    const path = Int16Array.from(
      Array.from({ length: catalog.frames }, (_, frame) => [
        frame * (8 + 4 * index),
        Math.round((index * frame ** 2) / 20),
      ]).flat(),
    );
    return path;
  });
  const url = `data:application/octet-stream;base64,${Buffer.from(packStoryPaths(catalog, paths)).toString('base64')}`;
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
    const drawImage = context.drawImage;
    const stroke = context.stroke;
    const fill = context.fill;
    const strokes = new WeakMap();
    window.scene = { frames: 0, colors: [], fills: [] };
    context.stroke = function (...args) {
      if (args[0] instanceof Path2D) {
        if (!strokes.has(this.canvas)) strokes.set(this.canvas, []);
        strokes.get(this.canvas).push(this.strokeStyle);
      }
      return stroke.apply(this, args);
    };
    context.drawImage = function (source, ...args) {
      if (this.canvas.classList.contains('representative-paths')) {
        window.scene.frames++;
        window.scene.fills = [];
        window.scene.colors = strokes.get(source);
      }
      return drawImage.call(this, source, ...args);
    };
    context.fill = function (...args) {
      if (this.canvas.classList.contains('representative-paths'))
        window.scene.fills.push(this.fillStyle);
      return fill.apply(this, args);
    };
  });
  await page.goto('/');
  await page.locator('.story-next').click();
  await expect(page.locator('.corpus-opening')).toBeVisible();
  await expect(page.locator('.corpus-opening')).toHaveCount(0, { timeout: 10000 });
  const frames = () => page.evaluate(() => window.scene.frames);
  await expect.poll(frames).toBeGreaterThan(10);
  const control = page.locator('.story-playback');
  await control.click();
  const paused = await frames();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  expect(await frames()).toBe(paused);
  const { colors, fills } = await page.evaluate(() => window.scene);
  expect(colors).toHaveLength(paths.length);
  expect(new Set(colors).size).toBe(paths.length);
  for (const color of colors) expect(fills).toContain(color);
  await control.click();
  await expect.poll(frames).toBeGreaterThan(paused);
});
