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
    await page.locator('.story-cover-coefficients td').last().waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page
      .locator('.story-cover-coefficients tbody td:not(.story-cover-profile)')
      .evaluateAll((cells) => {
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
        '.story-cover h1, .story-cover .story-lead, .story-cover-art, .story-cover canvas, .story-cover-coefficients, .story-cover-coefficients th, .story-cover-coefficients td, .story-cover-coefficients svg',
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
  });
}
