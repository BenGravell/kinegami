// Regenerate the transparent road atlas after stockholm-corners.mjs.
// Run from web/ with Playwright Chromium installed.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { roadLevels, roadTile } from '../../../journey/src/features/planner/roadTiles.js';

const output = new URL('../../../journey/src/features/planner/atlas/', import.meta.url);
await mkdir(new URL('roads/', output), { recursive: true });
const root = fileURLToPath(new URL('../../../journey/', import.meta.url));
const server = await createServer({ root, server: { host: '127.0.0.1' } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls.local[0] + 'src/features/planner/roadTiles.js');
  await page.evaluate(async () => {
    const root = '/src/features/planner/';
    const { city, cityCorners, streetWidth } = await import(root + 'cityMap.js');
    const { surfacePath } = await import(root + 'streetProfiles.js');
    const { roadGutter } = await import(root + 'roadTiles.js');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const streets = [...city.streets, ...cityCorners];
    window.renderTile = ({ x, y, size, scale }) => {
      canvas.width = canvas.height = size * scale + 2 * roadGutter;
      ctx.translate(roadGutter, roadGutter);
      ctx.scale(scale, scale);
      ctx.translate(-x, -y);
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.fillStyle = ctx.strokeStyle = 'white';
      const margin = 12 + roadGutter / scale;
      for (const street of streets) {
        const { bounds, points } = street;
        if (
          bounds &&
          (bounds.left > x + size + margin ||
            bounds.right < x - margin ||
            bounds.top > y + size + margin ||
            bounds.bottom < y - margin)
        )
          continue;
        ctx.lineWidth = Math.max(streetWidth(street), 0.68 / scale);
        ctx.beginPath();
        ctx.moveTo(...points[0]);
        for (let k = 1; k < points.length; k++) ctx.lineTo(...points[k]);
        ctx.stroke();
        if (street.surface) ctx.fill(surfacePath(street));
      }
      return canvas.toDataURL('image/webp', 1).split(',')[1];
    };
  });
  for (const [level, { count }] of roadLevels.entries()) {
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < count; j++) {
        const tile = roadTile(level, i, j);
        const data = await page.evaluate((tile) => window.renderTile(tile), tile);
        await writeFile(new URL(tile.name + '.webp', output), Buffer.from(data, 'base64'));
      }
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
