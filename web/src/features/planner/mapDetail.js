// Smoothstep keeps the first and last frames of a transition continuous
// with the adjacent level, including when the zoom direction reverses.
export function blend(value, start, end) {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}
