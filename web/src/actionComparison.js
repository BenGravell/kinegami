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
    const gaps = referencePath.map(([x, y], i) => Math.hypot(x - path[i][0], y - path[i][1]));
    return {
      fitted,
      path,
      terms: basis.length * 2,
      meanGap: gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length,
      endpointGap: gaps.at(-1),
    };
  });
  return { referencePath, models };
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
    const frames = Array.from({ length: pairs }, (_, i) =>
      Math.round((i * (referencePath.length - 1)) / (pairs - 1)),
    );
    let segment = 0;
    const gaps = referencePath.map(([x, y], i) => {
      if (i > frames[segment + 1]) segment++;
      if (i === frames[segment + 1]) return 0;
      const start = frames[segment];
      const end = frames[segment + 1];
      const f = (i - start) / (end - start);
      const [ax, ay] = referencePath[start];
      const [bx, by] = referencePath[end];
      return Math.hypot(x - ax - f * (bx - ax), y - ay - f * (by - ay));
    });
    return {
      degree: degrees[index - 1] ?? null,
      bytes: pairs * 2 * Float32Array.BYTES_PER_ELEMENT,
      coefficients: model?.terms ?? 0,
      polynomial: model?.meanGap ?? null,
      positions: gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length,
    };
  });
}
