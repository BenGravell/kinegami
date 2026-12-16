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

function fit(actions, basis) {
  const coefficients = basis.map((mode) =>
    [0, 1].map((channel) =>
      dot(
        mode,
        actions.map((pair) => pair[channel]),
      ),
    ),
  );
  return actions.map((_, t) =>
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
  const maxDegree = Math.min(Math.max(...degrees), frames - 2);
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
      fitted,
      path,
      terms: basis.length * 2,
      meanGap: meanGap(referencePath, path),
      endpointGap: Math.hypot(...referencePath.at(-1).map((value, k) => value - path.at(-1)[k])),
    };
  });
  return { referencePath, models };
}

// Solve the tridiagonal system for the second derivatives at the knots.
// Natural endpoints have zero second derivative, so no slopes need storing.
function secondDerivatives(times, values) {
  const upper = [0];
  const rhs = [0];
  const m = Array(times.length).fill(0);
  for (let i = 1; i < times.length - 1; i++) {
    const h = times[i] - times[i - 1];
    const g = times[i + 1] - times[i];
    const pivot = 2 * (h + g) - h * upper[i - 1];
    const slopeChange = (values[i + 1] - values[i]) / g - (values[i] - values[i - 1]) / h;
    upper[i] = g / pivot;
    rhs[i] = (6 * slopeChange - h * rhs[i - 1]) / pivot;
  }
  for (let i = times.length - 2; i > 0; i--) m[i] = rhs[i] - upper[i] * m[i + 1];
  return m;
}

export function samplePairs(series, count, spline = false) {
  const times = Array.from({ length: count }, (_, i) =>
    count === 1 ? 0 : Math.round((i * (series.length - 1)) / (count - 1)),
  );
  const knots = times.map((t) => series[t]);
  if (count === 1) return { knots, path: series.map(() => knots[0]) };
  const m =
    spline &&
    [0, 1].map((k) =>
      secondDerivatives(
        times,
        knots.map((pair) => pair[k]),
      ),
    );
  let i = 0;
  const path = series.map((_, t) => {
    if (t > times[i + 1]) i++;
    if (t === times[i + 1]) return knots[i + 1];
    const h = times[i + 1] - times[i];
    const u = (t - times[i]) / h;
    const v = 1 - u;
    return knots[i].map((value, k) => {
      const linear = v * value + u * knots[i + 1][k];
      return spline
        ? linear + (h * h * ((v ** 3 - v) * m[k][i] + (u ** 3 - u) * m[k][i + 1])) / 6
        : linear;
    });
  });
  return { knots, path };
}

export function meanGap(reference, path) {
  return (
    reference.reduce((sum, [x, y], i) => sum + Math.hypot(x - path[i][0], y - path[i][1]), 0) /
    reference.length
  );
}

export function comparePayloads(drive, bank, rate) {
  // One XY pair costs eight bytes. The rollout needs two pairs' worth of
  // starting state (x, y, heading, speed), then two coefficients per power.
  const frames = drive.actions.length;
  const samples = [2, 3, 4, 5, 6, 8, 10, 14, 18, 23, 33, 41].filter((n) => n < frames);
  samples.push(frames);
  const degrees = samples.slice(1).map((n) => n - 3);
  const { models, referencePath } = compareActionModels(drive, bank, rate, degrees);
  return samples.map((pairs, index) => {
    const model = models[index - 1];
    const error = (path) => meanGap(referencePath, path);
    const sampled = model && samplePairs(drive.actions, pairs - 2).path;
    return {
      degree: degrees[index - 1] ?? null,
      bytes: pairs * 2 * Float32Array.BYTES_PER_ELEMENT,
      coefficients: model?.terms ?? 0,
      polynomial: model?.meanGap ?? null,
      positions: error(samplePairs(referencePath, pairs).path),
      splines: error(samplePairs(referencePath, pairs, true).path),
      sampled: sampled ? error(rolloutActions(sampled, drive.speed, rate)) : null,
    };
  });
}
