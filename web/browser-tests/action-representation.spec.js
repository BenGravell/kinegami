import { test, expect } from '@playwright/test';

test('move from the driving model to storage and Finding Lagom', async ({ page }) => {
  for (const [width, height] of [
    [320, 568],
    [390, 800],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto('/#action-representation');
    await expect(page.locator('.drive-road')).toBeVisible();
    await page.locator('.story-next').click();
    await expect(page).toHaveURL(/action-representation\/representations$/);
    const time = page.getByRole('slider', { name: 'Time in seconds' });
    await expect(time).toBeInViewport();
    await expect(page.locator('.trajectory-demo svg')).toContainText('(43.7, 2.2)');
    await time.press('End');
    await expect(page.locator('.trajectory-demo output')).toContainText('Gap 0.02 m');
    await time.press('Home');
    await expect(page.locator('.trajectory-demo output')).toContainText('Gap 0.00 m');
    await page.locator('.story-next').click();
    await expect(page).toHaveURL(/action-representation\/polynomials$/);
    const plot = page.locator('.payload-plot');
    await expect(plot.locator('.plot-title')).toHaveText([
      'Approximation error',
      'Payload size (bytes)',
    ]);
    await expect(plot.locator('aside')).toContainText('48 bytes');
    await expect(plot.locator('.payload-focus')).toBeVisible();
    await expect(
      plot.locator(width < 480 ? '.payload-mobile-leader' : '.payload-leader'),
    ).toBeVisible();
    await page.locator('.sampling-figure summary').click();
    await expect(page.locator('.sampling-figure details')).toContainText('IEEE 754 binary32');
    await expect(page.locator('.sampling-figure summary')).toBeInViewport();
    await page.locator('.sampling-figure summary').click();
    await page.locator('.story-next').click();
    await expect(page).toHaveURL(/#cubics$/);
    await expect(page.locator('.fit-scene')).toBeVisible();
    await page.locator('.story-previous').click();
    await expect(page).toHaveURL(/action-representation\/polynomials$/);
    await expect(plot.locator('aside')).toContainText('2.51 cm');
  }
});

test('chapter playback pauses, advances to storage and finishes on cubic', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('/#action-representation');
  await page.locator('.story-playback').click();
  await page.clock.fastForward(2500);
  await page.locator('.story-playback').click();
  await page.clock.fastForward(25000);
  await expect(page).toHaveURL(/#action-representation$/);
  await page.locator('.story-playback').click();
  await page.clock.fastForward(22000);
  await expect(page).toHaveURL(/\/representations$/);
  await expect(page.locator('.trajectory-demo')).toBeVisible();
  await page.clock.fastForward(15500);
  await expect(page).toHaveURL(/\/polynomials$/);
  await expect(page.locator('.payload-plot')).toBeVisible();
  await page.clock.fastForward(12500);
  await expect(page.locator('.payload-plot aside')).toContainText('48 bytes');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});
