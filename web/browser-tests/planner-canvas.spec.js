import { test, expect } from '@playwright/test';

test('planner stays on a single page with no space reserved for the closed drawer', async ({
  page,
}) => {
  await page.goto('/#highway');
  const canvas = page.locator('.highway-figure canvas');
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

test('planner layers repaint independently while paused and after resizing', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/#highway');
  const canvas = page.locator('.highway-figure canvas');
  await expect(canvas).toBeVisible();
  const play = page.locator('.story-playback');
  await play.click();
  const distance = page.locator('.highway-distance .highway-kpi-copy strong').first();
  await expect(distance).not.toHaveText('0 m');
  await play.click();
  const paused = await distance.textContent();
  const drawer = page.locator('.highway-visibility-drawer');
  const trigger = page.locator('.highway-visibility-trigger');
  await trigger.click();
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
    const toggle = drawer.getByRole('button', { name, exact: true });
    await toggle.click();
    expect((await image()) !== original, name).toBe(true);
    await toggle.click();
    expect((await image()) === original, name).toBe(true);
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
  await page
    .locator('.highway-visibility-drawer')
    .getByRole('button', { name: 'Grid', exact: true })
    .click();
  await trigger.click();
  await expect(mission).toBeVisible();
  await play.click();
  await expect(distance).not.toHaveText(paused);
});

test('mission map follows the car and supports jumping between legs', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/#highway');
  const map = page.getByRole('navigation', { name: 'Davis mission' });
  const marker = map.locator('circle');
  await expect(marker).toBeVisible();
  await expect(marker).toHaveCSS('fill', 'rgb(0, 0, 0)');
  await expect(marker).toHaveCSS('stroke', 'none');
  await expect(map.locator(':scope > svg path')).toHaveCount(0);
  await expect(map.getByText('© OpenStreetMap contributors')).toHaveCount(0);
  await page.getByRole('button', { name: 'About the planner' }).click();
  await page.getByRole('button', { name: 'About the map' }).click();
  await expect(page.getByRole('link', { name: '© OpenStreetMap contributors' })).toBeVisible();
  await page.keyboard.press('Escape');
  const start = await marker.getAttribute('cx');
  await expect(map.getByRole('combobox')).toHaveCount(2);
  await expect(map.getByLabel('Mission route')).toHaveValue('davis');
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
  await expect(jump.locator('option:checked')).toHaveText('4. E Street');
  await expect(marker).not.toHaveAttribute('cx', start);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(skip.locator('svg')).toBeVisible();
  await page.getByRole('button', { name: 'Show metrics' }).click();
  await jump.selectOption({ label: '10. Freeway return' });
  await expect(limit).toBeVisible();
  await expect(tick).toBeVisible();
  await expect(jump).toHaveValue('9');
  await expect(skip).toBeEnabled();
  await expect(previous).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Reset mission' })).toHaveCount(0);
  const box = await map.boundingBox();
  const view = await page.locator('.highway-figure').boundingBox();
  expect(box.x + box.width).toBeLessThan(view.x + view.width / 2);
  expect(box.y + box.height).toBeLessThanOrEqual(view.y + view.height);
  const lastLegStart = await marker.getAttribute('cx');
  await skip.click();
  await expect(marker).not.toHaveAttribute('cx', lastLegStart);
  await expect(page.locator('.highway-distance .highway-kpi-secondary strong')).toHaveText('0 m');
  await expect(page.getByText('Mission complete!')).toBeVisible();
  await expect(skip).toBeDisabled();
  await expect(previous).toBeDisabled();
  await expect(jump).toBeDisabled();
  await page.getByRole('button', { name: 'Reset mission' }).click();
  await expect(jump).toHaveValue('0');
  await expect(skip).toBeEnabled();
});

test('mission selector switches the route, map and leg navigation', async ({ page }, testInfo) => {
  await page.goto('/#highway');
  const chooser = page.getByLabel('Mission route');
  const jump = page.getByLabel('Jump to leg');
  const canvas = page.locator('.highway-figure canvas');
  await expect(chooser).toBeVisible();
  const davisMap = await canvas.evaluate((surface) => surface.toDataURL());
  await expect(chooser.locator('option')).toHaveText([
    'Austin',
    'Richardson',
    'Boston',
    'Södertälje',
    'Stockholm',
    'Davis',
  ]);
  await chooser.selectOption('stockholm');
  await expect(page.getByRole('navigation', { name: 'Stockholm mission' })).toBeVisible();
  await expect(jump.locator('option:checked')).toHaveText('1. Route 75 east · Globen');
  await expect.poll(() => canvas.evaluate((surface) => surface.toDataURL())).not.toBe(davisMap);
  await jump.selectOption({ label: '5. Slakthusgatan' });
  await page.getByRole('button', { name: 'Next leg' }).click();
  await expect(jump.locator('option:checked')).toHaveText('6. Styckmästargatan');
  await page.getByRole('button', { name: 'Previous leg' }).click();
  await expect(jump.locator('option:checked')).toHaveText('5. Slakthusgatan');
  await jump.selectOption({ label: '12. Nynäsvägen north · Hammarbyslussen' });
  await page.getByRole('button', { name: 'Next leg' }).click();
  await page.getByRole('button', { name: 'Reset mission' }).click();
  await expect(chooser).toHaveValue('stockholm');
  await expect(jump).toHaveValue('0');
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(chooser).toBeVisible();
    const [legBox, missionBox] = await Promise.all([
      page.getByRole('region', { name: 'Leg navigation' }).boundingBox(),
      chooser.boundingBox(),
    ]);
    expect(missionBox.y).toBeGreaterThanOrEqual(legBox.y + legBox.height);
    const contrast = await chooser.evaluate((select) => {
      const luminance = (color) => {
        const [r, g, b] = color.match(/\d+/g).map((value) => {
          const channel = Number(value) / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const { color, backgroundColor } = getComputedStyle(select);
      const levels = [luminance(color), luminance(backgroundColor)].sort((a, b) => b - a);
      return (levels[0] + 0.05) / (levels[1] + 0.05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
    await page.getByRole('navigation', { name: 'Stockholm mission' }).screenshot({
      path: testInfo.outputPath(`stockholm-${colorScheme}.png`),
    });
  }
  await chooser.selectOption('richardson');
  await expect(page.getByRole('navigation', { name: 'Richardson mission' })).toBeVisible();
  await expect(jump.locator('option:checked')).toHaveText('1. US 75 north · Arapaho Road');
  await jump.selectOption({ label: '6. Roundabout' });
  await page.getByRole('button', { name: 'Next leg' }).click();
  await expect(jump.locator('option:checked')).toHaveText('7. Loop Road SW');
  await jump.selectOption({ label: '13. President George Bush Turnpike east' });
  await expect(jump).toHaveValue('12');
  await chooser.selectOption('boston');
  await expect(page.getByRole('navigation', { name: 'Boston mission' })).toBeVisible();
  await expect(jump.locator('option:checked')).toHaveText('1. 275 Medford Street');
  await jump.selectOption({ label: '5. Entrance loop' });
  await page.getByRole('button', { name: 'Next leg' }).click();
  await expect(jump.locator('option:checked')).toHaveText('6. US 1');
  await jump.selectOption({ label: '13. Fenway Park · Brookline Avenue' });
  await expect(jump).toHaveValue('12');
  await chooser.selectOption('austin');
  await expect(page.getByRole('navigation', { name: 'Austin mission' })).toBeVisible();
  await expect(jump.locator('option:checked')).toHaveText('1. 7802 Jenner Cove');
  await jump.selectOption({ label: '9. Research Boulevard south' });
  await page.getByRole('button', { name: 'Next leg' }).click();
  await expect(jump.locator('option:checked')).toHaveText('10. 11570 Research Boulevard');
  await chooser.selectOption('sodertalje');
  await expect(page.getByRole('navigation', { name: 'Södertälje mission' })).toBeVisible();
  await expect(jump.locator('option:checked')).toHaveText('1. E4/E20 south · Moraberg');
  await jump.selectOption({ label: '2. E20 · Saltskog Östra' });
  await page.getByRole('button', { name: 'Next leg' }).click();
  await expect(jump.locator('option:checked')).toHaveText('3. Exit to Scania');
  await jump.selectOption({ label: '8. Industrivägen 21' });
  await expect(jump).toHaveValue('7');
  await chooser.selectOption('davis');
  await expect(page.getByRole('navigation', { name: 'Davis mission' })).toBeVisible();
  await expect(jump.locator('option:checked')).toHaveText('1. Highway pass');
});

test('planner readings share typography and fit in narrow cards', async ({ page }) => {
  await page.goto('/#highway');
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
  await page.goto('/#highway');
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

test('mission completion celebrates, dims the scene and offers a centered reset', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/#highway');
  const map = page.getByRole('navigation', { name: 'Davis mission' });
  const jump = map.getByLabel('Jump to leg');
  const next = map.getByRole('button', { name: 'Next leg' });
  const previous = map.getByRole('button', { name: 'Previous leg' });
  const reset = page.getByRole('button', { name: 'Reset mission' });
  const scene = page.locator('.highway-figure');
  const canvas = scene.locator('canvas');
  await jump.selectOption({ label: '10. Freeway return' });
  await expect(next).toBeEnabled();
  await expect(reset).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('.story-playback').click();
  await expect(page.getByText('Mission complete!')).toBeVisible({ timeout: 100_000 });
  await expect(scene.locator('.mission-confetti')).toBeVisible();
  await expect(scene.locator('.mission-confetti g').first()).toHaveCSS(
    'animation-name',
    'mission-confetti-fall',
  );
  await expect(canvas).toHaveCSS('filter', 'grayscale(1) brightness(0.48)');
  await expect(scene.locator('.mission-completion')).toHaveCSS('opacity', '1');
  await expect(next).toBeDisabled();
  await expect(previous).toBeDisabled();
  await expect(jump).toBeDisabled();
  const controlStyle = await previous.evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, opacity: style.opacity };
  });
  await expect(map.locator('svg').first()).toHaveCSS('background-color', controlStyle.background);
  await expect(map.locator('svg').first()).toHaveCSS('opacity', controlStyle.opacity);
  const mutedColor = await jump.evaluate((element) => getComputedStyle(element).color);
  await expect(map.locator('svg > polyline')).toHaveCSS('stroke', mutedColor);
  await expect(map.locator('svg > circle')).toHaveCSS('fill', mutedColor);
  await expect(page.locator('.highway-visibility-trigger')).toBeDisabled();
  await expect(page.locator('.highway-visibility-drawer')).toBeHidden();
  await page.locator('.story-playback').click();

  for (const viewport of [
    { width: 1366, height: 850 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    if (viewport.width < 640) {
      const visibility = scene.getByRole('button', { name: 'Scene visibility' });
      const metrics = scene.getByRole('button', { name: 'Show metrics' });
      await expect(visibility).toBeDisabled();
      await expect(metrics).toBeDisabled();
      for (const property of ['background-color', 'color', 'border-color']) {
        await expect(metrics).toHaveCSS(
          property,
          await visibility.evaluate(
            (button, property) => getComputedStyle(button).getPropertyValue(property),
            property,
          ),
        );
      }
    }
    await expect
      .poll(() =>
        scene.evaluate((figure) => {
          const surface = figure.querySelector('canvas').getBoundingClientRect();
          const button = figure.querySelector('.mission-completion').getBoundingClientRect();
          return Math.max(
            Math.abs(button.x + button.width / 2 - (surface.x + surface.width / 2)),
            Math.abs(button.y + button.height / 2 - (surface.y + surface.height / 2)),
          );
        }),
      )
      .toBeLessThan(1);
    const [banner, button] = await scene
      .locator('.mission-completion > *')
      .evaluateAll((elements) =>
        elements.map((element) => element.getBoundingClientRect().toJSON()),
      );
    expect(banner.y + banner.height).toBeLessThan(button.y);
    expect(banner.width).toBeCloseTo(button.width, 1);
    expect(banner.x).toBeCloseTo(button.x, 1);
  }

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(scene.locator('.mission-confetti')).toBeHidden();
  await reset.click();
  await expect(reset).toHaveCount(0);
  await expect(canvas).toHaveCSS('filter', 'none');
  await expect(jump).toHaveValue('0');
  await expect(jump).toBeEnabled();
  await expect(map.locator('svg').first()).toHaveCSS('opacity', '1');
  await expect(map.locator('svg > polyline')).not.toHaveCSS('stroke', mutedColor);
  await expect(previous).toBeDisabled();
  await expect(next).toBeEnabled();
  await expect(scene.getByRole('button', { name: 'Show metrics' })).toBeEnabled();
});

test('Minimap toggles the entire mission box on desktop and mobile', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 760 });
  await page.goto('/#highway');
  const panel = page.locator('.highway-visibility-drawer');
  await page.locator('.highway-visibility-trigger').click();
  await expect(panel).toBeVisible();
  const mission = page.getByRole('navigation', { name: 'Davis mission' });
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
  await page.goto('/#highway');
  const mission = page.getByRole('navigation', { name: 'Davis mission' });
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
  await page.goto('/#highway');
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
      .locator(
        '.lucide, .highway-cost-track, .highway-cost-primary, .highway-cost-caret',
      )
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
  await page.getByRole('button', { name: 'About the cost function' }).click();
  const about = page.locator('#highway-about');
  await expect(about.getByText('Orange markers', { exact: false })).toBeVisible();
});

test('planner info icon matches the heading capital height and alignment', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/#highway');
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
      const trigger = element.parentElement;
      trigger.before(baseline);
      const baselineY = baseline.getBoundingClientRect().bottom;
      const cap = document.createElement('span');
      cap.style.cssText = 'position: absolute; block-size: 1cap;';
      trigger.parentElement.append(cap);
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
