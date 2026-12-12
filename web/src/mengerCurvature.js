// Signed reciprocal circumradius, assigned to the middle of three positions.
export function mengerCurvature(a, b, c) {
  const ab = [b[0] - a[0], b[1] - a[1]];
  const bc = [c[0] - b[0], c[1] - b[1]];
  const ac = [c[0] - a[0], c[1] - a[1]];
  const denominator = Math.hypot(...ab) * Math.hypot(...bc) * Math.hypot(...ac);
  return denominator ? (2 * (ab[0] * bc[1] - ab[1] * bc[0])) / denominator : null;
}

// Linear interpolation and one-sided extrapolation from the nearest two estimates.
export function interpolateCurvature(estimates, time) {
  if (!estimates.length) return null;
  if (estimates.length === 1) return estimates[0].curvature;
  const between = (a, b) =>
    a.curvature + ((time - a.time) / (b.time - a.time)) * (b.curvature - a.curvature);
  if (time <= estimates[0].time) return between(estimates[0], estimates[1]);
  for (let i = 1; i < estimates.length; i++) {
    const previous = estimates[i - 1];
    const next = estimates[i];
    if (time <= next.time) {
      return between(previous, next);
    }
  }
  return between(estimates.at(-2), estimates.at(-1));
}
