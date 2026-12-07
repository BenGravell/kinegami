import { test, expect } from '@playwright/test';

test('fit metrics and histogram move together and respect reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/#cubics/simple');
  const metric = page.locator('.fit-metrics dd').first();
  const bar = page.locator('.fit-histogram rect').first();
  await expect(metric).toHaveText('4');
  const initialBar = Number(await bar.getAttribute('height'));
  await page.evaluate(() => {
    location.hash = '#cubics/complex';
  });
  await expect(metric).toHaveText('42');
  await expect.poll(async () => Number(await bar.getAttribute('height'))).toBeCloseTo(100, 1);
  expect(initialBar).toBeLessThan(100);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => {
    location.hash = '#cubics/just-right';
  });
  await expect(metric).toHaveText('8');
  await expect
    .poll(async () => Number(await bar.getAttribute('height')))
    .toBeCloseTo((35993 / 160990) * 100, 1);
});

test('action and path charts do not overlap at narrow and wide sizes', async ({ page }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/#cubics/simple');
    const charts = page.locator('.fit-charts canvas');
    await expect(charts).toHaveCount(3);
    const boxes = await Promise.all((await charts.all()).map((chart) => chart.boundingBox()));
    expect(boxes.every((box) => box && box.width > 0 && box.height > 0)).toBe(true);
    expect(boxes[2].y).toBeGreaterThanOrEqual(Math.max(boxes[0].y + boxes[0].height, boxes[1].y + boxes[1].height));
  }
});
