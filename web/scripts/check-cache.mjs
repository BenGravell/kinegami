// Run after a production build, with PLAYWRIGHT_CHANNEL=msedge if needed.
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { preview } from 'vite';

const dist = new URL('../dist/', import.meta.url);
const worker = await readFile(new URL('sw.js', dist), 'utf8');
const allTiles = (await readdir(new URL('assets/', dist))).filter((name) => name.endsWith('.vec'));
let revision = 1;
const server = await preview({
  root: fileURLToPath(new URL('../', import.meta.url)),
  configFile: false,
  base: '/kinegami/',
  preview: { host: '127.0.0.1', port: 4198 },
  plugins: [
    {
      name: 'test-update',
      configurePreviewServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url !== '/kinegami/sw.js') return next();
          res.setHeader('Content-Type', 'text/javascript');
          res.end(worker + '\n// revision ' + revision);
        });
      },
    },
  ],
});
const root = server.resolvedUrls.local[0];
let browser;
try {
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.error(error.message));
  page.on('requestfailed', (request) => console.log('failed', request.url()));
  context.on('response', (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url());
  });
  await page.goto(root + '#journey');
  await page.locator('.highway-figure > canvas').waitFor();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const stores = ['assets', 'scenery'].map((name) => 'kinegami:' + root + ':' + name);
  const cached = (name) =>
    page.evaluate(
      async (name) => (await (await caches.open(name)).keys()).map((key) => key.url),
      name,
    );
  await expect
    .poll(() => cached(stores[0]))
    .toEqual(
      expect.arrayContaining(
        [
          /RoadPlanner-/,
          /mission.worker-/,
          /route.worker-/,
          /story-paths.bin-/,
          /index-.*js$/,
          /index-.*css$/,
        ].map((pattern) => expect.stringMatching(pattern)),
      ),
    );
  await expect
    .poll(() => cached(stores[1]))
    .toEqual(
      expect.arrayContaining(
        [/\.vec$/, /\.webp$/].map((pattern) => expect.stringMatching(pattern)),
      ),
    );
  const saved = await cached(stores[1]);
  assert(saved.length < 96);
  console.log('First visit cached', saved.length, 'tiles');
  await context.setOffline(true);
  await page.reload();
  await page.locator('.highway-figure > canvas').waitFor({ timeout: 8000 });
  assert(
    await page.evaluate(
      async (url) => (await fetch(url)).ok,
      saved.find((name) => name.endsWith('.vec')),
    ),
  );
  console.log('Offline reload passed');
  await context.setOffline(false);
  const tiles = allTiles.filter((tile) => !saved.includes(root + 'assets/' + tile));
  await page.evaluate(
    async (tiles) => {
      for (const tile of tiles) await (await fetch('./assets/' + tile)).arrayBuffer();
    },
    tiles.slice(0, 100),
  );
  await expect.poll(() => cached(stores[1])).toContain(root + 'assets/' + tiles[99]);
  await expect.poll(async () => (await cached(stores[1])).length).toBe(96);
  assert(!(await cached(stores[1])).includes(root + 'assets/' + tiles[0]));
  console.log('Tile limit passed');
  revision++;
  await page.evaluate(async (name) => {
    await (await caches.open(name)).put('./assets/obsolete.js', new Response('old'));
    await (await navigator.serviceWorker.ready).update();
  }, stores[0]);
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.ready).waiting);
  await page.close();
  const next = await context.newPage();
  await next.goto(root);
  await next.waitForFunction(
    async (name) => !(await (await caches.open(name)).match('./assets/obsolete.js')),
    stores[0],
    { timeout: 8000 },
  );
  assert(
    await next.evaluate(
      async (name) => (await (await caches.open(name)).keys()).length > 0,
      stores[1],
    ),
  );
  console.log('Update cleanup passed');
} finally {
  await browser?.close();
  await server.close();
}
