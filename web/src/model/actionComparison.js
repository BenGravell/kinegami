function dot(left, right) {
  return left.reduce((sum, value, i) => sum + value * right[i], 0);
}

function orthonormalize(modes, basis = [], passes = 1) {
  for (const mode of modes) {
    let residual = mode;
    for (let pass = 0; pass < passes; pass++) {
      for (const vector of basis) {
        const projection = dot(residual, vector);
        residual = residual.map((value, i) => value - projection * vector[i]);
      }
    }
    const norm = Math.hypot(...residual);
    basis.push(residual.map((value) => value / norm));
  }
  return basis;
}

function legendreModes(frames, degree) {
  const time = Array.from({ length: frames }, (_, t) => (2 * t) / (frames - 1) - 1);
  const modes = [time.map(() => 1), time];
  for (let n = 2; n <= degree; n++) {
    const previous = modes[n - 1];
    const earlier = modes[n - 2];
    modes.push(time.map((x, i) => ((2 * n - 1) * x * previous[i] - (n - 1) * earlier[i]) / n));
  }
  return modes;
}

function positionModes(frames, pairs) {
  // Both residuals start at order two because position and velocity are known.
  const time = Array.from({ length: frames }, (_, t) => t / (frames - 1));
  const basis = [];
  let next = time.map((t) => t * t);
  for (let n = 0; n < pairs; n++) {
    // A second pass keeps the highest degrees orthogonal near the frame count.
    orthonormalize([next], basis, 2);
    const mode = basis.at(-1);
    next = time.map((t, i) => t * mode[i]);
  }
  return basis;
}

function fitChannel(series, basis) {
  const coefficients = basis.map((mode) => dot(mode, series));
  // A complete basis projects every recorded frame onto itself exactly.
  const values =
    basis.length === series.length
      ? series
      : series.map((_, t) => basis.reduce((sum, mode, i) => sum + mode[t] * coefficients[i], 0));
  return { values, coefficients };
}

function fit(series, basis) {
  const x = fitChannel(
    series.map((pair) => pair[0]),
    basis,
  );
  const y = fitChannel(
    series.map((pair) => pair[1]),
    basis,
  );
  return {
    values: x.values.map((value, t) => [value, y.values[t]]),
    coefficients: [...x.coefficients, ...y.coefficients],
  };
}

export { rolloutActions } from './rollout.js';
import { rollout, rolloutActions } from './rollout.js';

export function compareActionModels(drive, bank, rate, degrees = [1, 20, 3]) {
  const { actions, speed } = drive;
  const frames = actions.length;
  const cubic = orthonormalize(
    bank.modes.slice(0, 4).map((mode) => actions.map((_, t) => mode[2 * t])),
  );
  const complex = orthonormalize(legendreModes(frames, Math.min(20, frames - 2)));
  // Extend the orthogonal basis from the previous normalized mode. Evaluating
  // high-degree Legendre polynomials directly becomes ill-conditioned near 50.
  const maxDegree = Math.min(Math.max(...degrees), frames - 1);
  while (complex.length <= maxDegree) {
    const next = complex.at(-1).map((value, i) => value * ((2 * i) / (frames - 1) - 1));
    orthonormalize([next], complex);
  }
  const referencePath = rolloutActions(actions, speed, rate);
  // Subtract the known straight-line motion in metres before fitting. At the
  // same byte budget as degree d actions, XY can fit powers 2 through d + 2.
  const baseline = referencePath.map((_, t) => (speed * t) / rate);
  const residual = referencePath.map(([x, y], t) => [x - baseline[t], y]);
  const positionBasis = positionModes(frames, Math.min(maxDegree + 1, frames - 1));
  const models = degrees.map((degree) => {
    const basis = (degree <= 3 ? cubic : complex).slice(0, degree + 1);
    const { values: fitted, coefficients } = fit(actions, basis);
    const xy = fit(residual, positionBasis.slice(0, degree + 1));
    const path = rolloutActions(fitted, speed, rate);

    return {
      // With one free pair per noninitial frame the residual fit is exact.
      xyPath:
        degree + 1 >= frames - 1
          ? referencePath
          : xy.values.map(([x, y], t) => [x + baseline[t], y]),
      xyCoefficients: xy.coefficients,
      coefficients,
      fitted,
      path,
      terms: basis.length * 2,
      meanGap: meanGap(referencePath, path),
      endpointGap: Math.hypot(...referencePath.at(-1).map((value, k) => value - path.at(-1)[k])),
    };
  });
  return { referencePath, models };
}

export function samplePairs(series, count) {
  const times = Array.from({ length: count }, (_, i) =>
    count === 1 ? 0 : Math.round((i * (series.length - 1)) / (count - 1)),
  );
  const knots = times.map((t) => series[t]);
  if (count === 1) return { times, knots, path: series.map(() => knots[0]) };
  let i = 0;
  const path = series.map((_, t) => {
    if (t > times[i + 1]) i++;
    if (t === times[i + 1]) return knots[i + 1];
    const h = times[i + 1] - times[i];
    const u = (t - times[i]) / h;
    const v = 1 - u;
    return knots[i].map((value, k) => v * value + u * knots[i + 1][k]);
  });
  return { times, knots, path };
}

export function replaySamples(drive, rate, count) {
  // The final frame ends the drive, so its action has no duration.
  const intervals = drive.actions.length - 1;
  const actions = new Array(intervals);
  const times = [];
  let start = 0;
  for (let i = 1; i <= count; i++) {
    const end = Math.round((i * intervals) / count);
    times.push(start);
    let acceleration = 0;
    let curvature = 0;
    for (let t = start; t < end; t++) {
      acceleration += drive.actions[t][0];
      curvature += drive.actions[t][1];
    }
    const length = end - start;
    actions.fill([acceleration / length, curvature / length], start, end);
    start = end;
  }
  const { points } = rollout(drive.actions.length, (t) => actions[t], drive.speed, rate);
  return { times, path: points, actions };
}

// Estimate the controls at interior frames from the two adjacent displacements.
// At a polyline corner the change in speed and heading spans one frame.
export function inferControls(path, rate) {
  const steps = path.slice(1).map(([x, y], i) => {
    const dx = x - path[i][0];
    const dy = y - path[i][1];
    return { length: Math.hypot(dx, dy), heading: Math.atan2(dy, dx) };
  });
  return steps.slice(1).map((next, i) => {
    const previous = steps[i];
    const turn = next.heading - previous.heading;
    const distance = (next.length + previous.length) / 2;
    const curvature =
      previous.length && next.length ? Math.atan2(Math.sin(turn), Math.cos(turn)) / distance : 0;
    return [(next.length - previous.length) * rate ** 2, curvature];
  });
}

export function meanGap(reference, path) {
  return (
    reference.reduce((sum, [x, y], i) => sum + Math.hypot(x - path[i][0], y - path[i][1]), 0) /
    reference.length
  );
}

export function comparePayloads(drive, bank, rate) {
  // The starting state is shared. Each method gets the same number of float pairs.
  const frames = drive.actions.length;
  const budgets = [2, 3, 4, 5, 6, 8, 10, 12, 16, 21, 33, 41].filter((n) => n < frames - 1);
  budgets.push(frames - 1);
  const degrees = budgets.map((pairs) => pairs - 1);
  const { models, referencePath } = compareActionModels(drive, bank, rate, degrees);
  return budgets.map((pairs, i) => {
    const sampled = replaySamples(drive, rate, pairs);
    return {
      actionDegree: degrees[i],
      xyDegree: pairs + 1,
      positionsCount: pairs + 1,
      bytes: pairs * 2 * Float32Array.BYTES_PER_ELEMENT,
      polynomial: models[i].meanGap,
      positions: meanGap(referencePath, samplePairs(referencePath, pairs + 1).path),
      xyPolynomial: meanGap(referencePath, models[i].xyPath),
      sampled: meanGap(referencePath, sampled.path),
    };
  });
}
