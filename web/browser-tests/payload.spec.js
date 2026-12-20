import { test, expect } from '@playwright/test';

test('payload selection follows story playback and can be explored manually', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('/#action-representation/polynomials');
  await expect(page.getByRole('heading', { name: 'What Makes a Good Representation?' })).toBeVisible();
  const explanation = page.locator('.action-representation-prose details');
  await explanation.locator('summary').click();
  await expect(explanation.getByText(/Each stored number is a 32-bit float/)).toBeVisible();
  await explanation.locator('summary').click();
  const panel = page.locator('.payload-plot aside');
  const payload = page.locator('.payload-scrubber output');
  await expect(panel).toContainText('2.47 cm');
  await page.locator('.story-playback').click();
  await expect(payload).toContainText('16 bytes');
  await page.clock.fastForward(1800);
  await expect(payload).toContainText('24 bytes');
  await page.locator('.story-playback').click();
  await page.clock.fastForward(4000);
  await expect(payload).toContainText('24 bytes');
  await page.locator('.story-playback').click();
  await page.clock.fastForward(5100);
  await expect(payload).toContainText('168 bytes');
  await page.clock.fastForward(6000);
  await expect(payload).toContainText('32 bytes');
  await expect(panel.locator('p bdi:last-child')).toHaveCount(4);
  await expect(panel).toContainText('7.02 cm');
  await expect(panel).toContainText('1.38 cm');
  await page.getByRole('slider').press('End');
  await expect(payload).toContainText('400 bytes');
  const jerkValues = await panel.locator('p bdi:last-child').allTextContents();
  expect(new Set(jerkValues.slice(0, 3)).size).toBe(1);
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
  await expect(payload).toContainText('16 bytes');
  await page.getByRole('slider').press('ArrowRight');
  await expect(payload).toContainText('24 bytes');
  await page.getByRole('button', { name: /^40 bytes/ }).click();
  await expect(payload).toContainText('40 bytes');
  await page.locator('.story-next').click();
  await expect(page.locator('.fit-scene')).toBeVisible();
});

test('all position errors use the same unit at each payload', async ({ page }) => {
  await page.goto('/#action-representation/polynomials');
  const slider = page.getByRole('slider');
  const errors = page.locator('.payload-plot aside p bdi:first-child');
  const max = Number(await slider.getAttribute('aria-valuemax'));
  const observedUnits = new Set();
  await slider.press('Home');
  for (let i = 0; i <= max; i++) {
    const values = await errors.allTextContents();
    const units = values.map((value) => value.trim().split(' ').at(-1));
    expect(new Set(units).size).toBe(1);
    observedUnits.add(units[0]);
    if (i < max) await slider.press('ArrowRight');
  }
  expect(observedUnits.size).toBeGreaterThan(1);
});

test('payload and dictionary sliders share the same thumb and tick styling', async ({ page }) => {
  const thumbStyle = (slider) =>
    slider.evaluate((thumb) => {
      const style = getComputedStyle(thumb);
      return [
        style.backgroundColor,
        style.borderColor,
        style.borderRadius,
        style.width,
        style.height,
      ];
    });
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/#action-representation/polynomials');
    const payload = page.getByRole('slider', { name: 'Payload' });
    await expect(payload).toHaveAttribute('aria-valuetext', '32 bytes');
    await expect(page.locator('.payload-scrubber').getByTestId('slider-mark')).toHaveCount(
      Number(await payload.getAttribute('aria-valuemax')) + 1,
    );
    const style = await thumbStyle(payload);
    await page.goto('/#planning');
    const dictionary = page.getByRole('slider', { name: 'Dictionary size' });
    await expect(dictionary).toBeVisible();
    expect(await thumbStyle(dictionary)).toEqual(style);
  }
});

for (const colorScheme of ['light', 'dark']) {
  test(`payload curves use compressed axes in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#action-representation/polynomials');
    const panels = page
      .locator('.payload-plot > svg > g')
      .filter({ has: page.locator('.plot-title') });
    const error = panels.nth(0);
    const jerk = panels.nth(1);
    await expect(error.locator('g[transform] > text')).toHaveText([
      '1 m',
      '10 cm',
      '1 cm',
      '1 mm',
      '0.1 mm',
      '0',
    ]);
    await expect(jerk.locator('g[transform] > text')).toHaveText([
      '0',
      '0.2',
      '0.4',
      '0.6',
      '0.8',
      '1',
      '20',
    ]);
    const tickPositions = (panel) =>
      panel
        .locator('g[transform]')
        .evaluateAll((ticks) => ticks.map((tick) => tick.transform.baseVal.getItem(0).matrix.f));
    const errorY = await tickPositions(error);
    const jerkY = await tickPositions(jerk);
    expect(errorY[5] - errorY[4]).toBeCloseTo(errorY[4] - errorY[3], 3);
    for (let i = 1; i < jerkY.length - 1; i++) {
      expect(jerkY[i] - jerkY[i + 1]).toBeCloseTo(jerkY[0] - jerkY[1], 3);
    }
    const zero = Number(await error.locator('g.positions circle').last().getAttribute('cy'));
    expect(zero).toBeCloseTo(errorY[5], 3);
    const peak = Number(await jerk.locator('g.positions circle').nth(1).getAttribute('cy'));
    expect(peak).toBeLessThan(jerkY[6]);
    expect(peak).toBeGreaterThan(Number(await jerk.locator('.plot-title').getAttribute('y')) + 15);
    await expect(page.locator('.payload-plot clipPath')).toHaveCount(0);
    await expect(page.locator('.payload-plot aside .positions')).toContainText('24.95 m/s³');
  });
}

test('payload charts and notes stay in place as the slider moves', async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/#action-representation/polynomials');
    const slider = page.getByRole('slider');
    const elements = page.locator('.payload-plot > svg, .payload-plot aside, .payload-scrubber');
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
