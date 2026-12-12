// Signed reciprocal circumradius, assigned to the middle of three positions.
export function mengerCurvature(a, b, c) {
  const ab = [b[0] - a[0], b[1] - a[1]];
  const bc = [c[0] - b[0], c[1] - b[1]];
  const ac = [c[0] - a[0], c[1] - a[1]];
  const denominator = Math.hypot(...ab) * Math.hypot(...bc) * Math.hypot(...ac);
  return denominator ? (2 * (ab[0] * bc[1] - ab[1] * bc[0])) / denominator : null;
}

// Linear interpolation between interior estimates, with nearest-value endpoint extension.
export function interpolateCurvature(estimates, time) {
  if (!estimates.length) return null;
  if (time <= estimates[0].time) return estimates[0].curvature;
  for (let i = 1; i < estimates.length; i++) {
    const previous = estimates[i - 1];
    const next = estimates[i];
    if (time <= next.time) {
      const fraction = (time - previous.time) / (next.time - previous.time);
      return previous.curvature + fraction * (next.curvature - previous.curvature);
    }
  }
  return estimates.at(-1).curvature;
}
