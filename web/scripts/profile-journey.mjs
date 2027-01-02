// Run from web/ after building. Pass a deployed story URL to profile that build instead.
import { chromium } from 'playwright';
import { preview } from 'vite';

const all = process.argv.includes('--all');
const target = process.argv.slice(2).find((arg) => arg !== '--all');
const server = target
  ? null
  : await preview({
      base: '/kinegami/',
      preview: { host: '127.0.0.1', port: 4191, strictPort: true },
    });
let browser;
try {
  const url = new URL(target ?? 'http://127.0.0.1:4191/kinegami/');
  url.hash = 'journey';
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
  const page = await browser.newPage({
    viewport: { width: 1366, height: 850 },
    reducedMotion: 'no-preference',
  });
  page.on('pageerror', (error) => console.error(error));
  await page.addInitScript(() => {
    // The animation callback can fire while playback is starved of simulation
    // results. Count actual foreground redraws independently of that callback.
    const stats = (window.driveStats = { paints: [], steps: [], strokes: 0 });
    stats.batches = [];
    for (const gl of [WebGLRenderingContext, WebGL2RenderingContext]) {
      const draw = gl.prototype.drawElements;
      gl.prototype.drawElements = function (mode, count, type) {
        // Two triangles per segment, 50 segments per five-second candidate.
        if (type === this.UNSIGNED_INT && count >= 30000 && count % 300 === 0)
          stats.batches.push(count / 300);
        return draw.apply(this, arguments);
      };
    }
    const stroke = CanvasRenderingContext2D.prototype.stroke;
    CanvasRenderingContext2D.prototype.stroke = function (path) {
      if (path instanceof Path2D) stats.strokes++;
      return stroke.apply(this, arguments);
    };
    const arc = CanvasRenderingContext2D.prototype.arc;
    CanvasRenderingContext2D.prototype.arc = function () {
      if (this.canvas.classList.contains('highway-cost-dots')) stats.costMarks++;
      return arc.apply(this, arguments);
    };
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.classList.contains('highway-cost-dots')) stats.costMarks = 0;
      if (this.canvas.dataset?.renderer === 'pixi') stats.paints.push(performance.now());
      return clear.apply(this, args);
    };
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        if (!String(args[0]).includes('mission.worker')) return;
        this.addEventListener('message', ({ data }) => {
          if (Number.isFinite(data.stepMs)) {
            stats.steps.push({
              at: performance.now(),
              ms: data.stepMs,
              paths: data.plan?.paths.length,
            });
          }
        });
      }
    };
  });
  await page.goto(url.href);
  if (all) {
    const toggle = page.locator('.highway-visibility-trigger');
    await toggle.click();
    const drawer = page.locator('.highway-visibility-drawer');
    for (const name of [
      'Candidate trajectories',
      'Infeasible trajectories',
      'Smoothed reference',
    ]) {
      const layer = drawer.getByRole('button', { name, exact: true });
      if ((await layer.getAttribute('aria-pressed')) !== 'true') await layer.click();
    }
    await toggle.click();
  }
  await page.waitForFunction(() => window.driveStats.steps.length >= 5);
  const started = await page.evaluate(() => {
    window.driveStats.strokes = 0;
    window.driveStats.batches = [];
    return performance.now();
  });
  await page.waitForTimeout(8200);
  const { paints, steps, renderer, strokes, costMarks, expectedMarks, batches } =
    await page.evaluate(() => {
      const canvas = document.querySelector('.highway-figure section[aria-hidden] canvas');
      const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        ...window.driveStats,
        expectedMarks:
          Number(document.querySelector('.highway-cost-dots')?.dataset.count) *
          document.querySelectorAll('[data-cost-term]').length,
        renderer: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
      };
    });
  const samples = steps.filter((s) => s.at >= started);
  const times = paints.filter((t) => t >= started);
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  if (samples.length < 2 || !gaps.length) throw Error('Insufficient playback samples');
  function percentile(values, p) {
    const sorted = [...values].sort((a, b) => a - b);
    return +sorted[Math.floor(sorted.length * p)].toFixed(2);
  }
  console.log({
    url: url.href,
    renderer,
    allLayers: all,
    strokes,
    redraws: times.length,
    meshDraws: batches.length,
    medianMeshPaths: batches.length ? percentile(batches, 0.5) : 0,
    costMarks,
    expectedMarks,
    p95WorkerMs: percentile(
      samples.map((s) => s.ms),
      0.95,
    ),
    firstWorkerResultMs: Math.round(steps[0].at),
    stepsPerSecond: +(((samples.length - 1) * 1000) / (samples.at(-1).at - samples[0].at)).toFixed(
      2,
    ),
    medianWorkerMs: percentile(
      samples.map((s) => s.ms),
      0.5,
    ),
    medianDisplayCandidates: percentile(
      samples.map((s) => s.paths),
      0.5,
    ),
    p95PaintGapMs: percentile(gaps, 0.95),
    gapsOver50Ms: gaps.filter((t) => t > 50).length,
  });
} finally {
  await browser?.close();
  server?.httpServer.close();
}
