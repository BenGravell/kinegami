// Run with Node 24 from repo root. Instrument proposal selection and retries in memory.
// Historical cubic planner experiment. Set KINEGAMI_CUBIC_ROOT to a checkout
// before 04b1a42. Journey implements the later quintic planner.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

// Frozen output of scripts/explore_cubic.py (speed change in m/s, residual in m).
const pairs = [
  [-6.333, -3.43],
  [-5.016, -1.123],
  [-3.522, -0.456],
  [-2.284, 0.083],
  [-1.116, 0.204],
  [-0.143, 0.043],
  [0.3, 0.432],
  [1.07, 0.836],
  [2.041, 1.065],
  [3.073, 1.547],
  [4.315, 2.07],
  [6.114, 1.922],
];
registerHooks({
  load(url, context, next) {
    if (url.endsWith('/planner/roadPlanner.js')) {
      const original = readFileSync(new URL(url), 'utf8');
      if (!original.includes('export function planHighway('))
        throw Error('Review planner entry point');
      const source =
        original.replace('export function planHighway(', 'function planOnce(') +
        `
        export function planHighway(bank, ...args) {
          const plan = planOnce(bank,...args);
          if (!bank.retry || (!plan.best.emergency && plan.best.safetyFeasible)) return plan;
          bank.retries++;
          bank.extra += plan.paths.length;
          return planOnce({...bank,indices:[0,1,2,3,4,5,6,7,8],pairs:[]},...args);
        }`;
      return { format: 'module', shortCircuit: true, source };
    }
    if (!url.endsWith('/planner/cubicPlanner.js')) return next(url, context);
    const original = readFileSync(new URL(url), 'utf8');
    const start = original.indexOf('    for (const v of speeds)');
    const end = original.indexOf('    if (!speeds.includes', start);
    if (start < 0 || end < start) throw Error('Review cubic proposal loop');
    const loop = original
      .slice(start, end)
      .replace('for (const v of speeds) {', 'for (const [i,v] of speeds.entries()) {')
      .replace(
        'const ds =',
        'if (residual && !(bank.indices.includes(i) || (bank.atLimit && v === limit))) continue; const ds =',
      );
    const learned = `
      for (const [dv, residual] of bank.pairs) {
        const v = Math.max(0,ego.speed + dv);
        const ds = T * (ego.speed + v) / 2 + residual;
        if (ds < 0) continue;
        for (const offset of [-0.35,0,0.35]) connect(target(ds,center+offset),v,lane);
      }`;
    return {
      format: 'module',
      shortCircuit: true,
      source: original.slice(0, start) + loop + learned + original.slice(end),
    };
  },
});
if (!process.env.KINEGAMI_CUBIC_ROOT)
  throw new Error('Set KINEGAMI_CUBIC_ROOT to a Kinegami checkout at 04b1a42^ for the historical cubic planner.');
const planner = (file) => pathToFileURL(resolve(process.env.KINEGAMI_CUBIC_ROOT, 'web/src/features/planner', file));
const { startMission, stepMission } = await import(planner('mission.js'));
const { randomHighway, stepHighway } = await import(planner('roadPlanner.js'));
const modes = {
  guarded: [[0, 4], pairs],
  targeted: [[0, 4], pairs],
  anchors: [[0, 4], []],
  full: [[0, 1, 2, 3, 4, 5, 6, 7, 8], []],
  control: [[1, 2, 3, 5, 6, 7], []],
  hybrid: [[2, 4, 6], pairs],
  learned: [[], pairs],
  thin: [[2, 4, 6], []],
};
console.log(
  'road mode starts ticks paths/tick retries infeasible emergency collisions metres/start meanAbsoluteDeltaA ms/tick',
);
for (const city of [false, true]) {
  const starts = city ? startMission().road.legs.length : 10;
  for (const [mode, [indices, proposals]] of Object.entries(modes)) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(mode)) continue;
    const bank = {
      retry: mode === 'guarded',
      retries: 0,
      extra: 0,
      atLimit: mode === 'guarded' || mode === 'targeted' || mode === 'anchors',
      frames: 51,
      sample_rate_hz: 10,
      indices,
      pairs: proposals,
    };
    let seed = 42,
      ticks = 0,
      paths = 0,
      unsafe = 0,
      crashes = 0,
      travel = 0,
      emergency = 0,
      change = 0;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const t = performance.now();
    for (let i = 0; i < starts; i++) {
      let state = city ? startMission(i) : randomHighway(random);
      const initial = state.ego.x;
      for (let j = 0; j < (city ? 50 : 100) && !state.complete; j++) {
        const prev = state.ego.longitudinalAcceleration;
        state = (city ? stepMission : stepHighway)(bank, state, [], 'cubic');
        if (j) change += Math.abs(state.ego.longitudinalAcceleration - prev);
        ticks++;
        paths += state.plan.paths.length;
        unsafe += Number(!state.plan.best.safetyFeasible);
        emergency += Number(state.plan.best.emergency);
        if (state.collision) {
          crashes++;
          break;
        }
      }
      travel += state.ego.x - initial;
    }
    console.log(
      city ? 'city' : 'hwy',
      mode,
      starts,
      ticks,
      Math.round((paths + bank.extra) / ticks),
      bank.retries,
      unsafe,
      emergency,
      crashes,
      (travel / starts).toFixed(2),
      (change / ticks).toFixed(3),
      ((performance.now() - t) / ticks).toFixed(2),
    );
  }
}
