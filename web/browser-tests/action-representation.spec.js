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

test('move from position samples through the three fits in one chapter', async ({ page }) => {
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
    await expect(page).toHaveURL(/#trajectory\/samples$/);
    await expect(page.getByRole('heading', { name: 'Representing a Trajectory' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Position Samples: Lose-Lose' })).toBeVisible();
    const path = page.locator('.fit-scene .fit-position canvas.fit-plot');
    await expect(path).toBeInViewport({ ratio: 0.99 });
    const ink = await path.evaluate((canvas) => getComputedStyle(canvas).color);
    const demo = page.locator('.fit-scene');
    await expect(demo.locator('canvas')).toHaveCount(3);
    await expect(demo.locator('.fit-metrics dt').first()).toHaveText('Free positions');
    await expect(demo.locator('.fit-metrics dd').first()).toHaveText('4');
    await expect(demo.locator('.fit-error dd')).toHaveText('7.02 cm');
    await expect(demo.locator('.fit-jerk dd')).toContainText('m/s³');
    await expect(demo.locator('.fit-distribution rect')).toHaveCount(16);
    const points = demo.getByRole('region', { name: 'Stored sample points (m)' });
    await expect(points).toBeInViewport();
    await expect(points.getByRole('list', { name: 'Forward' }).locator('li')).toHaveText([
      '+11.72',
      '+22.20',
      '+33.23',
      '+43.70',
    ]);
    await expect(points.getByRole('list', { name: 'Lateral' }).locator('li')).toHaveText([
      '+0.04',
      '+0.77',
      '+1.79',
      '+2.17',
    ]);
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
    const errorHistogram = demo.locator('.fit-distribution').first();
    await expect(errorHistogram.locator('figcaption')).toHaveText('Mean position error (cm)');
    await expect(errorHistogram.locator('bdi')).toHaveText([
      '0',
      '1',
      '2',
      '5',
      '10',
      '20',
      '50',
      '100+',
    ]);
    await expect(errorHistogram.locator('rect title').first()).toHaveText(/^0 to 1: /);
    for (const [id, coefficients, error] of [
      ['cubic', 4, '7.46 cm'],
      ['degree-21', 40, '0.02 cm'],
      ['quintic', 8, '1.38 cm'],
    ]) {
      await page.locator('.story-next').click();
      await expect(page).toHaveURL(new RegExp(`#trajectory/${id}$`));
      await expect(page.getByRole('heading', { name: 'Representing a Trajectory' })).toBeVisible();
      await expect(demo.locator('.fit-coefficients li')).toHaveCount(coefficients);
      await expect(demo.locator('.fit-error dd')).toHaveText(error);
      await expect(path).toHaveCSS('color', ink);
    }
    await expect(page.getByText(/the same 8 numbers as the position samples/)).toBeVisible();
    await expect(page.locator('.story-next')).toHaveAttribute('href', '#dictionary');
    await page.locator('.story-previous').click();
    await expect(page).toHaveURL(/#trajectory\/degree-21$/);
    await page.locator('.story-previous').click();
    await expect(page).toHaveURL(/#trajectory\/cubic$/);
    await page.locator('.story-previous').click();
    await expect(page).toHaveURL(/#trajectory\/samples$/);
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
  await expect(page).toHaveURL(/#trajectory\/samples$/);
  await expect(page.locator('.fit-scene')).toBeVisible();
  await expect(page.locator('.story-playback')).toBeDisabled();
  await page.clock.fastForward(25000);
  await expect(page).toHaveURL(/#trajectory\/samples$/);
  await page.locator('.story-next').click();
  await expect(page).toHaveURL(/#trajectory\/cubic$/);
  await expect(page.locator('.fit-scene')).toBeVisible();
  await expect(page.locator('.story-playback')).toBeDisabled();
  await page.clock.fastForward(25000);
  await expect(page).toHaveURL(/#trajectory\/cubic$/);
  await page.locator('.story-next').click();
  await expect(page).toHaveURL(/#trajectory\/degree-21$/);
  await page.clock.fastForward(5700);
  await expect(page).toHaveURL(/#trajectory\/degree-21$/);
  await page.locator('.story-next').click();
  await expect(page).toHaveURL(/#trajectory\/quintic$/);
});

test('detail pages roll metrics and morph all three plots together', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.goto('/#trajectory/samples');
  const metric = page.locator('.fit-scene .fit-error dd');
  await expect(metric).toHaveText('7.02 cm');
  const snapshot = () =>
    page.locator('.fit-scene canvas').evaluateAll((plots) => plots.map((plot) => plot.toDataURL()));
  const firstBar = page.locator('.fit-distribution rect').first();
  const before = await snapshot();
  const start = Number(await firstBar.getAttribute('height'));
  await page.evaluate(() => {
    location.hash = '#trajectory/quintic';
  });
  await expect(page.locator('.fit-scene')).toHaveAttribute('data-scene', 'quintic');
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
    location.hash = '#trajectory/samples';
  });
  await page.clock.runFor(200);
  await page.evaluate(() => {
    location.hash = '#trajectory/quintic';
  });
  await page.clock.runFor(900);
  await expect(metric).toHaveText('1.38 cm');
});

test('the count stays at four between samples and cubic positions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.goto('/#trajectory/samples');
  const count = page.locator('.fit-metrics dd').first();
  await expect(count).toHaveText('4');
  for (const scene of ['cubic', 'samples']) {
    await page.evaluate((id) => { location.hash = `#trajectory/${id}`; }, scene);
    await expect(page.locator('.fit-scene')).toHaveAttribute('data-scene', scene);
    for (const duration of [100, 200, 300, 300]) {
      await page.clock.runFor(duration);
      await expect(count).toHaveText('4');
    }
  }
});
