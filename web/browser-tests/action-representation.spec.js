import { test, expect } from '@playwright/test';

test('move through four representations to storage and Finding Lagom', async ({ page }) => {
  for (const [width, height] of [
    [320, 568],
    [390, 800],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto('/#action-representation');
    const path = page.locator('.trajectory-demo canvas.fit-plot');
    await expect(path).toBeInViewport({ ratio: 0.99 });
    const ink = await path.evaluate((canvas) => getComputedStyle(canvas).color);
    await expect(page.locator('.trajectory-demo')).toContainText('9.76 cm');
    const time = page.getByRole('slider', { name: 'Time in seconds' });
    await expect(time).toBeInViewport();
    await time.press('End');
    await expect(page.locator('.trajectory-demo output')).toContainText('Gap 0.00 cm');
    await page.locator('.story-next').click();
    await expect(page.locator('.trajectory-demo')).toContainText('3.49 cm');
    await expect(path).toHaveCSS('color', ink);
    await page.locator('.story-next').click();
    await expect(page.locator('.drive-road')).toBeVisible();
    await page.locator('.story-next').click();
    await expect(page).toHaveURL(/\/actionSamples$/);
    await expect(path).toHaveCSS('color', ink);
    await expect(path).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator('.trajectory-demo figcaption')).toContainText('Action samples');
    await expect(page.locator('.trajectory-demo')).toContainText(
      '4 action pairs · 48 bytes · Mean error 83.59 cm',
    );
    await expect(time).toBeInViewport();
    await time.press('End');
    await expect(page.locator('.trajectory-demo output')).toContainText('Time 5.0 s');
    await page.locator('.story-next').click();
    await expect(time).toBeInViewport();
    await expect(page.locator('.trajectory-demo')).toContainText('2.51 cm');
    await expect(path).toHaveCSS('color', ink);
    await time.press('Home');
    await expect(page.locator('.trajectory-demo output')).toContainText('Time 0.0 s · Gap 0.00 cm');
    await time.press('End');
    await expect(page.locator('.trajectory-demo output')).toContainText('Time 5.0 s');
    await page.locator('.story-next').click();
    await expect(page).toHaveURL(/action-representation\/polynomials$/);
    const plot = page.locator('.payload-plot');
    await expect(plot.locator('.plot-title')).toHaveText([
      'Mean position error',
      'Payload size (bytes)',
    ]);
    await expect(plot.locator('aside')).toContainText('48 bytes');
    await expect(plot.locator('.payload-focus')).toHaveCount(4);
    await expect(plot.locator('aside .xyPolynomial')).toContainText('9.94 mm');
    await expect(plot.locator('aside .sampled')).toContainText('Action samples');
    await expect(plot.locator('aside .sampled')).toContainText('83.59 cm');
    await expect(plot.locator('aside .polynomial')).toBeInViewport();
    await expect(plot.locator('aside .xyPolynomial')).toContainText('✓');
    await page.getByRole('slider').press('Home');
    await expect(plot.locator('aside .polynomial')).toContainText('Unavailable');
    await expect(plot.locator('aside .xyPolynomial')).toContainText('✓');
    await page.locator('.sampling-figure summary').click();
    await expect(page.locator('.sampling-figure details')).toContainText('IEEE 754 binary32');
    await expect(page.locator('.sampling-figure summary')).toBeInViewport();
    await page.locator('.sampling-figure summary').click();
    await page.locator('.story-next').click();
    await expect(page).toHaveURL(/#cubics$/);
    await expect(page.locator('.fit-scene')).toBeVisible();
    await expect(page.locator('.fit-position canvas')).toHaveCSS('color', ink);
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
  await page.clock.fastForward(11000);
  await expect(page).toHaveURL(/\/xyPolynomial$/);
  await expect(page.locator('.trajectory-demo')).toBeVisible();
  await page.clock.fastForward(12500);
  await expect(page.locator('.drive-road')).toBeVisible();
  await page.clock.fastForward(24500);
  await expect(page).toHaveURL(/\/actionSamples$/);
  await expect(page.locator('.trajectory-demo')).toContainText('83.59 cm');
  await page.clock.fastForward(15500);
  await expect(page).toHaveURL(/\/maneuver$/);
  await expect(page.locator('.trajectory-demo')).toBeVisible();
  await page.clock.fastForward(15500);
  await expect(page).toHaveURL(/\/polynomials$/);
  await expect(page.locator('.payload-plot')).toBeVisible();
  await page.clock.fastForward(12500);
  await expect(page.locator('.payload-plot aside')).toContainText('48 bytes');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});
