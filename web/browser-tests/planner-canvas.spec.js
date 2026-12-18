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
  for (const name of [
    'Grid',
    'Ego',
    'Planned trajectory',
    'Candidate trajectories',
    'Road',
    'Lane markings',
    'Route guide',
  ]) {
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
  const mission = page.locator('.highway-figure .mission');
  await expect(mission).toBeVisible();
  await page.locator('.highway-visibility-trigger').click();
  await expect(page.locator('.highway-visibility-drawer')).toBeVisible();
  await expect(mission).toBeHidden();
  await expect(canvas).toBeVisible();
  await page
    .locator('.highway-visibility-drawer')
    .getByRole('button', { name: 'Grid', exact: true })
    .click();
  await page.getByRole('button', { name: 'Close scene visibility' }).click();
  await expect(mission).toBeVisible();
  await play.click();
  await expect(distance).not.toHaveText(paused);
});

test('single mission map follows the car and supports jumping between legs', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/#highway');
  const map = page.getByRole('navigation', { name: 'Davis mission' });
  const marker = map.locator('circle');
  await expect(marker).toBeVisible();
  await expect(map.getByText('© OpenStreetMap contributors')).toHaveCount(0);
  await page.getByRole('button', { name: 'About the planner' }).click();
  await page.getByRole('button', { name: 'About the map' }).click();
  await expect(page.getByRole('link', { name: '© OpenStreetMap contributors' })).toBeVisible();
  await page.keyboard.press('Escape');
  const start = await marker.getAttribute('cx');
  await expect(map.getByRole('combobox')).toHaveCount(1);
  await expect(map.getByLabel('Mission route')).toHaveCount(0);
  const skip = map.getByRole('button', { name: 'Next leg' });
  const limit = page.locator('.highway-limit-callout');
  const tick = page.locator('.highway-limit-mark');
  await expect(limit).toHaveText('Limit 20 m/s');
  await expect(tick).toBeVisible();
  const freewayAngle = await tick.getAttribute('transform');
  await skip.click();
  await expect(limit).toHaveText('Limit 14 m/s');
  await expect(tick).not.toHaveAttribute('transform', freewayAngle);
  await skip.click();
  await skip.click();
  await expect(map.locator('strong')).toHaveText('E Street');
  await expect(marker).not.toHaveAttribute('cx', start);
  await page.setViewportSize({ width: 390, height: 844 });
  const jump = map.getByLabel('Jump to leg');
  await expect(skip.locator('svg')).toBeVisible();
  await jump.selectOption({ label: '10. Freeway return' });
  await expect(limit).toBeVisible();
  await expect(tick).toBeVisible();
  await expect(map.getByText('Right lane · 0 passes')).toBeVisible();
  await expect(map.getByRole('button', { name: 'Replay' })).toBeVisible();
  const box = await map.boundingBox();
  const view = await page.locator('.highway-figure').boundingBox();
  expect(box.x + box.width).toBeLessThan(view.x + view.width / 2);
  expect(box.y + box.height).toBeLessThanOrEqual(view.y + view.height);
});

test('map and mission controls can be hidden separately and restored on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 760 });
  await page.goto('/#highway');
  const panel = page.locator('.highway-visibility-desktop');
  const toggle = (name) => panel.getByRole('button', { name, exact: true }).click();
  const map = page.locator('.mission > svg');
  const controls = page.getByLabel('Jump to leg');
  await expect(map).toBeVisible();
  await toggle('Map labels');
  await expect(map.locator('text')).toHaveCount(0);
  await expect(map.locator('circle')).toBeVisible();
  await toggle('Minimap');
  await expect(map).toBeHidden();
  await expect(controls).toBeVisible();
  await toggle('Mission controls');
  await expect(page.locator('.mission')).toBeHidden();
  await page.setViewportSize({ width: 390, height: 720 });
  await page.locator('.highway-visibility-trigger').click();
  const drawer = page.locator('.highway-visibility-drawer');
  for (const name of ['Minimap', 'Map labels', 'Mission controls'])
    await drawer.getByRole('button', { name, exact: true }).click();
  await drawer.getByRole('button', { name: 'Close scene visibility' }).click();
  await expect(map.locator('text').first()).toBeVisible();
  await expect(controls).toBeVisible();
});
