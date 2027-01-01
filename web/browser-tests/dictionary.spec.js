import { test, expect } from '@playwright/test';

test('the dictionary shows straight paths and left turns at 10 m/s', async ({ page }) => {
  await page.goto('/#dictionary');
  const panel = page.locator('.primitive-panel');
  const paths = panel.locator('.bank-plot polyline');
  await expect(paths).toHaveCount(84);
  await expect(paths.filter({ hasText: 'Straight' })).toHaveCount(12);
  await expect(paths.filter({ hasText: 'Left, 2 m lateral' })).toHaveCount(36);
  await expect(paths.filter({ hasText: 'Left, 4 m lateral' })).toHaveCount(36);
  await expect(panel.locator('.bank-plot figcaption')).toHaveCount(0);
  await expect(panel.locator('.bank-plot svg')).toHaveAccessibleName(/from 10 m\/s/);
  const grid = panel.locator('.bank-plot pattern');
  await expect(grid).toHaveAttribute('width', '2');
  await expect(grid).toHaveAttribute('height', '2');
  await expect(panel.locator('.timing-plot')).toHaveCount(0);
  await expect(page.getByRole('slider')).toHaveCount(1);
  const markers = panel.locator('.bank-motion path');
  await expect(markers).toHaveCount(84);
  await expect(markers.first()).toBeHidden();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(markers.first()).toBeVisible();
  await expect(markers.first()).toHaveCSS('stroke', 'none');
  await expect(markers.first()).toHaveCSS('fill', 'rgb(0, 0, 0)');
  await expect(markers.first()).not.toHaveAttribute('transform', 'translate(0 0) rotate(0)');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: /Download models/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('trajectory-dictionaries.zip');
  expect(await file.failure()).toBeNull();
});

test('dragging the scanline and using the keyboard change the dictionary together', async ({
  page,
}) => {
  await page.goto('/#dictionary');
  const slider = page.getByRole('slider', { name: 'Dictionary size' });
  const paths = page.locator('.bank-plot polyline');
  const scanline = slider.locator('line[stroke-width="2.5"]');
  const handle = slider.locator('rect');
  const start = await handle.boundingBox();
  const target = await slider.locator('circle').first().boundingBox();
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, start.y + start.height / 2);
  await page.mouse.up();
  await expect(slider).toHaveAttribute('aria-valuetext', '4 station offsets × 1 lateral skews');
  await expect(scanline).toHaveAttribute('x1', '58');
  await expect(paths).toHaveCount(12);
  await expect(page.locator('.dictionary-coverage')).toContainText('48,637 of 88,891');
  await slider.press('ArrowRight');
  await expect(paths).toHaveCount(40);
  await slider.press('End');
  await expect(scanline).toHaveAttribute('x1', '476');
  await expect(paths).toHaveCount(1088);
  await expect(page.locator('.bank-motion path')).toHaveCount(1088);
  await expect(page.locator('.dictionary-coverage')).toContainText('1,309 of 1,339');
  await slider.press('Home');
  await expect(paths).toHaveCount(12);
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
    await expect(chart).not.toContainText('82,902 of 90,230 windows');
    await expect(chart.locator('figcaption').getByRole('status')).toHaveText('91.9%');
    await expect(chart).toContainText('81,773 of 88,891');
    await expect(chart).toContainText('1,129 of 1,339');
    await expect(chart.locator('polyline')).toHaveCount(2);
    await expect(chart.locator('circle')).toHaveCount(16);
    await expect(chart.locator('circle title').first()).toHaveText('4×1 · Lane keeping 54.7%');
    await expect(chart.locator('circle title').last()).toHaveText('64×8 · Lane changes 97.8%');
    await expect(chart.getByRole('slider')).toHaveAttribute('aria-valuenow', '2');
    await expect(chart.getByRole('link', { name: /Download models/ })).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.bank-plot polyline')).toHaveCount(84);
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
