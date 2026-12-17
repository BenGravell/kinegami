export default function plotBounds(layers, symmetric = false) {
  const points = layers.flat();
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const low = Math.min(0, ...ys);
  const high = Math.max(0, ...ys);
  if (symmetric) {
    const extent = Math.max(Math.abs(low), Math.abs(high)) * 1.06 || 1;
    const magnitude = 10 ** Math.floor(Math.log10(extent / 2));
    const step = [1, 2, 5, 10].find((n) => n * magnitude >= extent / 2) * magnitude;
    return [Math.min(...xs), -2 * step, Math.max(...xs), 2 * step];
  }
  const padding = (high - low || 1) * 0.06;
  return [Math.min(...xs), low - padding, Math.max(...xs), high + padding];
}
