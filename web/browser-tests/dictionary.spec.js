import { test, expect } from '@playwright/test';

test('the learned dictionary responds to speed and lateral displacement', async ({ page }) => {
  await page.goto('/#dictionary');
  const panel = page.locator('.primitive-panel');
  const paths = panel.locator('.bank-plot polyline');
  await expect(paths).toHaveCount(36);
  await expect(panel.locator('.timing-plot figure')).toHaveCount(3);
  const speed = page.getByRole('slider', { name: 'Initial speed' });
  await speed.press('Home');
  await expect(paths).toHaveCount(9);
  await speed.press('End');
  await expect(paths).toHaveCount(36);
  const lane = page.getByRole('slider', { name: 'Lateral displacement' });
  await lane.press('ArrowLeft');
  await expect(paths).toHaveCount(12);
  await expect(panel.locator('.timing-plot')).toHaveCount(0);
  await lane.press('Home');
  await expect(paths).toHaveCount(36);
  await expect(panel.locator('.timing-plot figure')).toHaveCount(3);
  await expect(page.getByRole('link', { name: /Download/ })).toHaveCount(0);
});

test('coverage shows the held-out matches by maneuver and responds to the tolerance', async ({
  page,
}) => {
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/#dictionary');
    await page.getByRole('link', { name: 'See coverage' }).click();
    await expect(page).toHaveURL(/#dictionary\/coverage$/);
    await expect(page.locator('.story-next')).toHaveAttribute('href', '#journey');
    const chart = page.locator('.dictionary-coverage');
    await expect(chart.locator('figcaption').getByRole('status')).toHaveText('92.7%');
    await expect(chart).toContainText('82,492 of 88,891');
    await expect(chart).toContainText('1,135 of 1,339');
    await expect(chart.locator('polyline')).toHaveCount(2);
    const slider = page.getByRole('slider', { name: 'Maximum position error' });
    await expect(slider).toBeInViewport();
    await slider.press('Home');
    await expect(chart.locator('figcaption').getByRole('status')).toHaveText('0.0%');
    await slider.press('End');
    await expect(chart.locator('figcaption').getByRole('status')).toHaveText('99.9%');
    await page.locator('.story-previous').click();
    await expect(page).toHaveURL(/#dictionary$/);
    await expect(page.locator('.primitive-panel')).toBeVisible();
    await page.locator('.story-next').click();
    await expect(chart).toBeVisible();
  }
});
