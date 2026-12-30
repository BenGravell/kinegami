import { test, expect } from '@playwright/test';

test('fit metrics align with their distributions for samples and polynomials', async ({ page }) => {
  for (const viewport of [
    { width: 390, height: 800 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      for (const route of ['#trajectory/samples', '#trajectory/cubic']) {
        await page.goto(`/${route}`);
        const scene = page.locator('.fit-scene');
        await expect(scene.locator('.fit-charts figcaption')).toHaveText([
          'Acceleration (m/s²)',
          'Curvature (m⁻¹)',
          'Path',
        ]);
        const metrics = scene.locator('.fit-metrics section');
        const distributions = scene.locator('.fit-distribution');
        await expect(metrics).toHaveCount(3);
        await expect(distributions).toHaveCount(2);
        await expect(scene.locator('.fit-jerk dd')).toContainText('m/s³');
        for (let index = 0; index < 2; index++) {
          const metric = await metrics.nth(index + 1).boundingBox();
          const histogram = await distributions.nth(index).boundingBox();
          expect(metric.x).toBeCloseTo(histogram.x, 0);
          expect(metric.width).toBeCloseTo(histogram.width, 0);
          expect(metric.y + metric.height).toBeLessThanOrEqual(histogram.y);
          await expect(distributions.nth(index).locator('rect')).toHaveCount(8);
        }
      }
    }
  }
});
