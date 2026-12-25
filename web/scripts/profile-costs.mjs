// Run from web/ after npm run build. Optional CHROMIUM_PATH selects a local binary.
import { chromium } from 'playwright';
import fs from 'node:fs';
import { build } from 'esbuild';
import { startMission, stepMission } from '../src/features/planner/mission.js';
import { candidateCostColors } from '../src/features/planner/candidateCostColors.js';
import bank from '../../data/models/continuous-speed-bank.json' with { type: 'json' };
const frames = [];
for (const leg of [0, 4]) {
  let s = startMission(leg, 'stockholm');
  for (let i = 0; i < 80; i++) {
    s = stepMission(bank, s);
    const paths = s.plan.paths.sort((a, b) => a.score - b.score),
      colors = candidateCostColors(paths);
    frames.push({
      paths: paths
        .filter((p) => p.safetyFeasible || p === s.plan.best)
        .map((p) => ({
          costTerms: p.costTerms,
          color: colors.get(p),
          best: p === s.plan.best,
          safe: p.safetyFeasible,
        })),
    });
  }
}
// Mount only the chart under the app theme. Generate all plans before timing.
const js = (
  await build({
    stdin: {
      contents: `
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Theme } from '@astryxdesign/core/theme';
import { themes, defaultThemeSlug } from './src/themes/instrument-theme';
import './src/themes/astryx-themes';
import CostSwarm from './src/features/planner/CostSwarm.jsx';
const root = createRoot(document.getElementById('root'));
// Count grouped dots without reading pixels or forcing canvas rasterization.
let dots = 0;
const arc = CanvasRenderingContext2D.prototype.arc;
CanvasRenderingContext2D.prototype.arc = function (...args) {
  dots++;
  return arc.apply(this, args);
};
window.bench = async (frames) => {
  const rows = frames.map(({ paths }) => ({
    selected: paths.find((p) => p.best),
    candidates: paths.filter((p) => p.safe),
    costColors: new Map(paths.map((p) => [p, p.color])),
  }));
  function render(props) {
    flushSync(() =>
      root.render(
        <Theme theme={themes[defaultThemeSlug]} mode="light">
          <section className="highway-panel">
            <section className="highway-metrics">
              <CostSwarm {...props} />
            </section>
          </section>
        </Theme>,
      ),
    );
  }
  const results = [];
  for (let i = 0; i < rows.length; i++) {
    await new Promise(requestAnimationFrame);
    dots = 0;
    const t = performance.now();
    render(rows[i]);
    const a = performance.now();
    // Flush pending style and layout separately from the React commit.
    const chart = document.querySelector('.highway-cost-chart');
    chart.getBoundingClientRect();
    const b = performance.now();
    results.push([
      a - t,
      b - a,
      b - t,
      dots,
    ]);
  }
  return results;
};
`,
      loader: 'jsx',
      resolveDir: process.cwd(),
    },
    bundle: true,
    loader: { '.css': 'empty' },
    jsx: 'automatic',
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
).outputFiles.find((f) => f.path.endsWith('.js') || f.path === '<stdout>').text;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
  await page.setContent('<html data-theme="light"><body><div id="root"></div></body></html>');
  await page.addStyleTag({
    path: 'dist/assets/' + fs.readdirSync('dist/assets').find((f) => f.endsWith('.css')),
  });
  await page.addScriptTag({ content: js });

  await page.evaluate((f) => window.bench(f), frames.slice(0, 20));
  console.log('Run, route, render ms, style/layout ms, combined ms, dot count (median/p95)');
  for (let i = 0; i < 3; i++) {
    const r = await page.evaluate((f) => window.bench(f), frames);
    const samples = [r.slice(0, 80), r.slice(80)];
    for (const sample of samples) {
      console.log(
        i,
        sample === samples[0] ? 'Freeway' : 'Local',
        sample[0]
          .map((_, k) =>
            [0.5, 0.95]
              .map((q) =>
                sample
                  .map((x) => x[k])
                  .sort((a, b) => a - b)
                  [Math.ceil(q * sample.length) - 1].toFixed(2),
              )
              .join('/'),
          )
          .join(' '),
      );
    }
  }
} finally {
  await browser.close();
}
