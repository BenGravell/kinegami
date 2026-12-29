export const vehicleCurvatureLimit = 0.2;
export const laneWidth = 3.4;

// Invert the midpoint speed and heading update used by model/rollout.js.
export function intervalAction(speed, nextSpeed, turn, hz) {
  const mean = (speed + nextSpeed) / 2;
  const curvature = mean > 0 ? (turn * hz) / mean : 0;
  return {
    acceleration: (nextSpeed - speed) * hz,
    curvature,
    lateralAcceleration: mean * mean * curvature,
  };
}
export const vehicleLimits = {
  braking: 6,
  acceleration: 3,
  lateral: 4,
  curvature: vehicleCurvatureLimit,
};

// Leave room for the front corners when tracking a single lane.
export const laneTrackingMargin = 0.45;
export const minimumInnerRadius = 7;
export const junctionWidth = 4.8;

// A circular bend's inside edge has radius R - halfWidth. Compare the
// reference curve to the corresponding limit before offsetting the pavement.
function bendRatio(a, b, c, halfWidth) {
  const u = b.x - a.x,
    v = b.y - a.y,
    x = c.x - b.x,
    y = c.y - b.y;
  return (
    (Math.abs(Math.atan2(u * y - v * x, u * x + v * y)) * (minimumInnerRadius + halfWidth)) /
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
    if (!(bendAt(samples, lane, i) <= 1)) return samples[i];
  }
}

function bendAt(samples, lane, i) {
  const p = samples[i];
  const turn = samples[i + 1].tangent - p.tangent;
  const yaw = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
  return Math.max(
    bendRatio(samples[i - 1], p, samples[i + 1], p.halfWidth),
    bendRatio(lane[i - 1], lane[i], lane[i + 1], junctionWidth / 2),
    (yaw * (minimumInnerRadius + junctionWidth / 2)) /
      Math.hypot(lane[i + 1].x - lane[i].x, lane[i + 1].y - lane[i].y),
  );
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
      const bend = bendAt(samples, lane, i);
      // Leave headroom for interpolation and the changing lane normal.
      if (bend <= (pass ? 0.93 : 1)) continue;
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
