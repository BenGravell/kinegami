import { test, expect } from '@playwright/test';

test('the dictionary samples five lateral offsets at 10 m/s', async ({ page }) => {
  await page.goto('/#dictionary');
  const panel = page.locator('.primitive-panel');
  const paths = panel.locator('.bank-plot polyline');
  await expect(paths).toHaveCount(156);
  await expect(paths.filter({ hasText: 'Straight' })).toHaveCount(12);
  for (const direction of ['Left', 'Right']) {
    await expect(paths.filter({ hasText: `${direction}, 2 m lateral` })).toHaveCount(36);
    await expect(paths.filter({ hasText: `${direction}, 4 m lateral` })).toHaveCount(36);
  }
  await expect(panel.locator('.bank-plot figcaption')).toHaveCount(0);
  await expect(panel.locator('.bank-plot svg')).toHaveAccessibleName(/from 10 m\/s/);
  const grid = panel.locator('.bank-plot pattern');
  await expect(grid).toHaveAttribute('width', '2');
  await expect(grid).toHaveAttribute('height', '2');
  await expect(panel.locator('.timing-plot')).toHaveCount(0);
  await expect(page.getByRole('slider')).toHaveCount(0);
  const markers = panel.locator('.bank-motion path');
  await expect(markers).toHaveCount(156);
  await expect(markers.first()).toBeHidden();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(markers.first()).toBeVisible();
  await expect(markers.first()).toHaveAttribute('stroke', 'black');
  await expect(markers.first()).toHaveCSS('fill', 'rgb(236, 66, 1)');
  await expect(markers.first()).not.toHaveAttribute('transform', 'translate(0 0) rotate(0)');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: /Download models/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('trajectory-dictionaries.zip');
  expect(await file.failure()).toBeNull();
});

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 920, height: 600 },
  { width: 390, height: 844 },
  { width: 320, height: 568 },
  { width: 844, height: 390 },
]) {
  test(`coverage compares sizes at 2 m on ${viewport.width} × ${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/#dictionary');
    await expect(page.locator('.bank-plot')).toBeInViewport();
    await expect(page.locator('.story-next')).toHaveAttribute('href', '#journey');
    const chart = page.locator('.dictionary-coverage');
    await expect(chart).toContainText('2 m limit');
    await expect(chart).not.toContainText('12 station offsets × 3 lateral skews');
    await expect(chart).not.toContainText('83,627 of 90,230 windows');
    await expect(chart.locator('figcaption').getByRole('status')).toHaveText('92.7%');
    await expect(chart).toContainText('82,492 of 88,891');
    await expect(chart).toContainText('1,135 of 1,339');
    await expect(chart.locator('polyline')).toHaveCount(2);
    await expect(chart.locator('circle')).toHaveCount(16);
    await expect(chart.locator('circle title').first()).toHaveText('4×1 · Lane keeping 54.8%');
    await expect(chart.locator('circle title').last()).toHaveText('64×8 · Lane changes 97.5%');
    await expect(page.getByRole('slider')).toHaveCount(0);
    await expect(chart.getByRole('link', { name: /Download models/ })).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.bank-plot polyline')).toHaveCount(156);
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page
      .locator('.story, .story-contents, .story-intro, .story-evidence, .dictionary-coverage dl')
      .evaluateAll((elements) =>
        elements
          .filter(
            (element) =>
              element.scrollHeight > element.clientHeight + 1 ||
              element.scrollWidth > element.clientWidth + 1,
          )
          .map((element) => element.className || element.tagName),
      );
    expect(overflow).toEqual([]);
  });
}
