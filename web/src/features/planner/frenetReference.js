// A cubic B-spline through filtered lane samples. The parameter q is the
// original map station (synthetic roads use x), so its scale can vary.
import { worldPose } from './worldPose.js';

const references = new WeakMap();

// Gaussian-weighted local quadratic smoothing preserves broad bends
// while attenuating short-wavelength survey noise. Include the spline's
// own variance (1/3 sample) in the second-moment correction.
function smoothingKernel(sigma) {
  const radius = 4 * sigma;
  const weights = Array.from({ length: 2 * radius + 1 }, (_, i) =>
    Math.exp(-0.5 * ((i - radius) / sigma) ** 2),
  );
  const moment = (n) => weights.reduce((sum, w, i) => sum + w * (i - radius) ** n, 0);
  const ratio = (moment(2) + moment(0) / 3) / (moment(4) + moment(2) / 3);
  const norm = moment(0) - ratio * moment(2);
  return weights.map((w, i) => (w * (1 - ratio * (i - radius) ** 2)) / norm);
}

const local = smoothingKernel(4);
const highway = smoothingKernel(10);
const radius = (highway.length - 1) / 2;
const inset = (highway.length - local.length) / 2;

function mappedLine(road) {
  const raw = road.samples.map((_, i) => worldPose(road, i));
  const last = raw.length - 1;
  // Extend the local bend through the filter window. Linear padding would
  // force zero curvature at the first and last stations.
  function padding(points, edge, stride) {
    const a = points[edge],
      b = points[edge + stride],
      c = points[edge + 2 * stride] ?? b;
    return (i) => {
      const t = (i - edge) / stride;
      const quadratic = last < 2 ? 0 : (t * (t - 1)) / 2;
      return {
        x: a.x + t * (b.x - a.x) + quadratic * (c.x - 2 * b.x + a.x),
        y: a.y + t * (b.y - a.y) + quadratic * (c.y - 2 * b.y + a.y),
      };
    };
  }
  const stride = Math.max(1, Math.min(4, Math.floor(last / 2)));
  const before = padding(raw, 0, stride);
  const after = padding(raw, last, -stride);
  // Curvature changes produce jerk proportional to speed cubed. Blend in
  // the longer filter from 11 to 20 m/s. Average the blend over nearby
  // stations so a speed-limit change doesn't introduce a new steering kink.
  const blend = road.samples.map((sample, i) => {
    const speed = sample.limit ?? road.limitAt?.(i) ?? 11;
    return Math.max(0, Math.min(1, (speed - 11) / 9));
  });
  const controls = raw.map((_, i) => {
    let mix = 0;
    for (let k = -20; k <= 20; k++) {
      mix += (21 - Math.abs(k)) * blend[Math.max(0, Math.min(last, i + k))];
    }
    mix /= 21 ** 2;
    let x = 0,
      y = 0;
    for (let j = 0; j < highway.length; j++) {
      const index = i + j - radius;
      const p = raw[index] ?? (index < 0 ? before(index) : after(index));
      const weight = mix * highway[j] + (1 - mix) * (local[j - inset] ?? 0);
      x += p.x * weight;
      y += p.y * weight;
    }
    return { x, y };
  });
  // Use one curved control point at each end, then continue straight.
  function continuation(edge, direction) {
    const a = controls[edge];
    const b = padding(controls, edge, -direction)(edge + direction);
    return (i) => {
      const t = (i - edge) * direction;
      return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
    };
  }
  const left = continuation(0, -1);
  const right = continuation(last, 1);
  return (i) => controls[i] ?? (i < 0 ? left(i) : right(i));
}

function spline(a, b, c, d, t) {
  const second = a - 2 * b + c;
  const third = d - 3 * c + 3 * b - a;
  const first = (c - a) / 2;
  return {
    p: b + second / 6 + t * (first + t * (second / 2 + (t * third) / 6)),
    v: first + t * (second + (t * third) / 2),
    a: second + t * third,
    j: third,
  };
}

export function referenceLine(road, geometry) {
  let point;
  if (road?.samples) {
    point = references.get(road.samples);
    if (!point) {
      point = mappedLine(road);
      references.set(road.samples, point);
    }
  } else {
    point = (i) => ({ x: i, y: geometry.roadCenter(i, road) });
  }
  return (q) => {
    const i = Math.floor(q),
      t = q - i;
    const a = point(i - 1),
      b = point(i),
      c = point(i + 1),
      d = point(i + 2);
    const x = spline(a.x, b.x, c.x, d.x, t);
    const y = spline(a.y, b.y, c.y, d.y, t);
    const length = Math.hypot(x.v, y.v);
    const cos = x.v / length,
      sin = y.v / length;
    const turn = (cos * y.a - sin * x.a) / length;
    const stretch = cos * x.a + sin * y.a;
    const turnRate = (cos * y.j - sin * x.j - 2 * stretch * turn) / length;
    return { x: x.p, y: y.p, cos, sin, length, turn, stretch, turnRate };
  };
}

// Convert physical distance to station increment along the offset lane.
// Simpson integration also handles synthetic roads parameterized by x.
export function frenetEndpoint(line, { q, d: d0, h }, distance, lateral, speed) {
  let delta = distance / h;
  for (let i = 0; i < 3; i++) {
    const mid = line(q + delta / 2),
      end = line(q + delta);
    const scale = end.length - lateral * end.turn;
    const middle = mid.length - ((d0 + lateral) * mid.turn) / 2;
    if (!(scale > 0.1 && middle > 0.1)) return;
    const error = distance - (delta * (h + 4 * middle + scale)) / 6;
    if (Math.abs(error) < 1e-6) break;
    delta += error / scale;
  }
  const end = line(q + delta);
  const scale = end.length - lateral * end.turn;
  if (!(scale > 0.1 && delta >= 0)) return;
  return { terminal: { distance, lateral, speed, q: q + delta }, rate: speed / scale };
}

// For position C(q) + d N(q), the forward velocity is h q'.
// Resolve the two components of world acceleration due to frame motion.
export function frameMotion(frame, d, qSpeed, dSpeed) {
  const h = frame.length - d * frame.turn;
  return {
    along: (frame.stretch - d * frame.turnRate) * qSpeed ** 2 - 2 * frame.turn * qSpeed * dSpeed,
    across: h * frame.turn * qSpeed ** 2,
  };
}

export function projectStart(line, ego) {
  let q = ego.station ?? ego.x;
  for (let i = 0; i < 6; i++) {
    const f = line(q);
    const dx = ego.x - f.x,
      dy = ego.y - f.y;
    const d = dy * f.cos - dx * f.sin;
    const h = f.length - d * f.turn;
    if (!(h > 0.1)) return;
    const step = (dx * f.cos + dy * f.sin) / h;
    if (Math.abs(step) < 1e-8) return { q, d, h, frame: f };
    q += step;
  }
}
