import { test, expect } from '@playwright/test';

test('Kinematics keeps the instrument surface and ink across system preferences', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/#car-drive');
  const card = page.locator('.car-equations:visible');
  for (const colorScheme of ['dark', 'light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light only');
    await expect(card).toHaveCSS('color-scheme', 'light only');
    const surface = await page
      .locator('.drive-action .drive-instrument')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    const ink = await page.locator('#chapter-title').evaluate((el) => getComputedStyle(el).color);
    await expect(card.locator('.car-rate')).toHaveCount(4);
    await expect(card.locator('.car-rate').first()).toHaveCSS('background-color', surface);
    await expect(card.getByRole('heading')).toHaveCSS('color', ink);
    await expect(card.locator('math').first()).toHaveCSS('color', ink);
  }

  // Chromium's automatic darkening is independent of the OS preference.
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => document.fonts.ready);
  const heading = card.getByRole('heading');
  const lightHeading = await heading.screenshot();
  await cdp.send('Emulation.setAutoDarkModeOverride', { enabled: true });
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light only');
  await expect(card).toHaveCSS('color-scheme', 'light only');
  expect(await heading.screenshot()).toEqual(lightHeading);
});

test('move through four representations to storage and Finding Lagom', async ({ page }) => {
  for (const [width, height] of [
    [320, 568],
    [390, 800],
    [800, 400],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto('/#car-drive');
    await expect(page.getByRole('heading', { name: 'What Makes a Car Drive?' })).toBeVisible();
    await expect(page.locator('.drive-road')).toBeVisible();
    await page.locator('.story-next').click();
    await expect(page).toHaveURL(/#action-representation$/);
    await expect(page.getByRole('heading', { name: 'Representing a Trajectory' })).toBeVisible();
    const path = page.locator('.fit-scene .fit-position canvas.fit-plot');
    await expect(path).toBeInViewport({ ratio: 0.99 });
    const ink = await path.evaluate((canvas) => getComputedStyle(canvas).color);
    const demo = page.locator('.fit-scene');
    await expect(demo.locator('canvas')).toHaveCount(3);
    await expect(demo.locator('.fit-metrics dd').nth(0)).toHaveText('32 bytes');
    await expect(demo.locator('.fit-error dd')).toHaveText('7.02 cm');
    await expect(demo.locator('.fit-jerk dd')).toContainText('m/s³');
    await expect(demo.locator('.fit-distribution rect')).toHaveCount(16);
    const bits = demo.locator('.fit-payload rect');
    const payloadPattern = async () => {
      await expect(bits).toHaveCount(256);
      return bits.evaluateAll((cells) => cells.map((cell) => cell.dataset.bit).join(''));
    };
    const patterns = [await payloadPattern()];
    for (const chart of await demo.locator('.fit-histogram svg').all()) {
      await expect(chart).toBeInViewport();
    }
    const [acceleration, curvature, map] = await demo
      .locator('canvas')
      .evaluateAll((plots) => plots.map((plot) => plot.getBoundingClientRect().toJSON()));
    expect(curvature.left).toBeGreaterThanOrEqual(acceleration.right);
    expect(map.top).toBeGreaterThanOrEqual(curvature.bottom);
    expect(map.height).toBeGreaterThan(50);
    await expect(page.getByRole('slider', { name: 'Time in seconds' })).toHaveCount(0);
    await page.locator('.story-next').click();
    await expect(page.locator('.fit-scene')).toContainText('1.38 cm');
    patterns.push(await payloadPattern());
    await expect(path).toHaveCSS('color', ink);
    await page.locator('.story-next').click();
    await expect(page).toHaveURL(/\/actionSamples$/);
    await expect(path).toHaveCSS('color', ink);
    await expect(path).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator('.fit-scene .fit-legend li')).toHaveText(['Recorded', 'Modeled']);
    await expect(demo.locator('.fit-metrics dd').first()).toHaveText('32 bytes');
    await expect(demo.locator('.fit-error dd')).toHaveText('9.59 cm');
    patterns.push(await payloadPattern());
    await page.locator('.story-next').click();
    await expect(page.locator('.fit-scene')).toContainText('2.47 cm');
    patterns.push(await payloadPattern());
    expect(new Set(patterns).size).toBe(4);
    await expect(path).toHaveCSS('color', ink);
    await page.locator('.story-next').click();
    await expect(page).toHaveURL(/#good-representation(?:\/polynomials)?$/);
    const plot = page.locator('.payload-plot');
    await expect(plot.locator('.plot-title')).toHaveText([
      'Mean position error across all windows',
      'Mean RMS jerk across all windows (m/s³)',
      'Payload size (bytes)',
    ]);
    await expect(page.locator('.payload-scrubber output')).toHaveText('32 bytes');
    await expect(plot.locator('.payload-focus')).toHaveCount(8);
    const jerk = plot.locator('aside .polynomial bdi').last();
    await expect(jerk).toHaveText(/m\/s³$/);
    const cubicJerk = await jerk.textContent();
    const markers = plot.locator('.payload-focus');
    const checkSharedAxis = async () => {
      const xs = await markers.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('cx')));
      expect(new Set(xs).size).toBe(1);
    };
    await checkSharedAxis();
    await expect(plot.locator('aside .xyPolynomial')).toContainText('1.38 cm');
    await expect(plot.locator('aside .sampled')).toContainText('Action samples');
    await expect(plot.locator('aside .sampled')).toContainText('9.59 cm');
    await expect(plot.locator('aside .polynomial')).toBeInViewport();
    await page.getByRole('slider').press('Home');
    await expect(jerk).not.toHaveText(cubicJerk);
    await checkSharedAxis();
    await expect(plot.locator('aside .polynomial')).toContainText('22.26 cm');
    await page.locator('.sampling-explanation summary').click();
    await expect(page.locator('.sampling-explanation')).toContainText('IEEE 754 binary32');
    await expect(page.locator('.sampling-explanation summary')).toBeInViewport();
    await page.locator('.sampling-explanation summary').click();
    await page.locator('.story-next').click();
    await expect(page).toHaveURL(/#cubics$/);
    await expect(page.locator('.fit-scene')).toBeVisible();
    await expect(page.locator('.fit-position canvas')).toHaveCSS('color', ink);
    await page.locator('.story-previous').click();
    await expect(page).toHaveURL(/#good-representation(?:\/polynomials)?$/);
    await expect(plot.locator('aside')).toContainText('2.47 cm');
  }
});

test('playback pauses and comparison pages wait for manual navigation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('/#car-drive');
  await expect(page.locator('.story-phase-meter')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.clock.fastForward(2500);
  await page.locator('.story-playback').click();
  await page.clock.fastForward(25000);
  await expect(page).toHaveURL(/#car-drive$/);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await page.locator('.story-playback').click();
  await page.clock.fastForward(22000);
  await expect(page).toHaveURL(/#car-drive$/);
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.locator('.story-next').click();
  await expect(page).toHaveURL(/#action-representation$/);
  await expect(page.locator('.fit-scene')).toBeVisible();
  await expect(page.locator('.story-playback')).toBeDisabled();
  await page.clock.fastForward(25000);
  await expect(page).toHaveURL(/#action-representation$/);
  await page.locator('.story-next').click();
  await expect(page).toHaveURL(/\/xyPolynomial$/);
  await page.clock.fastForward(5700);
  await expect(page).toHaveURL(/\/xyPolynomial$/);
  await page.locator('.story-next').click();
  await expect(page).toHaveURL(/\/actionSamples$/);
  await page.clock.fastForward(900);
  await expect(page.locator('.fit-scene')).toContainText('9.59 cm');
  await page.clock.fastForward(5700);
  await expect(page).toHaveURL(/\/actionSamples$/);
  await page.locator('.story-next').click();
  await expect(page).toHaveURL(/\/maneuver$/);
  await expect(page.locator('.fit-scene')).toBeVisible();
  await page.clock.fastForward(5700);
  await expect(page).toHaveURL(/\/maneuver$/);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await page.locator('.story-next').click();
  await expect(page).toHaveURL(/#good-representation$/);
  await expect(page.locator('.payload-plot')).toBeVisible();
  await page.locator('.story-next').click();
  await expect(page).toHaveURL(/#cubics$/);
  await expect(page.locator('.fit-scene')).toBeVisible();
  await expect(page.locator('.story-playback')).toBeDisabled();
  await page.clock.fastForward(25000);
  await expect(page).toHaveURL(/#cubics$/);
  await page.locator('.story-next').click();
  await expect(page).toHaveURL(/#cubics\/complex$/);
  await page.clock.fastForward(5700);
  await expect(page).toHaveURL(/#cubics\/complex$/);
  await page.locator('.story-next').click();
  await expect(page).toHaveURL(/#cubics\/just-right$/);
});

test('detail pages roll metrics and morph all three plots together', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.goto('/#action-representation/representations');
  const metric = page.locator('.fit-scene .fit-error dd');
  await expect(metric).toHaveText('7.02 cm');
  const snapshot = () =>
    page.locator('.fit-scene canvas').evaluateAll((plots) => plots.map((plot) => plot.toDataURL()));
  const firstBar = page.locator('.fit-distribution rect').first();
  const before = await snapshot();
  const start = Number(await firstBar.getAttribute('height'));
  await page.evaluate(() => {
    location.hash = '#action-representation/xyPolynomial';
  });
  await expect(page.locator('.fit-scene')).toHaveAttribute('data-scene', 'xyPolynomial');
  await page.clock.runFor(240);
  const mid = await snapshot();
  const error = parseFloat(await metric.innerText());
  expect(error).toBeGreaterThan(1.38);
  expect(error).toBeLessThan(7.02);
  const height = Number(await firstBar.getAttribute('height'));
  expect(height).toBeGreaterThan(start);
  expect(height).toBeLessThan(100);
  await page.clock.runFor(650);
  await expect(metric).toHaveText('1.38 cm');
  const after = await snapshot();
  for (let i = 0; i < 3; i++) {
    expect(mid[i] !== before[i] && mid[i] !== after[i]).toBe(true);
  }
  await page.evaluate(() => {
    location.hash = '#action-representation/actionSamples';
  });
  await expect(page.locator('.fit-scene')).toHaveAttribute('data-scene', 'actionSamples');
  await page.clock.runFor(200);
  await page.evaluate(() => {
    location.hash = '#action-representation/maneuver';
  });
  await expect(page.locator('.fit-scene')).toHaveAttribute('data-scene', 'maneuver');
  await page.clock.runFor(900);
  await expect(metric).toHaveText('2.47 cm');
});
