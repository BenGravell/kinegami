import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const histogram = JSON.parse(
  readFileSync(new URL('../../data/models/position-fits.json', import.meta.url), 'utf8'),
);
const largestBin = histogram.windows;

test('fit metrics and histogram move together and respect reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/#trajectory/cubic');
  const metric = page.locator('.fit-metrics dd').first();
  const bar = page.locator('.fit-histogram rect').first();
  const jerk = page.getByRole('img', { name: /RMS jerk/ });
  await expect(jerk).toBeInViewport();
  await expect(jerk.locator('rect')).toHaveCount(histogram.jerkEdges.length);
  await expect(metric).toHaveText('4');
  const initialBar = Number(await bar.getAttribute('height'));
  await page.evaluate(() => {
    location.hash = '#trajectory/degree-21';
  });
  await expect(metric).toHaveText('40');
  await expect(page.locator('.fit-coefficients li')).toHaveCount(40);
  await expect.poll(async () => Number(await bar.getAttribute('height'))).toBeCloseTo(100, 1);
  expect(initialBar).toBeLessThan(100);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => {
    location.hash = '#trajectory/quintic';
  });
  await expect(metric).toHaveText('8');
  await expect(page.locator('.fit-error dd')).toHaveText('1.38 cm');
  await expect
    .poll(async () => Number(await jerk.locator('rect').first().getAttribute('height')))
    .toBeCloseTo((histogram.metrics[5].jerkCounts[0] / histogram.windows) * 100, 1);
  await expect
    .poll(async () => Number(await bar.getAttribute('height')))
    .toBeCloseTo((histogram.metrics[5].counts[0] / largestBin) * 100, 1);
});

test('action and path charts do not overlap at narrow and wide sizes', async ({ page }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/#trajectory/cubic');
    const charts = page.locator('.fit-charts canvas');
    await expect(charts).toHaveCount(3);
    const boxes = await Promise.all((await charts.all()).map((chart) => chart.boundingBox()));
    expect(boxes.every((box) => box && box.width > 0 && box.height > 0)).toBe(true);
    expect(boxes[2].y).toBeGreaterThanOrEqual(
      Math.max(boxes[0].y + boxes[0].height, boxes[1].y + boxes[1].height),
    );
  }
});

test('trajectory page containers stay in place across scenes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const viewport of [
    { width: 390, height: 800 },
    { width: 1280, height: 800 },
    { width: 800, height: 400 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/#trajectory/samples');
    await expect(page.locator('.fit-scene')).toBeVisible();
    const selectors = [
      '.story-intro',
      '.story-prose',
      '.story-evidence',
      '.fit-scene',
      '.fit-scene-heading',
      '.fit-charts',
      '.fit-metrics',
      '.fit-histogram',
    ];
    const boxes = async () =>
      Promise.all(selectors.map((selector) => page.locator(selector).boundingBox()));
    const initial = await boxes();
    for (const scene of ['cubic', 'degree-21', 'quintic', 'samples']) {
      await page.evaluate((id) => {
        location.hash = `#trajectory/${id}`;
      }, scene);
      await expect(page.locator('.fit-scene')).toHaveAttribute('data-scene', scene);
      const current = await boxes();
      for (let i = 0; i < selectors.length; i++) {
        for (const key of ['x', 'y', 'width', 'height']) {
          expect(current[i][key], `${viewport.width} ${scene} ${selectors[i]} ${key}`).toBeCloseTo(
            initial[i][key],
            1,
          );
        }
      }
    }
  }
});
