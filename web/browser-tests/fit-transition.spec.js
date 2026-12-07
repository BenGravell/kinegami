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
    .toBeCloseTo((143082 / 160990) * 100, 1);
});
