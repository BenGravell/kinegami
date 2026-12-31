import { test, expect } from '@playwright/test';

test('straight paths and both lane changes share the initial speed control', async ({ page }) => {
  await page.goto('/#dictionary');
  const panel = page.locator('.primitive-panel');
  const paths = panel.locator('.bank-plot polyline');
  await expect(paths).toHaveCount(84);
  await expect(paths.filter({ hasText: 'Straight' })).toHaveCount(12);
  await expect(paths.filter({ hasText: 'Left' })).toHaveCount(36);
  await expect(paths.filter({ hasText: 'Right' })).toHaveCount(36);
  await expect(panel.locator('.timing-plot')).toHaveCount(0);
  await expect(page.getByRole('slider', { name: 'Lateral displacement' })).toHaveCount(0);
  const speed = page.getByRole('slider', { name: 'Initial speed' });
  await speed.press('Home');
  await expect(paths).toHaveCount(26);
  await speed.press('End');
  await expect(paths).toHaveCount(84);
  await expect(page.getByRole('link', { name: /Download/ })).toHaveCount(0);
});

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
]) {
  test(`coverage responds to the tolerance at ${viewport.width} × ${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/#dictionary');
    await expect(page.locator('.bank-plot')).toBeInViewport();
    await expect(page.getByRole('slider', { name: 'Initial speed' })).toBeInViewport();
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
    await expect(page.locator('.bank-plot polyline')).toHaveCount(84);
  });
}
