// From web/ run npm run build -- --minify false, then node scripts/profile-stockholm.mjs.
// Set PROFILE_SECONDS for a shorter sample, PROFILE_CPU=1 for CPU and GC attribution.
import { chromium } from 'playwright';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

const seconds = Number(process.env.PROFILE_SECONDS || 0);
const output = '.tools/stockholm';
await mkdir(output, { recursive: true });

// Instrument only the local browser response. Worker time is independent of
// the main-thread clock, so report its duration separately from draw timing.
function instrument(source) {
  const declaration = 'function drawPlanner(';
  if (!source.includes(declaration)) throw Error('Rebuild with --minify false');
  return source.replace(
    declaration,
    `
    function drawPlanner(...args){
      const t=performance.now();
      measuredDraw(...args);
      const {time,distance,car,stepMs,plan}=args[4];
      const p=window.profile;
      p.draws.push([t,performance.now()-t,time,car.x,car.y,car.heading]);
      if(time && time!==p.steps.at(-1)?.[0])
        p.steps.push([time,distance,stepMs,plan.paths.length,t]);
    }
    function measuredDraw(`,
  );
}

function observe() {
  const p = (window.profile = { draws: [], steps: [], long: [], frames: [] });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) p.long.push([entry.startTime, entry.duration]);
  }).observe({ type: 'longtask' });
  function frame() {
    p.frames.push(performance.now());
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function summary(p) {
  if (!p.steps.length) throw Error('No simulation updates observed');
  const start = p.steps[0][4],
    end = p.steps.at(-1)[4];
  const draws = p.draws.filter(([t]) => t >= start && t <= end);
  const gaps = (times) => times.slice(1).map((t, i) => t - times[i]);
  // Extra paints of an unchanged scene do not prove that interpolation worked.
  // Count a tick only if the camera moved before the next plan was displayed.
  const interpolated = new Set();
  for (let i = 1; i < draws.length; i++) {
    const [, , time, x, y, heading] = draws[i];
    const previous = draws[i - 1];
    if (
      time === previous[2] &&
      (x !== previous[3] || y !== previous[4] || heading !== previous[5])
    ) {
      interpolated.add(time);
    }
  }
  const drawGaps = gaps(draws.map(([t, d]) => t + d));
  function stats(values) {
    values.sort((a, b) => a - b);
    const at = (q) => values[Math.ceil(q * values.length) - 1]?.toFixed(2);
    return { n: values.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
  }
  console.log({
    browser: p.browser,
    complete: p.complete,
    seconds: (end - start) / 1000,
    metres: p.steps.at(-1)[1],
    intervals: p.steps.length - 1,
    intervalsWithCameraMotion: interpolated.size,
    drawGapsOver100ms: drawGaps.filter((gap) => gap > 100).length,
  });
  console.table({
    workerStep: stats(p.steps.map((s) => s[2])),
    canvas: stats(draws.map((d) => d[1])),
    drawGap: stats(drawGaps),
    simulationUpdateGap: stats(gaps(p.steps.map((s) => s[4]))),
    animationCallbackGap: stats(gaps(p.frames.filter((t) => t >= start && t <= end))),
    longTask: stats(p.long.filter(([t]) => t >= start && t <= end).map((l) => l[1])),
  });
}

const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL,
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--disable-logging'],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 850 },
    reducedMotion: 'reduce',
  });
  page.on('pageerror', console.error);
  await page.addInitScript(observe);
  // Serve local build files without a server or external network access.
  await page.context().route('**/*', async (route) => {
    const url = new URL(route.request().url());
    const file = resolve('dist', '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    if (url.origin !== 'http://localhost' || !file.startsWith(resolve('dist') + sep))
      return route.abort();
    if (/\/RoadPlanner-[^/]+\.js$/.test(url.pathname)) {
      return route.fulfill({
        contentType: 'application/javascript',
        body: instrument(await readFile(file, 'utf8')),
      });
    }
    await route.fulfill({ path: file });
  });
  await page.goto('http://localhost/#highway');
  await page.getByLabel('Mission route').selectOption('stockholm');
  await page.getByRole('navigation', { name: 'Stockholm mission' }).waitFor();
  const cdp = await page.context().newCDPSession(page);
  const events = [];
  if (process.env.PROFILE_CPU === '1') {
    cdp.on('Tracing.dataCollected', ({ value }) => {
      for (const e of value) {
        if (['MinorGC', 'MajorGC', 'stockholm-clock'].includes(e.name)) events.push(e);
      }
    });
    await cdp.send('Tracing.start', { categories: 'devtools.timeline,blink.user_timing,v8' });
    await page.evaluate(() => performance.mark('stockholm-clock'));
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.start');
  }
  await page.locator('.story-playback').click();
  if (seconds) {
    await page.waitForTimeout(seconds * 1000);
    if (!(await page.locator('.mission-finished').count())) {
      await page.locator('.story-playback').click();
    }
  } else await page.locator('.mission-finished').waitFor({ timeout: 1_000_000 });
  if (process.env.PROFILE_CPU === '1') {
    const { profile } = await cdp.send('Profiler.stop');
    const finished = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
    await cdp.send('Tracing.end');
    await finished;
    await writeFile(output + '/browser.cpuprofile', JSON.stringify(profile));
  }
  const p = await page.evaluate(() => ({
    ...window.profile,
    complete: !!document.querySelector('.mission-finished'),
  }));
  p.browser = browser.version();
  if (events.length) {
    const mark = events.find((e) => e.name === 'stockholm-clock');
    const origin =
      mark.ts / 1000 -
      (await page.evaluate(() => performance.getEntriesByName('stockholm-clock')[0].startTime));
    p.gc = events
      .filter((e) => e.tid === mark.tid && e.pid === mark.pid && e.dur)
      .map((e) => [e.ts / 1000 - origin, e.dur / 1000, e.name]);
    console.log('GC events', p.gc.length);
  }
  await writeFile(output + '/timings.json', JSON.stringify(p));
  summary(p);
} finally {
  await browser.close();
}
