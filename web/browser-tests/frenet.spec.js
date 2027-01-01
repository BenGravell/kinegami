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
  await choice(3, 'A').click();
  await expect(choice(2, 'A')).toHaveAttribute('aria-pressed', 'true');
  const afterStation = await paths();
  await choice(4, '2').press('Enter');
  await expect(choice(5, '2')).toHaveAttribute('aria-pressed', 'true');
  await expect(choice(3, 'A')).toHaveAttribute('aria-pressed', 'true');
  const afterSkew = await paths();
  for (let i = 0; i < 2; i++) {
    expect(initial[i]).not.toEqual(afterStation[i]);
    expect(afterStation[i]).not.toEqual(afterSkew[i]);
  }
  for (const [width, height] of [
    [1366, 768],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    const panel = page.locator('.story-evidence');
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    if (width === 1366)
      expect(await panel.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
  }
});
