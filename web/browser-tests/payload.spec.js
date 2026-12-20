import { test, expect } from '@playwright/test';

test('payload selection follows story playback and can be explored manually', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('/#action-representation/polynomials');
  await expect(page.getByRole('heading', { name: 'What Makes a Good Representation?' })).toBeVisible();
  const explanation = page.locator('.action-representation-prose details');
  await explanation.locator('summary').click();
  await expect(explanation.getByText(/Each square represents one 32-bit float/)).toBeVisible();
  await explanation.locator('summary').click();
  const panel = page.locator('.payload-plot aside');
  await expect(panel).toContainText('2.47 cm');
  await page.locator('.story-playback').click();
  await expect(panel).toContainText('16 bytes');
  await page.clock.fastForward(1800);
  await expect(panel).toContainText('24 bytes');
  await page.locator('.story-playback').click();
  await page.clock.fastForward(4000);
  await expect(panel).toContainText('24 bytes');
  await page.locator('.story-playback').click();
  await page.clock.fastForward(5100);
  await expect(panel).toContainText('168 bytes');
  await expect(page.locator('.payload-squares i')).toHaveCount(42);
  await page.clock.fastForward(6000);
  await expect(panel).toContainText('32 bytes');
  await expect(panel.locator('p bdi:last-child')).toHaveCount(4);
  await expect(page.locator('.payload-squares i')).toHaveCount(8);
  await expect(panel).toContainText('7.02 cm');
  await expect(panel).toContainText('1.38 cm');
  await page.getByRole('slider').press('End');
  await expect(panel).toContainText('400 bytes');
  const jerkValues = await panel.locator('p bdi:last-child').allTextContents();
  expect(new Set(jerkValues.slice(0, 3)).size).toBe(1);
  await expect(page.locator('.payload-squares i')).toHaveCount(100);
  const xy = page.locator('.payload-plot svg g.positions').first();
  const endpoint = await xy
    .locator('circle')
    .last()
    .evaluate((dot) => [dot.cx.baseVal.value, dot.cy.baseVal.value]);
  expect(
    await xy.locator('polyline').evaluate((line) => {
      const last = line.points.getItem(line.points.numberOfItems - 1);
      return [last.x, last.y];
    }),
  ).toEqual(endpoint);
  await page.getByRole('button', { name: /^16 bytes/ }).click();
  await expect(panel).toContainText('16 bytes');
  await page.getByRole('slider').press('ArrowRight');
  await expect(panel).toContainText('24 bytes');
  await page.getByRole('button', { name: /^40 bytes/ }).click();
  await expect(panel).toContainText('40 bytes');
  await page.locator('.story-next').click();
  await expect(page.locator('.fit-scene')).toBeVisible();
});

test('payload charts and notes stay in place as the slider moves', async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/#action-representation/polynomials');
    const slider = page.getByRole('slider');
    const elements = page.locator('.payload-plot > svg, .payload-plot aside, .payload-scrubber');
    const widths = await page.locator('.payload-squares').evaluate((grid) => ({
      grid: grid.getBoundingClientRect().width,
      container: grid.parentElement.getBoundingClientRect().width,
    }));
    expect(widths.grid).toBeCloseTo(widths.container, 1);
    await slider.press('Home');
    const bounds = await elements.evaluateAll((nodes) =>
      nodes.map((node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return { x, y, width, height };
      }),
    );
    await slider.press('End');
    await expect(elements).toHaveCount(3);
    const rows = await page.locator('.payload-plot aside p').evaluateAll((nodes) =>
      nodes.map((node) => {
        const cells = [...node.querySelectorAll('.payload-method-label, bdi')].map((cell) => {
          const { x, y, right, bottom } = cell.getBoundingClientRect();
          return { x, y, right, bottom };
        });
        return { cells, right: node.getBoundingClientRect().right };
      }),
    );
    for (const { cells, right } of rows) {
      expect(cells[0].right).toBeLessThanOrEqual(cells[1].x);
      expect(cells[1].right).toBeLessThanOrEqual(cells[2].x);
      expect(cells[2].right).toBeLessThanOrEqual(right);
      expect(Math.max(...cells.map((cell) => cell.y))).toBeLessThan(
        Math.min(...cells.map((cell) => cell.bottom)),
      );
      expect(cells[1].right).toBeCloseTo(rows[0].cells[1].right, 1);
      expect(cells[2].right).toBeCloseTo(rows[0].cells[2].right, 1);
    }
    expect(
      await elements.evaluateAll((nodes) =>
        nodes.map((node) => {
          const { x, y, width, height } = node.getBoundingClientRect();
          return { x, y, width, height };
        }),
      ),
    ).toEqual(bounds);
  }
});
