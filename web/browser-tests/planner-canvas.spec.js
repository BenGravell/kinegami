import { test, expect } from '@playwright/test';

test('planner stays on a single page with no space reserved for the closed drawer', async ({
  page,
}) => {
  await page.goto('/#journey');
  const canvas = page.locator('.highway-figure > canvas');
  const drawer = page.locator('#scene-visibility-panel');
  const trigger = page.locator('.highway-visibility-trigger');
  await expect(canvas).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const viewport of [
    { width: 1366, height: 850 },
    { width: 1024, height: 600 },
    { width: 390, height: 844 },
    { width: 667, height: 375 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(drawer).toBeHidden();
    const bounds = await canvas.boundingBox();
    expect(bounds.height).toBeGreaterThan(0);
    await trigger.click();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Ego' })).toBeVisible();
    expect(await canvas.boundingBox()).toEqual(bounds);
    await trigger.click();
    await expect(drawer).toBeHidden();
    expect(await drawer.boundingBox()).toBeNull();
    expect(await canvas.boundingBox()).toEqual(bounds);
    const overflow = await page
      .locator('html, .story-evidence, .highway-figure')
      .evaluateAll((elements) =>
        elements
          .filter(
            (element) =>
              element.scrollWidth > element.clientWidth ||
              element.scrollHeight > element.clientHeight,
          )
          .map((element) => element.className || element.tagName),
      );
    expect(overflow).toEqual([]);
  }
});

test('emergency mode switches in place and follows leg changes', async ({ page }) => {
  await page.goto('/#journey');
  const siren = page.getByRole('button', { name: 'Emergency mode', exact: true });
  const limit = page.locator('.highway-kpi-secondary strong').first();
  const distance = page.locator('.highway-distance .highway-kpi-copy strong').first();
  const canvas = page.locator('.highway-figure > canvas');
  await expect(siren).toHaveAttribute('aria-pressed', 'false');
  await expect(limit).toHaveText('20 m/s');
  const overlay = () => canvas.evaluate((surface) => surface.toDataURL());
  const normal = await overlay();
  await siren.click();
  await expect(siren).toHaveAttribute('aria-pressed', 'true');
  await expect(limit).toHaveText('30 m/s');
  expect(await overlay()).not.toBe(normal);
  await page.locator('.story-playback').click();
  await expect(distance).not.toHaveText('0 m');
  await page.locator('.story-playback').click();
  const progress = await distance.textContent();
  await siren.click();
  await expect(distance).toHaveText(progress);
  await expect(limit).toHaveText('20 m/s');
  await siren.click();
  await page.getByRole('button', { name: 'Next leg' }).click();
  await expect(limit).toHaveText('21 m/s');
  await page.setViewportSize({ width: 390, height: 844 });
  await siren.click();
  await expect(siren).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Show metrics' }).click();
  await expect(limit).toHaveText('14 m/s');
});

test('Stockholm opens on the route and follows the car using the city atlas', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const overview = page.waitForResponse(/atlas\/city\/overview\.webp$/);
  const vectors = page.waitForResponse(/atlas\/detail\/city\/\d+-\d+\.vec(?:\?|$)/);
  const detail = page.waitForResponse(/atlas\/city\/\d+-\d+\.webp$/);
  await page.goto('/#journey');
  expect((await overview).ok()).toBe(true);
  expect((await detail).ok()).toBe(true);
  expect((await vectors).ok()).toBe(true);
  const distance = page.locator('.highway-distance .highway-kpi-copy strong').first();
  await expect(distance).not.toHaveText('0 m', { timeout: 10000 });
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  expect(errors).toEqual([]);
});

test('planner layers repaint independently while paused and after resizing', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/#journey');
  const canvas = page.locator('.highway-figure > canvas');
  await expect(canvas).toBeVisible();
  const play = page.locator('.story-playback');
  await play.click();
  const distance = page.locator('.highway-distance .highway-kpi-copy strong').first();
  await expect(distance).not.toHaveText('0 m');
  await expect(page.locator('.highway-cost-dots')).toHaveAttribute('data-count', /^[1-9]\d*$/);
  await play.click();
  const paused = await distance.textContent();
  const drawer = page.locator('.highway-visibility-drawer');
  const trigger = page.locator('.highway-visibility-trigger');
  await trigger.click();
  // Capture the Pixi map and its live overlays together, excluding the controls.
  await expect(canvas).toHaveAttribute('data-renderer', 'pixi');
  const clip = await canvas.boundingBox();
  const image = async () =>
    (
      await page.screenshot({
        clip,
        style: '.highway-figure > :not(canvas, [aria-hidden="true"]) { visibility: hidden }',
      })
    ).toString('base64');
  // Wait for the paused view to finish loading its close-up textures.
  let original = await image();
  await expect
    .poll(async () => {
      const previous = original;
      original = await image();
      return previous === original;
    })
    .toBe(true);
  await expect(drawer.getByRole('button', { name: 'Candidate trajectories' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  for (const name of [
    'Scenery',
    'Ego',
    'Planned trajectory',
    'Candidate trajectories',
    'Road',
    'Lane markings',
    'Smoothed reference',
    'Route guide',
  ]) {
    const toggle = drawer.getByRole('button', { name, exact: true });
    await toggle.click();
    expect((await image()) !== original, name).toBe(true);
    await toggle.click();
    await expect.poll(async () => (await image()) === original, { message: name }).toBe(true);
  }
  const infeasible = drawer.getByRole('button', { name: 'Infeasible trajectories', exact: true });
  const dots = page.locator('.highway-cost-dots');
  const candidateCount = () => dots.evaluate((surface) => Number(surface.dataset.count));
  const dotColors = () => dots.evaluate((surface) => surface.toDataURL());
  const feasibleImage = await dotColors();
  const feasibleCount = await candidateCount();
  expect(feasibleCount).toBeGreaterThan(0);
  await expect(infeasible).toHaveAttribute('aria-pressed', 'false');
  await infeasible.click();
  expect(await image()).not.toBe(original);
  expect(await candidateCount()).toBeGreaterThan(feasibleCount);
  expect(await dotColors()).not.toBe(feasibleImage);
  const toggleColors = () =>
    infeasible.evaluate((button) => {
      const { color, backgroundColor, borderColor } = getComputedStyle(button);
      return { color, backgroundColor, borderColor };
    });
  await page.emulateMedia({ colorScheme: 'light' });
  const lightColors = await toggleColors();
  const lightDotColors = await dotColors();
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await toggleColors()).toEqual(lightColors);
  expect(await dotColors()).toEqual(lightDotColors);
  await infeasible.click();
  expect(await image()).toBe(original);
  expect(await candidateCount()).toBe(feasibleCount);
  expect(await dotColors()).toBe(feasibleImage);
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
  await expect(drawer).toBeVisible();
  await trigger.click();
  await expect(mission).toBeVisible();
  await page.locator('.highway-visibility-trigger').click();
  await expect(page.locator('.highway-visibility-drawer')).toBeVisible();
  await expect(mission).toBeVisible();
  await expect(canvas).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Grid', exact: true })).toHaveCount(0);
  await drawer.getByRole('button', { name: 'Scenery', exact: true }).click();
  await trigger.click();
  await expect(mission).toBeVisible();
  await play.click();
  await expect(distance).not.toHaveText(paused);
});

test('mission map follows the car and supports jumping between legs', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/#journey');
  const map = page.getByRole('navigation', { name: 'Stockholm mission' });
  const marker = map.locator(':scope > svg > circle');
  await expect(marker).toBeVisible();
  await expect(marker).toHaveCSS('fill', 'rgb(0, 0, 0)');
  await expect(marker).toHaveCSS('stroke', 'none');
  await expect(map.locator(':scope > svg path')).toHaveCount(0);
  await expect(map.getByText('© OpenStreetMap contributors')).toHaveCount(0);
  await page.getByRole('button', { name: 'About the planner' }).click();
  await page.getByRole('tab', { name: 'Stockholm' }).click();
  await page.getByRole('button', { name: 'Map details and credits' }).click();
  await expect(page.getByRole('link', { name: '© OpenStreetMap contributors' })).toBeVisible();
  await page.keyboard.press('Escape');
  const start = await marker.getAttribute('cx');
  await expect(map.getByRole('combobox')).toHaveCount(1);
  await expect(map.getByLabel('Mission route')).toHaveCount(0);
  const jump = map.getByLabel('Jump to leg');
  const skip = map.getByRole('button', { name: 'Next leg' });
  const previous = map.getByRole('button', { name: 'Previous leg' });
  await expect(previous).toBeDisabled();
  await expect(skip).toHaveText('');
  const limit = page.locator('.highway-kpi-secondary strong').first();
  const tick = page.locator('.highway-limit-mark');
  await expect(limit).toHaveText('20 m/s');
  await expect(tick).toBeVisible();
  const freewayAngle = await tick.getAttribute('transform');
  await skip.click();
  await expect(limit).toHaveText('14 m/s');
  await previous.click();
  await expect(jump).toHaveValue('0');
  await skip.click();
  await expect(tick).not.toHaveAttribute('transform', freewayAngle);
  await skip.click();
  await skip.click();
  await expect(jump.locator('option:checked')).toHaveText('4. Hallvägen');
  await expect(marker).not.toHaveAttribute('cx', start);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(skip.locator('svg')).toBeVisible();
  await page.getByRole('button', { name: 'Show metrics' }).click();
  await jump.selectOption({ label: '12. Nynäsvägen north · Hammarbyslussen' });
  await expect(limit).toBeVisible();
  await expect(tick).toBeVisible();
  await expect(jump).toHaveValue('11');
  await expect(skip).toBeEnabled();
  await expect(previous).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Default mission' })).toHaveCount(0);
  const box = await map.boundingBox();
  const view = await page.locator('.highway-figure').boundingBox();
  expect(box.x + box.width).toBeLessThan(view.x + view.width / 2);
  expect(box.y + box.height).toBeLessThanOrEqual(view.y + view.height);
  const lastLegStart = await marker.getAttribute('cx');
  await skip.click();
  await expect(marker).not.toHaveAttribute('cx', lastLegStart);
  await expect(page.locator('.highway-distance .highway-kpi-secondary strong')).toHaveText('0 m');
  await expect(page.getByText('Mission complete!')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose destination' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(skip).toBeDisabled();
  await expect(previous).toBeEnabled();
  await expect(jump).toBeEnabled();
  await page.getByRole('button', { name: 'Default mission' }).click();
  await expect(jump).toHaveValue('0');
  await expect(skip).toBeEnabled();
});

test('Stockholm mission supports leg navigation', async ({ page }, testInfo) => {
  await page.goto('/#journey');
  const jump = page.getByLabel('Jump to leg');
  await expect(page.getByRole('navigation', { name: 'Stockholm mission' })).toBeVisible();
  await expect(jump.locator('option:checked')).toHaveText('1. Route 75 east · Globen');
  await jump.selectOption({ label: '5. Slakthusgatan' });
  await page.getByRole('button', { name: 'Next leg' }).click();
  await expect(jump.locator('option:checked')).toHaveText('6. Styckmästargatan');
  await page.getByRole('button', { name: 'Previous leg' }).click();
  await expect(jump.locator('option:checked')).toHaveText('5. Slakthusgatan');
  await jump.selectOption({ label: '12. Nynäsvägen north · Hammarbyslussen' });
  await page.getByRole('button', { name: 'Next leg' }).click();
  await page.getByRole('button', { name: 'Default mission' }).click();
  await expect(jump).toHaveValue('0');
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(jump).toBeVisible();
    await page.getByRole('navigation', { name: 'Stockholm mission' }).screenshot({
      path: testInfo.outputPath(`stockholm-${colorScheme}.png`),
    });
  }
});

test('planner readings share typography and fit in narrow cards', async ({ page }) => {
  await page.goto('/#journey');
  const jump = page.getByLabel('Jump to leg');
  await expect(jump).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const cards = page.locator('.highway-kpi');
  await expect(cards.first().locator('.highway-speed-gauge')).toBeVisible();
  await expect(cards.last().locator('svg.lucide-route')).toBeVisible();
  await expect(cards.last().locator('.highway-metric-label')).toHaveText([
    'Route Progress',
    'To Next Leg',
  ]);
  for (const viewport of [
    { width: 1366, height: 850 },
    { width: 1024, height: 768 },
    { width: 800, height: 600 },
    { width: 390, height: 844 },
    { width: 320, height: 720 },
  ]) {
    await page.setViewportSize(viewport);
    if (viewport.width === 390) await page.getByRole('button', { name: 'Show metrics' }).click();
    let iconPositions;
    for (const leg of ['0', '3', '9']) {
      await jump.selectOption(leg);
      const readings = await cards.evaluateAll((elements) =>
        elements.map((card) => {
          const icon = card.querySelector(':scope > svg').getBoundingClientRect();
          const [primary, secondary] = card.querySelectorAll('.highway-kpi-copy');
          const numbers = [primary, secondary].map((reading) => reading.querySelector('strong'));
          const range = document.createRange();
          range.selectNodeContents(primary);
          const leftEdge = range.getBoundingClientRect().right;
          range.selectNodeContents(secondary);
          const rightEdge = range.getBoundingClientRect().left;
          const box = card.getBoundingClientRect();
          const center = icon.x + icon.width / 2;
          return {
            fits: card.scrollWidth <= card.clientWidth,
            leftGap: icon.left - leftEdge,
            rightGap: rightEdge - icon.right,
            divider: getComputedStyle(secondary).borderInlineStartWidth,
            centered: Math.abs(center - (box.x + box.width / 2)) < 1,
            position: center - box.x,
            iconSize: icon.width,
            height: box.height,
            fonts: numbers.map((number) => getComputedStyle(number).font),
          };
        }),
      );
      expect(
        readings.every(
          ({ fits, leftGap, rightGap, divider, centered, height }) =>
            fits && leftGap >= 0 && rightGap >= 0 && divider === '0px' && centered && height <= 84,
        ),
        JSON.stringify({ viewport, leg, readings }),
      ).toBe(true);
      expect(readings[0].iconSize).toBeGreaterThanOrEqual(28);
      expect(readings[1].iconSize).toBeCloseTo(readings[0].iconSize, 1);
      expect(new Set(readings.flatMap(({ fonts }) => fonts)).size).toBe(1);
      const positions = readings.map(({ position }) => position);
      iconPositions ??= positions;
      expect(positions).toEqual(iconPositions);
    }
  }
});

test('mobile planner metrics expand below the scene and collapse to restore scene space', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#journey');
  const scene = page.locator('.highway-figure');
  const metrics = page.locator('#planner-metrics');
  const toggle = page.locator('.highway-metrics-trigger');
  const visibility = page.getByRole('button', { name: 'Show scene visibility', exact: true });
  await expect(toggle).toHaveAccessibleName('Show metrics');
  for (const button of [visibility, toggle]) {
    await expect(button).toHaveText('');
    const bounds = await button.boundingBox();
    const icon = await button.locator('svg').boundingBox();
    expect(bounds.width).toBe(bounds.height);
    expect(icon.x + icon.width / 2).toBeCloseTo(bounds.x + bounds.width / 2, 0);
    expect(icon.y + icon.height / 2).toBeCloseTo(bounds.y + bounds.height / 2, 0);
  }
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toHaveAttribute('aria-controls', 'planner-metrics');
  await expect(metrics).toBeHidden();
  const closed = await scene.boundingBox();
  await visibility.click();
  const drawer = page.locator('#scene-visibility-panel');
  await expect(drawer).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hide minimap' })).toBeVisible();
  const hiddenBackground = await toggle.evaluate(
    (button) => getComputedStyle(button).backgroundColor,
  );
  await expect(toggle.locator('svg')).toHaveCSS('stroke-width', '2px');
  await toggle.click();
  await expect(toggle).toHaveAccessibleName('Hide metrics');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle).not.toHaveCSS('background-color', hiddenBackground);
  await expect(toggle.locator('svg')).toHaveCSS('stroke-width', '2.75px');
  await expect(metrics).toBeVisible();
  await expect(drawer).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hide minimap' })).toBeVisible();
  const cards = metrics.locator(':scope > *');
  await expect(cards).toHaveCount(4);
  for (const card of await cards.all()) await expect(card).toBeVisible();
  const expanded = await scene.boundingBox();
  const metricsBox = await metrics.boundingBox();
  expect(expanded.height).toBeLessThan(closed.height);
  expect(metricsBox.y).toBeGreaterThanOrEqual(expanded.y + expanded.height);
  await toggle.click();
  await expect(metrics).toBeHidden();
  await expect.poll(async () => (await scene.boundingBox()).height).toBe(closed.height);
  await page.setViewportSize({ width: 1366, height: 850 });
  await expect(metrics).toBeVisible();
  await expect(toggle).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(metrics).toBeHidden();
  await expect(toggle).toHaveAccessibleName('Show metrics');
});

test('mission completion celebrates at the top while the simulator keeps running', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/#journey');
  const map = page.getByRole('navigation', { name: 'Stockholm mission' });
  const jump = map.getByLabel('Jump to leg');
  const next = map.getByRole('button', { name: 'Next leg' });
  const previous = map.getByRole('button', { name: 'Previous leg' });
  const reset = page.getByRole('button', { name: 'Default mission' });
  const scene = page.locator('.highway-figure');
  const canvas = scene.locator(':scope > canvas');
  await page.setViewportSize({ width: 390, height: 844 });
  const minimapParts = [
    map.locator('svg').first(),
    jump,
    map.locator('.mission-leg-controls'),
    map.locator('.mission-location-controls'),
  ];
  const mobileMinimapBefore = await Promise.all(minimapParts.map((element) => element.boundingBox()));
  await page.setViewportSize({ width: 1366, height: 850 });
  await jump.selectOption({ label: '12. Nynäsvägen north · Hammarbyslussen' });
  await expect(next).toBeEnabled();
  await expect(reset).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('.story-playback').click();
  // Jump directly to the finish so this UI check is independent of playback speed.
  await next.click();
  await expect(page.getByText('Mission complete!')).toBeVisible();
  await expect(scene.locator('.mission-confetti')).toBeVisible();
  await expect(scene.locator('.mission-confetti g').first()).toHaveCSS(
    'animation-name',
    'mission-confetti-fall',
  );
  await expect(canvas).toHaveCSS('filter', 'none');
  await expect(map.locator('svg').first()).toHaveCSS('opacity', '1');
  await expect(next).toBeDisabled();
  await expect(previous).toBeEnabled();
  await expect(jump).toBeEnabled();
  await expect(page.locator('.highway-visibility-trigger')).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  const banner = scene.locator('.mission-completion');
  await expect(banner).toContainText('Choose a new destination on the map.');
  await expect(banner).toHaveCSS('pointer-events', 'none');
  await expect(banner.locator('.mission-completion-banner')).toHaveCSS(
    'animation-name',
    'story-next-pulse',
  );

  for (const viewport of [
    { width: 1366, height: 850 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    if (viewport.width < 640) {
      await expect(scene.getByRole('button', { name: 'Show metrics' })).toBeEnabled();
    }
    const surface = await canvas.boundingBox();
    const box = await banner.boundingBox();
    const background = await scene.locator(':scope > section[aria-hidden="true"]').boundingBox();
    expect(surface).toEqual(background);
    if (viewport.width < 640) {
      const visibility = await scene.locator('.highway-visibility-trigger').boundingBox();
      expect(box.y).toBeGreaterThanOrEqual(visibility.y + visibility.height);
      expect(box.x + box.width).toBeCloseTo(visibility.x + visibility.width, 0);
      expect(box.width).toBeLessThan(surface.width / 2);
      const mobileMinimapAfter = await Promise.all(minimapParts.map((element) => element.boundingBox()));
      expect(mobileMinimapAfter).toEqual(mobileMinimapBefore);
    } else {
      expect(box.x + box.width / 2).toBeCloseTo(surface.x + surface.width / 2, 0);
      expect(box.y - surface.y).toBeLessThan(20);
    }
    expect(box.height).toBeLessThan(surface.height / 2);
    const confetti = await scene.locator('.mission-confetti').boundingBox();
    expect(confetti.x).toBeGreaterThanOrEqual(box.x);
    expect(confetti.y).toBeGreaterThanOrEqual(box.y);
    expect(confetti.x + confetti.width).toBeLessThanOrEqual(box.x + box.width);
    expect(confetti.y + confetti.height).toBeLessThanOrEqual(box.y + box.height);
    const minimap = await map.boundingBox();
    expect(minimap.x + minimap.width <= box.x || minimap.y >= box.y + box.height).toBe(true);
    const legs = await map.locator('.mission-leg-controls').boundingBox();
    const button = await reset.boundingBox();
    expect(button.y).toBeGreaterThan(legs.y + legs.height);
    expect(button.width).toBeCloseTo(legs.width, 1);
    expect(button.x).toBeCloseTo(legs.x, 1);
  }

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(scene.locator('.mission-confetti')).toBeHidden();
  await expect(banner.locator('.mission-completion-banner')).toHaveCSS('animation-name', 'none');
  await expect(banner).toBeVisible();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const surface = await canvas.boundingBox();
  const x = surface.x + surface.width / 2;
  const y = surface.y + surface.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 100);
  await page.mouse.down();
  await page.mouse.move(x + 50, y, { steps: 4 });
  await page.mouse.up();
  await expect(banner).toBeVisible();
  // Select Johanneshovsbron about 25 metres ahead of the stopped car.
  await page.mouse.click(x + 40, y - surface.height * 0.095);
  await expect(scene.locator('.map-notice')).toHaveText('Destination · Johanneshovsbron');
  await expect(banner).toBeHidden();
  const points = await map.locator('polyline').getAttribute('points');
  const [east, north] = points.split(' ').at(-1).split(',').map(Number);
  expect(Math.hypot(east - 2700, north + 383)).toBeLessThan(3);

  await reset.click();
  await expect(banner).toBeHidden();
  await expect(reset).toHaveCount(0);
  await expect(canvas).toHaveCSS('filter', 'none');
  await expect(jump).toHaveValue('0');
  await expect(jump).toBeEnabled();
  await expect(map.locator('svg').first()).toHaveCSS('opacity', '1');
  await expect(previous).toBeDisabled();
  await expect(next).toBeEnabled();
  await expect(scene.getByRole('button', { name: 'Show metrics' })).toBeEnabled();
});

test('Minimap toggles the entire mission box on desktop and mobile', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 760 });
  await page.goto('/#journey');
  const panel = page.locator('.highway-visibility-drawer');
  await page.locator('.highway-visibility-trigger').click();
  await expect(panel).toBeVisible();
  const mission = page.getByRole('navigation', { name: 'Stockholm mission' });
  const map = mission.locator('svg').first();
  const controls = mission.getByLabel('Jump to leg');
  await expect(map).toBeVisible();
  await expect(map.locator('text')).toHaveCount(0);
  await expect(map.locator('circle')).toBeVisible();
  await expect(controls).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Map labels', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Mission controls', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: /minimap/i })).toHaveCount(0);
  await page.locator('.highway-visibility-trigger').click();
  const toggle = page.getByRole('button', { name: 'Hide minimap' });
  await expect(toggle).toHaveText('');
  await expect(toggle.locator('svg')).toHaveCSS('stroke-width', '2.75px');
  const bounds = await toggle.boundingBox();
  const missionBounds = await mission.boundingBox();
  expect(bounds.width).toBe(bounds.height);
  expect(bounds.y).toBeGreaterThanOrEqual(missionBounds.y + missionBounds.height);
  await toggle.click();
  await expect(mission).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show minimap' }).locator('svg')).toHaveCSS(
    'stroke-width',
    '2px',
  );
  await page.setViewportSize({ width: 390, height: 720 });
  const drawer = page.locator('.highway-visibility-drawer');
  await page.locator('.highway-visibility-trigger').click();
  await expect(drawer.getByRole('button', { name: /minimap/i })).toHaveCount(0);
  await page.locator('.highway-visibility-trigger').click();
  await page.getByRole('button', { name: 'Show minimap' }).click();
  await expect(map).toBeVisible();
  await expect(controls).toBeVisible();
  await toggle.click();
  await expect(mission).toHaveCount(0);
});

test('mission overlay fits without scrolling as the scene gets shorter', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/#journey');
  const mission = page.getByRole('navigation', { name: 'Stockholm mission' });
  await expect(mission).toBeVisible();
  await expect(mission).toHaveCSS('overflow', 'clip');
  for (const viewport of [
    { width: 1366, height: 850 },
    { width: 1024, height: 550 },
    { width: 800, height: 600 },
    { width: 390, height: 568 },
    { width: 390, height: 480 },
    { width: 667, height: 375 },
  ]) {
    await page.setViewportSize(viewport);
    if (viewport.height === 568) await page.getByRole('button', { name: 'Show metrics' }).click();
    const sizes = await mission.evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
    }));
    const description = JSON.stringify({ viewport, sizes });
    expect(sizes.scrollWidth, description).toBeLessThanOrEqual(sizes.clientWidth);
    expect(sizes.scrollHeight, description).toBeLessThanOrEqual(sizes.clientHeight);
  }
});

test('planner costs show four vertical swarms with icons and selected markers', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/#journey');
  const chart = page.locator('.highway-cost-chart');
  const primary = chart.locator('.highway-cost-primary');
  await expect(chart).toBeVisible();
  await expect(chart.locator('text')).toHaveCount(0);
  await expect(chart.locator('line')).toHaveCount(0);
  for (const icon of ['arrow-up', 'fence', 'car-front', 'gauge']) {
    await expect(chart.locator(`svg.lucide-${icon}`)).toBeVisible();
  }
  await expect(primary).toHaveCount(0);

  const playback = page.locator('.story-playback');
  await playback.click();
  await expect(primary).toHaveCount(4);
  await playback.click();
  await expect(chart.locator('line')).toHaveCount(0);

  const swarms = chart.locator('[data-cost-term]');
  await expect(swarms).toHaveCount(4);
  await chart.hover();
  const dots = chart.locator('canvas.highway-cost-dots');
  await expect(dots).toBeVisible();
  await expect(chart.locator('.highway-cost-dot')).toHaveCount(0);
  const filled = await dots.evaluate((canvas) => {
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const columns = [0, 0, 0, 0];
    for (let i = 0; i < width * height; i++) {
      if (pixels[4 * i + 3] > 128) columns[Math.floor(((i % width) * 4) / width)]++;
    }
    return columns;
  });
  for (const count of filled) expect(count).toBeGreaterThan(0);
  await expect(chart.locator('title, [title]')).toHaveCount(0);
  await expect(chart).toHaveAccessibleName(
    /Selected trajectory: Progress .+Road Safety .+Traffic Safety .+Speed Limit .+/,
  );
  for (const swarm of await swarms.all()) {
    const markStyles = await swarm.evaluate((column) => {
      const track = column.querySelector('.highway-cost-track');
      const carets = [...column.querySelectorAll('polygon.highway-cost-caret')];
      const left = track.x.baseVal.value;
      const right = left + track.width.baseVal.value;
      return {
        carets: carets.map((caret, index) => {
          const [innerTop, outerTop, outerBottom, innerBottom] = Array.from(caret.points);
          const rise = innerTop.y - outerTop.y;
          const run = Math.abs(innerTop.x - outerTop.x);
          const edge = index === 0 ? left : right;
          return {
            outside: index === 0 ? outerTop.x < edge : outerTop.x > edge,
            parallelEdges:
              innerTop.x === edge && innerBottom.x === edge && outerTop.x === outerBottom.x,
            symmetric: innerTop.y === -innerBottom.y && outerTop.y === -outerBottom.y,
            narrowHeight: innerBottom.y - innerTop.y,
            outerAngle: (Math.atan2(run, rise) * 180) / Math.PI,
          };
        }),
      };
    });
    expect(markStyles.carets).toHaveLength(2);
    for (const caret of markStyles.carets) {
      expect(caret).toEqual({
        outside: true,
        parallelEdges: true,
        symmetric: true,
        narrowHeight: expect.closeTo(4.4),
        outerAngle: expect.closeTo(60),
      });
    }
  }

  for (const viewport of [
    { width: 1366, height: 850 },
    { width: 1024, height: 768 },
    { width: 390, height: 844 },
    { width: 320, height: 720 },
  ]) {
    await page.setViewportSize(viewport);
    if (viewport.width === 390) await page.getByRole('button', { name: 'Show metrics' }).click();
    await expect(chart).toBeVisible();
    const card = page.locator('.highway-chart-card').filter({ has: chart });
    const boxes = { chart: await chart.boundingBox(), card: await card.boundingBox() };
    expect(boxes.chart.x).toBeGreaterThanOrEqual(boxes.card.x);
    expect(boxes.chart.x + boxes.chart.width).toBeLessThanOrEqual(
      boxes.card.x + boxes.card.width + 0.1,
    );
    expect(boxes.card.x + boxes.card.width).toBeLessThanOrEqual(viewport.width);
    const acceleration = await page.locator('.highway-gg-chart > rect').boundingBox();
    for (const track of await chart.locator('.highway-cost-track').all()) {
      const box = await track.boundingBox();
      expect(Math.abs(box.y - acceleration.y)).toBeLessThan(1);
      expect(Math.abs(box.height - acceleration.height)).toBeLessThan(1);
    }
  }

  const costColors = () =>
    chart
      .locator('.lucide, .highway-cost-track, .highway-cost-primary, .highway-cost-caret')
      .evaluateAll((marks) =>
        marks.map((mark) => {
          const { fill, stroke } = getComputedStyle(mark);
          return { fill, stroke };
        }),
      );
  await page.emulateMedia({ colorScheme: 'light' });
  const lightColors = await costColors();
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await costColors()).toEqual(lightColors);

  await page.setViewportSize({ width: 1366, height: 850 });
  await page.getByRole('button', { name: 'About the planner' }).click();
  await page.getByRole('tab', { name: 'Cost function' }).click();
  const about = page.locator('#highway-about');
  await expect(about.getByText('Orange markers', { exact: false })).toBeVisible();
});

test('the full-page guide pauses the drive and restores its previous playback state', async ({
  page,
}) => {
  await page.goto('/#journey');
  const play = page.locator('.story-playback');
  const info = page.getByRole('button', { name: 'About the planner' });
  const distance = page.locator('.highway-distance .highway-kpi-copy strong').first();
  const guide = page.getByRole('dialog', { name: 'A Journey of a Thousand Miles' });
  await expect(distance).toHaveText('0 m');
  await info.click();
  await expect(guide).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(info).toBeFocused();
  await expect(play).toHaveAccessibleName('Play');

  await play.click();
  await expect(distance).not.toHaveText('0 m');
  await info.click();
  await expect(guide).toBeVisible();
  const paused = await distance.textContent();
  for (const viewport of [
    { width: 1366, height: 850 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    expect(await guide.boundingBox()).toEqual({ x: 0, y: 0, ...viewport });
    await expect(guide.getByRole('slider', { name: 'Time ahead' })).toBeVisible();
  }
  await guide.getByRole('slider', { name: 'Time ahead' }).press('End');
  await expect(guide.getByRole('img', { name: /Route 75 at 5.0 seconds/ })).toBeVisible();
  await guide.getByRole('tab', { name: 'Traffic' }).click();
  await guide.getByRole('slider', { name: 'Following gap' }).press('End');
  await expect(guide.getByText('Accelerating')).toBeVisible();
  await expect(distance).toHaveText(paused);
  await guide.getByRole('button', { name: 'Back to drive' }).click();
  await expect(play).toHaveAccessibleName('Pause');
  await expect(distance).not.toHaveText(paused);
});

test('planner info icon matches the heading capital height and alignment', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/#journey');
  const heading = page.locator('#chapter-title');
  await expect(heading).toHaveText('A Journey of a Thousand Miles');
  const button = heading.getByRole('button', { name: 'About the planner' });
  await expect(button).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  for (const viewport of [
    { width: 1366, height: 850 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    const sizes = await button.evaluate((element) => {
      const baseline = document.createElement('span');
      baseline.style.cssText = 'display: inline-block; inline-size: 0; block-size: 0;';
      element.before(baseline);
      const baselineY = baseline.getBoundingClientRect().bottom;
      const cap = document.createElement('span');
      cap.style.cssText = 'position: absolute; block-size: 1cap;';
      element.parentElement.append(cap);
      const capHeight = cap.getBoundingClientRect().height;
      const icon = element.querySelector('svg').getBoundingClientRect();
      baseline.remove();
      cap.remove();
      return { baselineY, capHeight, iconHeight: icon.height, iconBottom: icon.bottom };
    });
    const description = JSON.stringify({ viewport, sizes });
    expect(Math.abs(sizes.iconHeight - sizes.capHeight), description).toBeLessThan(1);
    expect(Math.abs(sizes.iconBottom - sizes.baselineY), description).toBeLessThan(1);
  }
});

test('center on ego shows a bold target when centered and an orange crosshair otherwise', async ({
  page,
}) => {
  await page.goto('/#journey');
  const center = page.getByRole('button', { name: 'Center on ego', exact: true });
  const lock = page.getByRole('button', { name: 'Ego lock', exact: true });
  const icon = center.locator('svg');
  const appearance = (control) =>
    control.evaluate((button) => {
      const { backgroundColor, border, opacity } = getComputedStyle(button);
      const { strokeWidth } = getComputedStyle(button.querySelector('svg'));
      return { backgroundColor, border, opacity, strokeWidth };
    });
  await expect(center).toBeDisabled();
  const active = await appearance(lock);
  const activeStroke = await lock.locator('svg').evaluate((svg) => getComputedStyle(svg).stroke);
  const inactive = await appearance(page.getByRole('button', { name: 'Emergency mode' }));
  const expectCentered = async () => {
    await expect.poll(() => appearance(center)).toEqual(active);
    await expect(icon).toHaveClass(/lucide-locate-fixed/);
    await expect(icon).toHaveCSS('stroke', activeStroke);
  };
  const expectOffCenter = async () => {
    await expect.poll(() => appearance(center)).toEqual(inactive);
    await expect(icon).toHaveClass(/lucide-crosshair/);
    await expect(icon).toHaveCSS('stroke', 'rgb(196, 56, 0)');
  };
  await expectCentered();
  await lock.click();
  await expect(lock).toHaveAttribute('aria-pressed', 'false');
  await expect(center).toBeEnabled();
  await expectCentered();
  await page.getByRole('button', { name: 'Show all Stockholm' }).click();
  await expectOffCenter();
  await lock.click();
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
  await expectOffCenter();
  await center.click();
  await expect(center).toBeDisabled();
  await expectCentered();
});

test('Stockholm reroutes from the car and keeps drag, wheel and follow separate from clicks', async ({
  page,
}) => {
  await page.goto('/#journey');
  const canvas = page.locator('.highway-figure > canvas');
  const button = (name) => page.getByRole('button', { name, exact: true });
  const center = button('Center on ego');
  const lock = button('Ego lock');
  await expect(
    page.getByRole('navigation', { name: 'Map controls' }).getByRole('button'),
  ).toHaveCount(4);
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
  await expect(center).toBeDisabled();
  const choose = button('Choose destination');
  await choose.click();
  await expect(choose).toHaveAttribute('aria-pressed', 'true');
  await expect(lock).toHaveAttribute('aria-pressed', 'false');
  await choose.click();
  await expect(lock).toHaveAttribute('aria-pressed', 'false');
  await button('Show all Stockholm').click();
  await expect(lock).toHaveAttribute('aria-pressed', 'false');
  await expect(center).toBeEnabled();
  const b = await canvas.boundingBox();
  const x = b.x + b.width / 2,
    y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y + 30, { steps: 4 });
  await page.mouse.up();
  await page.mouse.wheel(0, -150);
  await expect(button('Default mission')).toHaveCount(0);
  await button('Show all Stockholm').click();
  await center.click();
  await expect(center).toBeDisabled();
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(x + 90, y);
  await page.mouse.up({ button: 'right' });
  await expect(center).toBeEnabled();
  await button('Show all Stockholm').click();
  await expect(choose).toHaveText('');
  await expect(choose.locator('svg.lucide-goal')).toBeVisible();
  await expect(choose).toHaveAttribute('aria-pressed', 'false');
  await page.mouse.click(x, y);
  await expect(page.locator('.map-notice')).toHaveCount(0);
  await choose.click();
  await expect(choose).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.click(x, y);
  const legs = page.getByLabel('Jump to leg').locator('option');
  await expect(page.locator('.map-notice')).toHaveText('Choose a destination with a route onward');
  await expect(legs).toHaveCount(12);
  const scale = Math.min(b.width, b.height) / (2.1 * 5750);
  await page.mouse.click(x + 135 * scale, y);
  await expect(legs.last()).toContainText('Munkbroleden');
  await expect(choose).toHaveAttribute('aria-pressed', 'false');
  await center.click();
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -150);
  await page.locator('.story-playback').click();
  await expect(page.locator('.highway-distance .highway-kpi-copy strong').first()).not.toHaveText(
    '0 m',
  );
  const progress = page.locator('.highway-distance .highway-kpi-copy strong').first();
  const distance = async () => parseInt(await progress.textContent(), 10);
  await expect.poll(distance).toBeGreaterThan(15);
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
  await lock.click();
  await expect(center).toBeEnabled();
  await button('Show all Stockholm').click();
  const before = await distance();
  const planner = page.workers().find((worker) => worker.url().includes('mission.worker'));
  expect(planner).toBeDefined();
  await choose.click();
  await page.mouse.click(x + 40, y - 80);
  await expect(legs.last()).not.toContainText('Munkbroleden');
  expect(page.workers()).toContain(planner);
  expect(await distance()).toBeGreaterThanOrEqual(before);
  await expect.poll(distance).toBeGreaterThan(before + 10);
  await expect(choose).toHaveAttribute('aria-pressed', 'false');
  await center.click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await button('Default mission').click();
  await expect(legs).toHaveCount(12);
});

test('Stockholm touch gestures pan and pinch without selecting a road', async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  });
  await page.goto('/#journey');
  const all = page.getByRole('button', { name: 'Show all Stockholm' });
  await all.tap();
  const canvas = page.locator('.highway-figure > canvas');
  const b = await canvas.boundingBox();
  const x = b.x + b.width / 2,
    y = b.y + b.height / 2;
  const session = await page.context().newCDPSession(page);
  const touch = (type, ...xs) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: xs.map((x, id) => ({ x, y, id })),
    });
  await touch('touchStart', x);
  await touch('touchMove', x + 55);
  await touch('touchEnd');
  await touch('touchStart', x - 24, x + 24);
  await touch('touchMove', x - 88, x + 88);
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [
      { x, y: y - 88, id: 0 },
      { x, y: y + 88, id: 1 },
    ],
  });
  await touch('touchEnd');
  await expect(page.locator('.map-notice')).toHaveCount(0);
  await all.tap();
  const detail = page.waitForResponse(/atlas\/city\/\d+-\d+\.webp$/);
  for (let i = 0; i < 3; i++) {
    await touch('touchStart', x - 24, x + 24);
    await touch('touchMove', x - 96, x + 96);
    await touch('touchEnd');
  }
  expect((await detail).ok()).toBe(true);
  const choose = page.getByRole('button', { name: 'Choose destination' });
  await choose.tap();
  await expect(choose).toHaveAttribute('aria-pressed', 'true');
  await page.touchscreen.tap(x, y);
  await expect(page.locator('.map-notice')).toHaveText('Choose a destination with a route onward');
  const scale = (Math.min(b.width, b.height) / (2.1 * 5750)) * 2 ** 6;
  await page.touchscreen.tap(x - 40 * scale, y + 5 * scale);
  await expect(page.locator('.map-notice')).toContainText('Destination');
  await expect(choose).toHaveAttribute('aria-pressed', 'false');
  await page.close();
});

test('the mission uses the skewed quintic planner and exposes only scene layers', async ({
  page,
}) => {
  await page.goto('/#journey');
  await page.locator('.highway-visibility-trigger').click();
  const drawer = page.locator('#scene-visibility-panel');
  await expect(drawer.getByRole('button', { name: 'Smoothed reference' })).toBeVisible();
  await expect(drawer).not.toContainText(/Legendre|Frenet cubic|Planner/);
  await page.getByRole('button', { name: 'About the planner' }).click();
  await page.getByRole('tab', { name: 'Ego planner' }).click();
  await page.getByRole('button', { name: 'How the curves work' }).click();
  await expect(page.getByText(/A skewed quintic fits/)).toBeVisible();
});
