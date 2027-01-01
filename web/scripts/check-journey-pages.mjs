import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';
const server = await preview({
  base: '/kinegami/',
  preview: { host: '127.0.0.1', port: 4198, strictPort: true },
});
let browser;
try {
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const context = await browser.newContext();
  const page = await context.newPage();
  const urls = [],
    errors = [];
  page.on('pageerror', (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  page.on('response', (r) => {
    urls.push(r.url());
    if (r.status() >= 400) errors.push(r.url());
  });
  const root = 'http://127.0.0.1:4198/kinegami/';
  await page.goto(root);
  await page.waitForSelector('.story-cover');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  console.log('cover requests', urls.length);
  assert(!urls.some((url) => /RoadPlanner-|\.worker-|\.vec$|\d+-\d+-.*\.webp$/.test(url)));
  await page.goto(root + '#journey');
  const map = 'canvas[data-renderer="pixi"]';
  await page.waitForSelector(map);
  await page.waitForFunction(
    () => parseInt(document.querySelector('.highway-distance strong')?.textContent) > 0,
  );
  await page.locator('.story-playback').click();
  await page.locator('.highway-info-button').click();
  await page.getByRole('button', { name: 'Back to drive' }).click();
  await page.waitForFunction(async () =>
    (await caches.keys()).some((name) => name.endsWith(':scenery')),
  );
  const cached = await page.evaluate(async () =>
    (
      await Promise.all(
        (await caches.keys()).map(async (key) =>
          (await (await caches.open(key)).keys()).map((r) => r.url),
        ),
      )
    ).flat(),
  );
  console.log(
    'cached',
    cached.length,
    cached.filter((url) => url.includes('worker-')),
  );
  assert(cached.some((url) => url.includes('mission.worker-')));
  assert(cached.some((url) => url.includes('route.worker-')));
  assert.deepEqual(errors, []);
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector(map);
  await page.waitForFunction(
    () => parseInt(document.querySelector('.highway-distance strong')?.textContent) > 0,
  );
  assert.deepEqual(errors, []);
  console.log('Offline restart succeeded');
} finally {
  await browser?.close();
  server.httpServer.close();
}
