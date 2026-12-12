import { test, expect } from '@playwright/test';

test('explore the same turn across three pages', async ({ page }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/#action-representation');
    const road = page.locator('.turn-road');
    const frame = await road.boundingBox();
    await expect(road.locator('circle')).toHaveCount(4);
    await page.getByRole('button', { name: 'Reveal two possible paths' }).click();
    await expect(road.locator('.turn-car')).toHaveCount(2);
    await page.getByRole('link', { name: 'Next', exact: true }).click();
    await page.getByRole('button', { name: 'Make the turn gentler' }).click();
    await expect(page.locator('.turn-profile').last()).toContainText('0.04');
    expect(await road.boundingBox()).toEqual(frame);
    await page.getByRole('link', { name: 'Next', exact: true }).click();
    await expect(page.locator('.turn-counts')).toContainText('8 numbers');
    await page.getByRole('slider').press('End');
    await expect(page.locator('.turn-counts')).toContainText('122 numbers');
    await expect(page.locator('.turn-counts')).toContainText('9 numbers');
    await expect(road.locator('circle')).toHaveCount(61);
    expect(await road.boundingBox()).toEqual(frame);
    await page.locator('summary').click();
    await expect(page.locator('.action-curvature')).toBeVisible();
    await page.getByRole('link', { name: 'Next', exact: true }).click();
    await expect(page).toHaveURL(/#cubics$/);
    await page.getByRole('link', { name: 'Previous', exact: true }).click();
    await expect(page).toHaveURL(/action-representation\/polynomials$/);
  }
});

test('chapter playback pauses, advances through the reveals and finishes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('/#action-representation');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.clock.fastForward(2500);
  await expect(page.locator('.turn-car')).toHaveCount(2);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.clock.fastForward(8000);
  await expect(page).toHaveURL(/#action-representation$/);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.clock.fastForward(8000);
  await expect(page).toHaveURL(/\/actions$/);
  await page.clock.fastForward(7500);
  await expect(page.getByRole('button', { name: 'Restore original turn' })).toBeVisible();
  await page.clock.fastForward(8000);
  await expect(page).toHaveURL(/\/polynomials$/);
  await page.clock.fastForward(9000);
  await expect(page.locator('.turn-counts')).toContainText('122 numbers');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});
