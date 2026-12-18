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

test('mission map follows the car and changes neighborhood routes', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/#highway');
  const map = page.getByRole('navigation', { name: 'Davis mission' });
  const marker = map.locator('circle');
  await expect(marker).toBeVisible();
  const start = await marker.getAttribute('cx');
  const route = map.locator('svg > polyline');
  const original = await route.getAttribute('points');
  await map.getByLabel('Mission route').selectOption('1');
  await expect(route).not.toHaveAttribute('points', original);
  const skip = map.getByRole('button', { name: 'Next leg' });
  for (let i = 0; i < 3; i++) await skip.click();
  await expect(map.locator('strong')).toHaveText('E Street');
  await expect(marker).not.toHaveAttribute('cx', start);
  await page.setViewportSize({ width: 390, height: 844 });
  const jump = map.getByLabel('Jump to leg');
  await jump.selectOption({ label: '16. Freeway return' });
  await expect(map.getByText('Right lane · 0 passes')).toBeVisible();
  await expect(map.getByRole('button', { name: 'Replay' })).toBeVisible();
  const box = await map.boundingBox();
  const view = await page.locator('.highway-figure').boundingBox();
  expect(box.x + box.width).toBeLessThan(view.x + view.width / 2);
  expect(box.y + box.height).toBeLessThanOrEqual(view.y + view.height);
});
