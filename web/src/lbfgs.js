// Limited-memory BFGS with finite-difference gradients and backtracking.
export function minimizeLBFGS(initial, evaluate, iterations = 8) {
  const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
  const gradient = (x) =>
    x.map((value, i) => {
      const h = 1e-4 * Math.max(1, Math.abs(value));
      const plus = x.slice();
      const minus = x.slice();
      plus[i] += h;
      minus[i] -= h;
      return (evaluate(plus) - evaluate(minus)) / (2 * h);
    });
  let x = initial.slice();
  let value = evaluate(x);
  let g = gradient(x);
  const history = [];
  for (let iteration = 0; iteration < iterations; iteration++) {
    let q = g.slice();
    const alphas = [];
    for (let i = history.length - 1; i >= 0; i--) {
      const { s, y, rho } = history[i];
      const alpha = rho * dot(s, q);
      alphas[i] = alpha;
      q = q.map((v, j) => v - alpha * y[j]);
    }
    const last = history.at(-1);
    const scale = last ? dot(last.s, last.y) / dot(last.y, last.y) : 1;
    let direction = q.map((v) => v * scale);
    for (let i = 0; i < history.length; i++) {
      const { s, y, rho } = history[i];
      const beta = rho * dot(y, direction);
      direction = direction.map((v, j) => v + s[j] * (alphas[i] - beta));
    }
    direction = direction.map((v) => -v);
    const slope = dot(g, direction);
    if (!Number.isFinite(slope) || slope >= -1e-10) break;
    let step = Math.min(1, 1 / Math.max(1, Math.sqrt(dot(direction, direction))));
    let next;
    let nextValue;
    for (let search = 0; search < 16; search++) {
      next = x.map((v, i) => v + step * direction[i]);
      nextValue = evaluate(next);
      if (Number.isFinite(nextValue) && nextValue <= value + 1e-4 * step * slope) break;
      step *= 0.5;
      next = null;
    }
    if (!next) break;
    const nextGradient = gradient(next);
    const s = next.map((v, i) => v - x[i]);
    const y = nextGradient.map((v, i) => v - g[i]);
    const curvature = dot(s, y);
    if (curvature > 1e-10) {
      history.push({ s, y, rho: 1 / curvature });
      if (history.length > 5) history.shift();
    }
    x = next;
    value = nextValue;
    g = nextGradient;
  }
  return x;
}
