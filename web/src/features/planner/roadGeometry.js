export const vehicleCurvatureLimit = 0.2;

export const roadCurvatureLimit = vehicleCurvatureLimit / 2;

function curvature(a, b, c) {
  const u = b.x - a.x,
    v = b.y - a.y,
    x = c.x - b.x,
    y = c.y - b.y;
  return (
    Math.abs(Math.atan2(u * y - v * x, u * x + v * y)) /
    Math.min(Math.hypot(u, v), Math.hypot(x, y))
  );
}

export function withinCurvatureLimit(samples) {
  return tightCorner(samples) === undefined;
}

export function tightCorner(samples) {
  const lane = samples.map((p) => ({
    x: p.x - p.offset * Math.sin(p.tangent),
    y: p.y + p.offset * Math.cos(p.tangent),
  }));
  for (let i = 1; i < samples.length - 1; i++) {
    for (const points of [samples, lane]) {
      if (!(curvature(points[i - 1], points[i], points[i + 1]) <= roadCurvatureLimit))
        return samples[i];
    }
  }
}

function lanePoints(samples) {
  return samples.map((p, i) => {
    const a = samples[Math.max(0, i - 2)],
      b = samples[Math.min(samples.length - 1, i + 2)];
    p.tangent = Math.atan2(b.y - a.y, b.x - a.x);
    return { x: p.x - p.offset * Math.sin(p.tangent), y: p.y + p.offset * Math.cos(p.tangent) };
  });
}

// Smooth only offending bends. A tapered window lets adjacent short map
// segments share a turn without introducing a kink where the correction ends.
export function radiusCorners(samples) {
  const n = samples.length;
  const affected = new Set();
  const kernel = Array.from({ length: 17 }, (_, i) => Math.exp(-((i - 8) ** 2) / 12.5));
  const sum = kernel.reduce((a, b) => a + b);
  for (let pass = 0; pass < 100; pass++) {
    const lane = lanePoints(samples);
    const weights = new Map();
    const reach = 20 + Math.floor(pass / 8) * 3;
    for (let i = 1; i < n - 1; i++) {
      const turn = samples[i + 1].tangent - samples[i].tangent;
      const yaw = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
      const bend = Math.max(
        yaw / Math.hypot(lane[i + 1].x - lane[i].x, lane[i + 1].y - lane[i].y),
        curvature(samples[i - 1], samples[i], samples[i + 1]),
        curvature(lane[i - 1], lane[i], lane[i + 1]),
      );
      // Leave headroom for interpolation and the changing lane normal.
      if (bend <= roadCurvatureLimit * (pass ? 0.93 : 1)) continue;
      affected.add(i);
      for (let j = Math.max(1, i - reach); j <= Math.min(n - 2, i + reach); j++) {
        const w = 0.5 + 0.5 * Math.cos((Math.PI * (j - i)) / reach);
        weights.set(j, Math.max(weights.get(j) ?? 0, w));
      }
    }
    if (!weights.size) break;
    const changes = [];
    // Reflect about fixed endpoints to retain full smoothing strength on short links.
    function at(i, key) {
      if (i < 0) return 2 * samples[0][key] - samples[-i][key];
      if (i >= n) return 2 * samples[n - 1][key] - samples[2 * n - 2 - i][key];
      return samples[i][key];
    }
    for (const [i, w] of weights) {
      const p = samples[i];
      let dx = 0,
        dy = 0,
        dd = 0;
      for (let j = 1; j <= Math.min(8, n - 1); j++) {
        dx += kernel[8 + j] * (at(i - j, 'x') + at(i + j, 'x') - 2 * p.x);
        dd += kernel[8 + j] * (at(i - j, 'offset') + at(i + j, 'offset') - 2 * p.offset);
        dy += kernel[8 + j] * (at(i - j, 'y') + at(i + j, 'y') - 2 * p.y);
      }
      changes.push([p, (w * dx) / sum, (w * dy) / sum, (w * dd) / sum]);
    }
    for (const [p, dx, dy, dd] of changes) {
      p.x += dx;
      p.y += dy;
      p.offset += dd;
    }
  }
  const lane = lanePoints(samples);
  const corners = [];
  for (const s of [...affected].sort((a, b) => a - b)) {
    const start = Math.max(0, s - 16),
      end = Math.min(n - 1, s + 16);
    if (start > (corners.at(-1)?.end ?? -1)) corners.push({ start, end });
    else corners.at(-1).end = end;
  }
  for (const { start, end } of corners) {
    for (let i = start; i <= end; i++) {
      const a = samples[Math.max(0, i - 1)],
        b = samples[Math.min(n - 1, i + 1)];
      samples[i].heading = Math.atan2(b.y - a.y, b.x - a.x);
    }
  }
  return corners.map(({ start, end }) => ({
    start,
    end,
    points: lane.slice(start, end + 1).map((p) => [p.x, p.y]),
  }));
}
