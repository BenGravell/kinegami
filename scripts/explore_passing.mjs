// Straight-road sensitivity experiment. Run from repo root with Node 24.
// Historical cubic planner experiment. Set KINEGAMI_CUBIC_ROOT to a checkout
// before 04b1a42. Journey implements the later quintic planner.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// Match the initial Cartesian acceleration and arrive with zero acceleration.
function quintic(p, v, a, end, w, T) {
  const d = end - p - v * T - (a * T * T) / 2,
    e = (w - v - a * T) * T,
    f = -a * T * T;
  const b = 10 * d - 4 * e + f / 2,
    c = -15 * d + 7 * e - f,
    g = 6 * d - 3 * e + f / 2;
  return (t) => {
    if (t > T) return { p: end + w * (t - T), v: w, a: 0 };
    const u = t / T;
    return {
      p: p + t * (v + (t * a) / 2) + u ** 3 * (b + u * (c + u * g)),
      v: v + t * a + (u ** 2 * (3 * b + u * (4 * c + 5 * u * g))) / T,
      a: a + (u * (6 * b + u * (12 * c + 20 * u * g))) / (T * T),
    };
  };
}
const check = quintic(1, 2, -1, 10, 3, 3.2);
assert.deepEqual(check(0), { p: 1, v: 2, a: -1 });
for (const [key, value] of Object.entries({ p: 10, v: 3, a: 0 }))
  assert.ok(Math.abs(check(3.2)[key] - value) < 1e-10);

// Reuse the production lattice, limits and scoring. Carry the exact 0.1 s
// derivatives from the chosen path, independent of the UI's tick averages.
registerHooks({
  load(url, context, next) {
    if (!url.endsWith('/planner/cubicPlanner.js')) return next(url, context);
    const original = readFileSync(new URL(url), 'utf8');
    const source = original
      .replace(
        'for (const v of speeds) {',
        `
        if (bank.fast) for (const fast of [1.5,2.5]) {
          const ds = fast*(ego.speed*Math.cos(ego.heading)+limit)/2 + (ego.ax??0)*fast**2/12;
          connect({...target(ds,center),fast},limit,lane);
        }
        for (const v of speeds) {`,
      )
      .replace(
        'const X = cubicAxis',
        `
    const duration=bank.duration;
    const remaining = bank.deadline && lane === ego.goal ? ego.remaining : duration;
    const X = end.fast ? quintic(start.x,ego.speed*cos,ego.ax??0,end.x,speed,end.fast) : duration ? quintic(start.x,ego.speed*cos,ego.ax??0,end.x,speed,T) : cubicAxis`,
      )
      .replace(
        'const Y = cubicAxis',
        'const Y = duration ? quintic(start.y,ego.speed*sin,ego.ay??0,end.y,0,remaining) : cubicAxis',
      )
      .replace(
        'paths.push({ points, lane,',
        'paths.push({ ax:X(1/hz).a,ay:Y(1/hz).a,remaining,points,lane,',
      );
    assert.ok(
      source.includes('ax:X') &&
        source.includes('const Y = duration') &&
        source.includes('const X = end.fast') &&
        source.includes('if (bank.fast)'),
    );
    return { format: 'module', shortCircuit: true, source: quintic.toString() + '\n' + source };
  },
});
if (!process.env.KINEGAMI_CUBIC_ROOT)
  throw new Error('Set KINEGAMI_CUBIC_ROOT to a Kinegami checkout at 04b1a42^ for the historical cubic planner.');
const planner = (file) => pathToFileURL(resolve(process.env.KINEGAMI_CUBIC_ROOT, 'web/src/features/planner', file));
const { stepHighway } = await import(planner('roadPlanner.js'));
const bank = JSON.parse(readFileSync('data/models/continuous-speed-bank.json'));
const gaps = [20, 25, 30, 35, 40, 45];
for (const [mode, duration, deadline] of [
  ['fast', 3.2, true],
  ['legendre'],
  ['cubic'],
  ['q5', 5],
  ['q4.4', 4.4, true],
  ['q3.2', 3.2, true],
  ['q3.2-reset', 3.2],
]) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(mode)) continue;
  Object.assign(bank, { duration, deadline, fast: mode === 'fast' });
  const runs = [];
  for (const gap of gaps) {
    let state = {
      ego: { x: 0, y: 1.7, speed: 18, heading: 0 },
      road: { straight: true },
      traffic: [{ x: gap, lane: 1, speed: 11, targetSpeed: 11 }],
    };
    let cross,
      pass,
      early,
      peak = 0,
      unsafe = 0,
      emergency = 0;
    const workspace = [];
    for (let i = 1; i <= 80; i++) {
      state = stepHighway(bank, state, workspace, mode === 'legendre' ? mode : 'cubic');
      const {
        ego,
        plan: { best },
      } = state;
      if (duration && !best.emergency)
        Object.assign(ego, {
          ax: best.ax,
          ay: best.ay,
          goal: best.lane,
          remaining: best.remaining > 0.15 ? best.remaining - 0.1 : duration,
        });
      if (!best.safetyFeasible) unsafe++;
      if (best.emergency) emergency++;
      if (i === 10) early = +(1.7 - ego.y).toFixed(2);
      if (ego.y < 0) cross ??= i / 10;
      peak = Math.max(peak, Math.abs(ego.lateralAcceleration));
      if (ego.x > state.traffic[0].x + 5 && ego.y < 0) pass ??= i / 10;
      if (state.collision) break;
    }
    runs.push({
      gap,
      early,
      cross,
      pass,
      peak: +peak.toFixed(2),
      unsafe,
      emergency,
      collision: state.collision,
    });
  }
  console.log(mode, JSON.stringify(runs));
}
