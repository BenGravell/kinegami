import { test, expect } from '@playwright/test';

test('Frenet traces and parameter pairs control both projections', async ({ page }) => {
  await page.goto('/#frenet');
  const plots = page.locator('.frenet svg');
  await expect(plots).toHaveCount(6);
  await expect(page.locator('.story-previous')).toHaveAttribute('href', '#trajectory/quintic');
  await expect(page.locator('.story-next')).toHaveAttribute('href', '#dictionary');
  const paths = () =>
    plots.evaluateAll((nodes) =>
      nodes
        .slice(0, 2)
        .map((node) => node.querySelector('g[stroke-width="3"] path').getAttribute('d')),
    );
  const initial = await paths();
  const choice = (i, label) =>
    plots.nth(i).getByRole('button', { name: new RegExp('^' + label + ':') });
  await choice(3, 'E').click();
  await expect(choice(2, 'E')).toHaveAttribute('aria-pressed', 'true');
  const afterStation = await paths();
  await choice(4, '2').press('Enter');
  await expect(choice(4, '2')).toHaveCSS('outline-style', 'none');
  await expect(choice(4, '2').locator('circle').last()).toHaveAttribute('stroke', 'currentColor');
  await expect(choice(5, '2')).toHaveAttribute('aria-pressed', 'true');
  await expect(choice(3, 'E')).toHaveAttribute('aria-pressed', 'true');
  const afterSkew = await paths();
  for (let i = 0; i < 2; i++) {
    expect(initial[i]).not.toEqual(afterStation[i]);
    expect(afterStation[i]).not.toEqual(afterSkew[i]);
  }
});

test('all six plots fit above the controls without scrolling', async ({ page }) => {
  await page.goto('/#frenet');
  const plots = page.locator('.frenet svg');
  await expect(plots).toHaveCount(6);
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [
    [1920, 1080],
    [1366, 768],
    [1121, 768],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 568],
    [844, 390],
    [568, 320],
  ]) {
    await page.setViewportSize({ width, height });
    const panel = page.locator('.story-evidence');
    const controls = await page.locator('.story-actions').boundingBox();
    const bounds = await panel.boundingBox();
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(controls.y + 1);
    expect(
      await panel.evaluate(
        (el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth,
      ),
    ).toBe(true);
    for (const plot of await plots.all()) {
      await expect(plot).toBeInViewport({ ratio: 0.99 });
    }
    const station = page.locator('.story-prose').getByText('Station', { exact: true });
    if (await station.isVisible()) {
      await station.click();
      const explanation = page.locator('.story-frenet details[open] section');
      await expect(explanation).toBeInViewport({ ratio: 0.99 });
      await station.click();
    }
  }
});

test('both parameter grids support free points, edge drags and origin landmarks', async ({
  page,
}) => {
  await page.goto('/#frenet');
  const plots = page.locator('.frenet svg');
  await expect(plots).toHaveCount(6);
  for (const i of [3, 5]) {
    const grid = plots.nth(i);
    const readout = grid.locator('[aria-live]');
    const rect = await grid.locator('rect').boundingBox();
    const origin = grid.locator('[data-label="A"]');
    await origin.click();
    await expect(readout).toHaveText('0, 0');
    await expect(plots.nth(i - 1).locator('[data-label="A"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await origin.press('ArrowRight');
    await expect(readout).toHaveText('0.1, 0');
    await page.mouse.move(rect.x + rect.width * 0.25, rect.y + rect.height * 0.25);
    await page.mouse.down();
    await expect(grid.locator('[aria-pressed=true]')).toHaveCount(0);
    const pair = (await readout.textContent()).split(', ').map(Number);
    expect(pair[0]).toBeCloseTo(i === 3 ? -6 : -3, 0);
    expect(pair[1]).toBeCloseTo(i === 3 ? 3 : 0.35, 1);
    await page.mouse.move(rect.x + rect.width + 10, rect.y - 10, { steps: 5 });
    await page.mouse.up();
    await expect(readout).toHaveText(i === 3 ? '6, 6' : '6, 0.6');
    await expect(grid.getByRole('button')).toHaveCount(i === 3 ? 4 : 5);
    await grid.locator(i === 3 ? '[data-label="C"]' : '[data-label="1"]').click();
    await expect(readout).toHaveText(i === 3 ? '-5.722, -1.376' : '4, 0.46');
  }
});
