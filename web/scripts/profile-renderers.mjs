// From web/, run npm run build -- --minify false, then node scripts/profile-renderers.mjs.
// The local response wrapper drives the same camera path through the planner.
import { chromium } from 'playwright';
import console from 'node:console';
import { mkdir, writeFile } from 'node:fs/promises';
import process from 'node:process';
import { preview } from 'vite';

const output = '.tools/renderers';
const scenes = [
  ['rotated', 1586, 410, 2.1, 0.38],
  ['forest', 5726, -4002, 2.1, 0],
  ['city', 2180, -2770, 2.1, 0],
  ['overview', 2000, -2650, 0.054, 0],
  ['close', 2688, 461, 6, -0.4],
];
const frames = Number(process.env.PROFILE_FRAMES || 60);
function measure({ x, y, scale, angle, frames }) {
  const { args, draw } = globalThis.plannerProfile;
  const camera = args[8];
  const ctx = args[0];
  Object.assign(camera, {
    x,
    y,
    scale,
    angle,
    manual: true,
    radius: Math.hypot(camera.width / 2, camera.height / 2) / scale,
  });
  const render = () => {
    ctx.resetTransform();
    draw(...args);
  };
  render();
  return async function sample() {
    const gaps = [];
    let previous;
    for (let i = 0; i < frames + 10; i++) {
      const time = await new Promise(globalThis.requestAnimationFrame);
      if (i >= 10) gaps.push(time - previous);
      previous = time;
      camera.x = x + Math.sin(i * 0.18) * 36;
      camera.y = y + Math.cos(i * 0.18) * 12;
      render();
    }
    camera.x = x;
    camera.y = y;
    render();
    gaps.sort((a, b) => a - b);
    const at = (p) => Number(gaps[Math.ceil(p * gaps.length) - 1].toFixed(1));
    return { median: at(0.5), p95: at(0.95), max: at(1) };
  };
}

await mkdir(output, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1' } });
let browser;
try {
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
  const results = [];
  const engine = 'pixi';
  const page = await browser.newPage({
    viewport: { width: 1366, height: 850 },
    reducedMotion: 'reduce',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/RoadPlanner-*.js', async (route) => {
    const response = await route.fetch();
    const text = await response.text();
    const declaration = 'function drawPlanner(';
    if (!text.includes(declaration)) throw Error('Build with --minify false first');
    const body = text.replace(
      declaration,
      `
        function drawPlanner(...args) {
          window.plannerProfile = { args, draw: originalDraw };
          originalDraw(...args);
        }
        function originalDraw(`,
    );
    await route.fulfill({ response, body });
  });
  await page.goto(server.resolvedUrls.local[0] + '#highway');
  const canvas = page.locator('.highway-figure > canvas');
  await page.locator('canvas[data-renderer="' + engine + '"]').waitFor();
  await page.getByRole('button', { name: 'Show all Stockholm' }).click();
  for (const [scene, x, y, scale, angle] of scenes) {
    const sample = await page.evaluateHandle(measure, { x, y, scale, angle, frames });
    await page.waitForTimeout(1200);
    const stats = await sample.evaluate((run) => run());
    await sample.dispose();
    await page.waitForTimeout(250);
    await canvas.screenshot({ path: output + '/' + engine + '-' + scene + '.png' });
    results.push({ engine, scene, ...stats });
    console.log(results.at(-1));
  }
  if (errors.length) throw Error(errors.join('\n'));
  await page.close();
  console.table(results);
  await writeFile(
    output + '/timings.json',
    JSON.stringify({ browser: browser.version(), frames, results }, null, 2),
  );
} finally {
  await browser?.close();
  await server.close();
}
