import { test, expect } from '@playwright/test';

test('payload selection follows story playback and can be explored manually', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('/#action-representation/polynomials');
  await expect(page.getByText('What makes a good representation?', { exact: true })).toBeVisible();
  const panel = page.locator('.payload-plot aside');
  await expect(panel).toContainText('2.47 cm');
  await page.locator('.story-playback').click();
  await expect(panel).toContainText('16 bytes');
  await page.clock.fastForward(1800);
  await expect(panel).toContainText('24 bytes');
  await page.locator('.story-playback').click();
  await page.clock.fastForward(4000);
  await expect(panel).toContainText('24 bytes');
  await page.locator('.story-playback').click();
  await page.clock.fastForward(5100);
  await expect(panel).toContainText('168 bytes');
  await expect(panel).toContainText('Degree 20');
  await expect(page.locator('.payload-squares i')).toHaveCount(42);
  await page.clock.fastForward(6000);
  await expect(panel).toContainText('32 bytes');
  await expect(panel.locator('p bdi:last-child')).toHaveCount(4);
  await expect(page.locator('.payload-squares i')).toHaveCount(8);
  await expect(panel).toContainText('4 pairs · Cubic');
  await expect(panel).toContainText('5 positions · Quintic');
  await expect(panel).toContainText('7.02 cm');
  await expect(panel).toContainText('1.38 cm');
  await page.getByRole('slider').press('End');
  await expect(panel).toContainText('400 bytes');
  const jerkValues = await panel.locator('p bdi:last-child').allTextContents();
  expect(new Set(jerkValues.slice(0, 3)).size).toBe(1);
  await expect(panel).toContainText('51 positions');
  await expect(page.locator('.payload-squares i')).toHaveCount(100);
  const xy = page.locator('.payload-plot svg g.positions').first();
  const endpoint = await xy
    .locator('circle')
    .last()
    .evaluate((dot) => [dot.cx.baseVal.value, dot.cy.baseVal.value]);
  expect(
    await xy.locator('polyline').evaluate((line) => {
      const last = line.points.getItem(line.points.numberOfItems - 1);
      return [last.x, last.y];
    }),
  ).toEqual(endpoint);
  await page.getByRole('button', { name: /^16 bytes/ }).click();
  await expect(panel).toContainText('2 pairs · Linear');
  await page.getByRole('slider').press('ArrowRight');
  await expect(panel).toContainText('3 pairs · Quadratic');
  await page.getByRole('button', { name: /^40 bytes/ }).click();
  await expect(panel).toContainText('5 pairs · Quartic');
  await page.locator('.story-next').click();
  await expect(page.locator('.fit-scene')).toBeVisible();
});
