import { worldPose } from './worldPose.js';
import { axis } from './quinticAxis.js';
import { vehicleCurvatureLimit } from './roadGeometry.js';
import terminalStates from './terminalStates.json' with { type: 'json' };

const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v));

// Keep exact lane centers first for score ties. Fill each gap once, including
// the divider, and divide the usable outer margins evenly as well.
function* lateralTargets(lanes, { laneWidth: width, outerClearance }) {
  const targetSpacing = 0.35;
  const half = Math.ceil(width / 2 / targetSpacing);
  const step = width / (2 * half);
  for (const lane of lanes) yield { lane, target: (lane * width) / 2, offset: 0 };
  const low = Math.min(...lanes);
  const high = Math.max(...lanes);
  for (const lane of lanes) {
    // The lower-numbered lane owns the shared midpoint.
    const first = lane === low ? 0 : 1 - half;
    const last = lane === high ? 0 : half;
    for (let offset = first; offset <= last; offset++) {
      if (offset) yield { lane, target: (lane * width) / 2 + offset * step, offset };
    }
  }
  const outerSteps = Math.ceil(outerClearance / targetSpacing);
  for (let i = 1; i <= outerSteps; i++) {
    const shift = (i * outerClearance) / outerSteps;
    yield { lane: low, target: (low * width) / 2 - shift, offset: -i };
    yield { lane: high, target: (high * width) / 2 + shift, offset: i };
  }
}

// Mapped roads store metres along the reference line and heading relative to it.
// Synthetic roads store Cartesian x, y and absolute heading.
function roadFrame(road, geometry) {
  if (!road?.samples)
    return {
      heading: (s) => geometry.roadHeading(s, road),
      center: (s) => geometry.roadCenter(s, road),
      scale: (s) => Math.cos(geometry.roadHeading(s, road)),
    };
  return {
    heading: (s) => worldPose(road, s).heading,
    center: () => 0,
    // Measure the local lane, including the offset of the reference lane itself.
    scale: (s, d) => {
      const end = road.samples.length - 1;
      if (s >= end) return 1;
      const lo = Math.max(0, s - 0.5),
        hi = Math.min(end, s + 0.5);
      const a = worldPose(road, lo, d),
        b = worldPose(road, hi, d);
      return (hi - lo) / Math.max(0.25 * (hi - lo), Math.hypot(b.x - a.x, b.y - a.y));
    },
  };
}
export function quinticCandidates(bank, ego, road, lanes, geometry) {
  const hz = bank.sample_rate_hz;
  if (bank.frames !== 5 * hz + 1) return [];
  const mapped = !!road?.samples;
  const frame = roadFrame(road, geometry);
  const h0 = frame.heading(ego.x);
  const d0 = ego.y - frame.center(ego.x);
  const yaw = mapped ? ego.heading : ego.heading - h0;
  // On the synthetic graph, d is a vertical offset rather than a normal distance.
  const forward = mapped
    ? ego.speed * Math.cos(yaw)
    : (ego.speed * Math.cos(ego.heading)) / Math.cos(h0);
  const lateral = (ego.speed * Math.sin(yaw)) / (mapped ? 1 : Math.cos(h0));
  const limit = road?.limitAt?.(ego.x) ?? geometry.speedLimit;
  const anchors = [...new Set([forward, limit, 0])].map((speed) => [speed - forward, 0]);
  const proposals = [...anchors, ...terminalStates.longitudinal];
  const paths = [];
  const longitudinal = [];
  for (const [index, [dv, residual]] of proposals.entries()) {
    const w = Math.max(0, forward + dv);
    const distance = 2.5 * (forward + w) + residual;
    if (distance < 0) continue;
    const curve = axis(0, forward, ego.quintic?.along ?? 0, distance, w);
    const samples = Array.from({ length: bank.frames }, (_, i) => curve(i / hz));
    if (samples.every((p, i) => p.v >= -1e-7 && (!i || p.p >= samples[i - 1].p - 1e-7)))
      longitudinal.push({ samples, profile: index - anchors.length });
  }
  for (const { lane, target, offset } of lateralTargets(lanes, geometry)) {
    const settled =
      Math.abs(target - d0) < 1e-6 &&
      Math.abs(lateral) < 1e-6 &&
      Math.abs(ego.quintic?.across ?? 0) < 1e-6;
    const skews = settled ? [0] : terminalStates.skew;
    for (const [phase, skew] of skews.entries()) {
      const curve = axis(d0, lateral, ego.quintic?.across ?? 0, target, 0, skew);
      const offsets = Array.from({ length: bank.frames }, (_, i) => curve(i / hz));
      // Keep every timing at lane centers and for cruise, limit and stop.
      // Elsewhere rotate timing so every learned speed appears at every offset.
      for (const { samples, profile } of longitudinal) {
        if (offset && profile >= 0 && (profile + offset - phase) % skews.length !== 0) continue;
        connect(samples, offsets, lane, skew);
      }
    }
  }
  return paths;

  function connect(samples, offsets, lane, skew) {
    const points = [[ego.x, ego.y]],
      speeds = [ego.speed],
      headings = [0];
    let station = ego.x,
      heading = h0 + yaw;
    for (let i = 1; i < bank.frames; i++) {
      const delta = samples[i].p - samples[i - 1].p;
      const d = offsets[i].p;
      station += delta * frame.scale(station + delta / 2, (d + offsets[i - 1].p) / 2);
      const h = frame.heading(station);
      const u = samples[i].v + (mapped ? 0 : offsets[i].v * Math.sin(h));
      const v = offsets[i].v * (mapped ? 1 : Math.cos(h));
      const speed = Math.hypot(u, v);
      const next = speed < 1e-6 ? heading : h + Math.atan2(v, u);
      const turn = angle(next - heading);
      const acceleration = (speed - speeds[i - 1]) * hz;
      const mean = (speed + speeds[i - 1]) / 2;
      if (
        u < -1e-7 ||
        acceleration < -6.000001 ||
        acceleration > 3.000001 ||
        Math.abs(turn) * hz > vehicleCurvatureLimit * Math.max(speed, speeds[i - 1]) + 1e-5 ||
        Math.abs(turn) * hz * mean > 4.000001
      )
        return;
      points.push([station, frame.center(station) + d]);
      speeds.push(speed);
      headings.push(angle(next - (mapped ? h : 0) - ego.heading));
      heading = next;
    }
    paths.push({
      points,
      lane,
      skew,
      rollout: { speeds, headings },
      emergency: false,
      quintic: { along: samples[1].a, across: offsets[1].a },
    });
  }
}
