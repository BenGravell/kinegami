import { test, expect } from '@playwright/test';

// CSS-pixel viewports: small and current phones, tablets, laptops, and desktops.
const viewports = [
  ['small phone', 320, 568],
  ['Galaxy S26', 360, 780],
  ['phone', 390, 844],
  ['large phone', 430, 932],
  ['phone landscape', 844, 390],
  ['tablet portrait', 768, 1024],
  ['tablet landscape', 1024, 768],
  ['laptop', 1366, 768],
  ['desktop', 1920, 1080],
];

for (const [name, width, height] of viewports) {
  test(`cover content fits: ${name} (${width}x${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/#cover');
    await expect(page.locator('.story-cover-actions .fit-plot')).toHaveCount(2);
    await expect(page.locator('.story-cover-coefficients')).toHaveCount(2);
    await expect(page.locator('.story-cover-coefficients td').last()).toHaveText(
      /^[+−]\d+\.\d{2}$/,
    );
    await page.evaluate(() => document.fonts.ready);
    await page.locator('.story-cover-coefficients tbody td').evaluateAll((cells) => {
      for (const cell of cells) cell.textContent = '−12.34';
    });
    const issues = await page.evaluate(() => {
      const story = document.querySelector('.story');
      const bounds = story.getBoundingClientRect();
      const actions = document.querySelector('.story-actions');
      const bottom =
        getComputedStyle(actions).position === 'fixed'
          ? actions.getBoundingClientRect().top
          : bounds.bottom;
      const nodes = document.querySelectorAll(
        '.story-cover h1, .story-cover .story-lead, .story-cover-art, .story-cover canvas, .story-cover-actions, .story-cover-action, .story-cover-action figcaption, .story-cover-action .fit-axis, .story-cover-coefficients, .story-cover-coefficients th, .story-cover-coefficients td',
      );
      return [...nodes].flatMap((element) => {
        const rect = element.getBoundingClientRect();
        const clipped =
          rect.left < bounds.left - 1 ||
          rect.right > bounds.right + 1 ||
          rect.top < bounds.top - 1 ||
          rect.bottom > bottom + 1;
        const overflow =
          element.scrollWidth > element.clientWidth + 1 ||
          (element.matches('td, th') && element.scrollHeight > element.clientHeight + 1);
        return clipped || overflow
          ? [
              `${element.tagName}.${element.className?.baseVal ?? element.className}: ${JSON.stringify(rect.toJSON())}, scroll ${element.scrollWidth}x${element.scrollHeight}, client ${element.clientWidth}x${element.clientHeight}`,
            ]
          : [];
      });
    });
    expect(issues).toEqual([]);
    const art = await page.locator('.story-cover-art').boundingBox();
    const actions = await page.locator('.story-cover-actions').boundingBox();
    expect(actions.y).toBeGreaterThanOrEqual(art.y + art.height - 1);
    for (const action of await page.locator('.story-cover-action').all()) {
      const plot = await action.locator('figure').boundingBox();
      const card = await action.locator('.story-cover-coefficients').boundingBox();
      expect(card.y).toBeGreaterThanOrEqual(plot.y + plot.height - 1);
      expect(await action.locator('th').allTextContents()).toEqual(['c0', 'c1', 'c2', 'c3']);
    }
  });
}
