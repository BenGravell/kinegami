function dot(left, right) {
  return left.reduce((sum, value, i) => sum + value * right[i], 0);
}

function orthonormalize(modes, basis = []) {
  for (const mode of modes) {
    let residual = mode;
    for (const vector of basis) {
      const projection = dot(residual, vector);
      residual = residual.map((value, i) => value - projection * vector[i]);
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

function fit(series, basis) {
  // A complete basis projects every recorded frame onto itself exactly.
  if (basis.length === series.length) return series;
  const coefficients = basis.map((mode) =>
    [0, 1].map((channel) =>
      dot(
        mode,
        series.map((pair) => pair[channel]),
      ),
    ),
  );
  return series.map((_, t) =>
    [0, 1].map((channel) =>
      basis.reduce((sum, mode, i) => sum + mode[t] * coefficients[i][channel], 0),
    ),
  );
}

export { rolloutActions } from './rollout.js';
import { rolloutActions } from './rollout.js';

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
  const models = degrees.map((degree) => {
    const basis = (degree <= 3 ? cubic : complex).slice(0, degree + 1);
    const fitted = fit(actions, basis);
    const path = rolloutActions(fitted, speed, rate);

    return {
      xyPath: fit(referencePath, basis),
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
  const { times, path } = samplePairs(drive.actions, count);
  return { times, path: rolloutActions(path, drive.speed, rate) };
}

export function meanGap(reference, path) {
  return (
    reference.reduce((sum, [x, y], i) => sum + Math.hypot(x - path[i][0], y - path[i][1]), 0) /
    reference.length
  );
}

export function comparePayloads(drive, bank, rate) {
  // Every pair costs eight bytes. Actions reserve two pairs for the initial state.
  const frames = drive.actions.length;
  const budgets = [2, 3, 4, 5, 6, 8, 10, 14, 18, 23, 33, 41].filter((n) => n < frames);
  budgets.push(frames);
  const degrees = [...new Set(budgets.flatMap((n) => [n - 1, n - 3]).filter((d) => d >= 0))];
  const { models, referencePath } = compareActionModels(drive, bank, rate, degrees);
  const byDegree = new Map(degrees.map((degree, i) => [degree, models[i]]));
  return budgets.map((pairs) => {
    const xyDegree = pairs - 1;
    const actionPairs = pairs - 2;
    const actionDegree = actionPairs ? actionPairs - 1 : null;
    const sampled = actionPairs ? replaySamples(drive, rate, actionPairs).path : null;
    return {
      xyDegree,
      actionDegree,
      bytes: pairs * 2 * Float32Array.BYTES_PER_ELEMENT,
      polynomial: byDegree.get(actionDegree)?.meanGap ?? null,
      positions: meanGap(referencePath, samplePairs(referencePath, pairs).path),
      xyPolynomial: meanGap(referencePath, byDegree.get(xyDegree).xyPath),
      sampled: sampled ? meanGap(referencePath, sampled) : null,
    };
  });
}
