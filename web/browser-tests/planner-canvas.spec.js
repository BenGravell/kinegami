import { test, expect } from '@playwright/test';

test('planner layers repaint independently while paused and after resizing', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/#highway');
  const canvas = page.locator('.highway-figure canvas');
  await expect(canvas).toBeVisible();
  const play = page.locator('.story-playback');
  await play.click();
  const distance = page.locator('.highway-kpi-copy strong').last();
  await expect(distance).not.toHaveText('0 m');
  await play.click();
  const paused = await distance.textContent();
  const image = () => canvas.evaluate((surface) => surface.toDataURL());
  const original = await image();
  for (const name of ['Grid', 'Ego', 'Planned trajectory', 'Candidate trajectories', 'Road']) {
    const toggle = page
      .locator('.highway-visibility-desktop')
      .getByRole('button', { name, exact: true });
    await toggle.click();
    expect((await image()) !== original, name).toBe(true);
    await toggle.click();
    expect((await image()) === original, name).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      canvas.evaluate(
        (surface) => surface.width === Math.round(surface.clientWidth * devicePixelRatio),
      ),
    )
    .toBe(true);
  await expect(distance).toHaveText(paused);
  await page.locator('.highway-visibility-trigger').click();
  await expect(page.locator('.highway-visibility-drawer')).toBeVisible();
  await page
    .locator('.highway-visibility-drawer')
    .getByRole('button', { name: 'Grid', exact: true })
    .click();
  await play.click();
  await expect(distance).not.toHaveText(paused);
});
