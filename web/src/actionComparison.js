function dot(left, right) {
  return left.reduce((sum, value, i) => sum + value * right[i], 0);
}

function orthonormalize(modes) {
  const basis = [];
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

export function compareActionModels(drive, bank, rate) {
  const { actions, speed } = drive;
  const frames = actions.length;
  const cubic = orthonormalize(
    bank.modes.slice(0, 4).map((mode) => actions.map((_, t) => mode[2 * t])),
  );
  const complex = orthonormalize(legendreModes(frames, Math.min(20, frames - 2)));
  const referencePath = rolloutActions(actions, speed, rate);
  const models = [cubic.slice(0, 2), complex, cubic].map((basis) => {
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
