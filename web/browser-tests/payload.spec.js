import { test, expect } from '@playwright/test';

test('payload selection follows story playback and can be explored manually', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('/#action-representation/polynomials');
  await expect(page.getByText(/With eight coefficients, cubic actions/)).toBeVisible();
  const panel = page.locator('.payload-plot aside');
  await expect(panel).toContainText('2.51 cm');
  await page.locator('.story-playback').click();
  await expect(panel).toContainText('32 bytes');
  await page.clock.fastForward(1800);
  await expect(panel).toContainText('40 bytes');
  await page.locator('.story-playback').click();
  await page.clock.fastForward(4000);
  await expect(panel).toContainText('40 bytes');
  await page.locator('.story-playback').click();
  await page.clock.fastForward(5100);
  await expect(panel).toContainText('184 bytes');
  await expect(panel).toContainText('Degree 20');
  await expect(page.locator('.payload-squares i')).toHaveCount(46);
  await page.clock.fastForward(6000);
  await expect(panel).toContainText('48 bytes');
  await expect(page.locator('.payload-squares i')).toHaveCount(12);
  await expect(page.locator('.payload-squares .initial-state')).toHaveCount(4);
  await expect(panel).toContainText('XY · 6 pairs · Quintic');
  await expect(panel).toContainText('Actions · 4 pairs · Cubic');
  await expect(panel).toContainText('3.40 cm');
  await page.getByRole('slider').press('End');
  await expect(panel).toContainText('408 bytes');
  await expect(panel).toContainText('51 pairs');
  await expect(page.locator('.payload-squares i')).toHaveCount(102);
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
  await expect(panel).toContainText('XY · 2 pairs · Linear');
  await page.getByRole('slider').press('ArrowRight');
  await expect(panel).toContainText('XY · 3 pairs · Quadratic');
  await page.getByRole('button', { name: /^40 bytes/ }).click();
  await expect(panel).toContainText('XY · 5 pairs · Quartic');
  await expect(panel).toContainText('Actions · 3 pairs · Quadratic');
  await page.locator('.story-next').click();
  await expect(page.locator('.fit-scene')).toBeVisible();
});
