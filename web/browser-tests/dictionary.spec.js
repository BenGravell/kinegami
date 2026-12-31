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
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: /Download models/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('trajectory-dictionaries.zip');
  expect(await file.failure()).toBeNull();
});

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
]) {
  test(`coverage compares sizes at 2 m on ${viewport.width} × ${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/#dictionary');
    await expect(page.locator('.bank-plot')).toBeInViewport();
    await expect(page.getByRole('slider', { name: 'Initial speed' })).toBeInViewport();
    await expect(page.locator('.story-next')).toHaveAttribute('href', '#journey');
    const chart = page.locator('.dictionary-coverage');
    await expect(chart).toContainText('2 m limit');
    await expect(chart).toContainText('12 station offsets × 3 lateral skews');
    await expect(chart.locator('figcaption').getByRole('status')).toHaveText('92.7%');
    await expect(chart).toContainText('82,492 of 88,891');
    await expect(chart).toContainText('1,135 of 1,339');
    await expect(chart.locator('polyline')).toHaveCount(2);
    await expect(chart.locator('circle')).toHaveCount(16);
    await expect(chart.locator('circle title').first()).toHaveText('4×1 · Lane keeping 54.8%');
    await expect(chart.locator('circle title').last()).toHaveText('64×8 · Lane changes 97.5%');
    await expect(page.getByRole('slider')).toHaveCount(1);
    await expect(chart.getByRole('link', { name: /Download models/ })).toBeInViewport();
    await expect(page.locator('.bank-plot polyline')).toHaveCount(84);
  });
}
