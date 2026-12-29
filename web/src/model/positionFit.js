function dot(left, right) {
  return left.reduce((sum, value, i) => sum + value * right[i], 0);
}

function orthonormalize(mode, basis) {
  let residual = mode;
  for (let pass = 0; pass < 2; pass++) {
    for (const vector of basis) {
      const projection = dot(residual, vector);
      residual = residual.map((value, i) => value - projection * vector[i]);
    }
  }
  const norm = Math.hypot(...residual);
  basis.push(residual.map((value) => value / norm));
}

function positionModes(frames, pairs) {
  // Both residuals start at order two because position and velocity are known.
  const time = Array.from({ length: frames }, (_, t) => t / (frames - 1));
  const basis = [];
  let next = time.map((t) => t * t);
  for (let n = 0; n < pairs; n++) {
    // A second pass keeps the highest degrees orthogonal near the frame count.
    orthonormalize(next, basis);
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

export function fitPosition({ path, speed }, rate, degree) {
  // The starting pose and velocity already fix the constant and linear terms.
  const baseline = path.map((_, t) => (speed * t) / rate);
  const residual = path.map(([x, y], t) => [x - baseline[t], y]);
  const { values, coefficients } = fit(residual, positionModes(path.length, degree - 1));
  return {
    path: values.map(([x, y], t) => [x + baseline[t], y]),
    coefficients,
  };
}

// Estimate the controls at each interior frame from the adjacent displacements.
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
