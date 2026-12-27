import { projectRoute, terminalTargets, worldPose } from './worldPose.js';
import { axis, duration } from './quinticAxis.js';
import { laneTrackingMargin, vehicleLimits as limits } from './roadGeometry.js';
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

export function quinticCandidates(bank, ego, road, lanes, geometry) {
  const hz = bank.sample_rate_hz;
  if (bank.frames !== duration * hz + 1) return [];
  const mapped = !!road?.samples;
  const station = ego.station ?? ego.x;
  const targetPose = terminalTargets(ego, road, geometry);
  const origin = targetPose(0, 0);
  // A fixed Cartesian basis aligned with the starting lane lets us skew
  // the lateral polynomial independently, even when the map is rotated.
  const cos = Math.cos(origin.heading);
  const sin = Math.sin(origin.heading);
  const forward = ego.speed * Math.cos(ego.heading - origin.heading);
  const lateralSpeed = ego.speed * Math.sin(ego.heading - origin.heading);
  const d0 = ego.lateral ?? (ego.y - origin.y) * cos - (ego.x - origin.x) * sin;
  const acceleration = ego.quintic ?? { x: 0, y: 0 };
  const across = acceleration.y * cos - acceleration.x * sin;
  const limit = road?.limitAt?.(station) ?? geometry.speedLimit;
  const anchors = [...new Set([forward, limit, 0])].map((speed) => [speed - forward, 0]);
  const proposals = [...anchors, ...terminalStates.longitudinal];
  const paths = [];
  for (const { lane, target, offset } of lateralTargets(lanes, geometry)) {
    const settled =
      Math.abs(target - d0) < 1e-6 && Math.abs(lateralSpeed) < 1e-6 && Math.abs(across) < 1e-6;
    const skews = settled ? [0] : terminalStates.skew;
    for (const [index, [dv, residual]] of proposals.entries()) {
      const speed = Math.max(0, forward + dv);
      const distance = (duration * (forward + speed)) / 2 + residual;
      if (distance < 0) continue;
      const profile = index - anchors.length;
      for (const [phase, skew] of skews.entries()) {
        // Keep every timing at lane centers and for cruise, limit and stop.
        if (offset && profile >= 0 && (profile + offset - phase) % skews.length !== 0) continue;
        sample({ distance, lateral: target, speed }, lane, skew, acceleration);
      }
    }
  }

  const cornerSpeed = Math.sqrt(limits.lateral / limits.curvature);
  if (mapped && ego.speed < cornerSpeed) {
    // At rest, accelerate along the wheels. Choose the terminal lateral
    // displacement that cancels the transverse cubic coefficient (initial jerk).
    const c = Math.cos(ego.heading);
    const s = Math.sin(ego.heading);
    const transverse = acceleration.y * c - acceleration.x * s;
    const laneCenter = (lane) => (lane * geometry.laneWidth) / 2;
    const lane = lanes.reduce((nearest, candidate) =>
      Math.abs(d0 - laneCenter(candidate)) < Math.abs(d0 - laneCenter(nearest))
        ? candidate
        : nearest,
    );
    const center = laneCenter(lane);
    const target = (speed) => {
      const distance = (duration * (ego.speed + speed)) / 2;
      const endStation = station + distance;
      const end = road.samples[Math.min(road.samples.length - 1, Math.round(endStation))];
      if (lane < -2 * (end.lanes - 1) || speed > road.limitAt?.(endStation)) return;
      const clearance = end.lanes === 1 ? laneTrackingMargin : geometry.outerClearance;
      const base = targetPose(distance, 0);
      const tangent = worldPose(road, station + distance, 0, 0, true).heading;
      const normal = Math.cos(tangent - ego.heading);
      if (normal <= 0) return;
      const shift = (base.y - ego.y) * c - (base.x - ego.x) * s;
      const endVelocity = speed * Math.sin(base.heading - ego.heading);
      const displacement = (3 * duration ** 2 * transverse + 8 * duration * endVelocity) / 20;
      const lateral = (displacement - shift) / normal;
      if (Math.abs(lateral - center) > clearance) return;
      return { distance, lateral, speed };
    };
    // A linear taper to zero acceleration gives Δv = a₀ T / 2.
    let low = ego.speed;
    let high = Math.min(cornerSpeed, limit, ego.speed + (limits.acceleration * duration) / 2);
    if (!target(high)) {
      // Refine the upper speed estimate against the terminal lane and speed limit.
      while (high - low > 0.01) {
        const mid = (low + high) / 2;
        if (target(mid)) low = mid;
        else high = mid;
      }
      high = low;
    }
    if (high > ego.speed) {
      for (const speed of [(ego.speed + high) / 2, high]) {
        const terminal = target(speed);
        if (!terminal) continue;
        const initial = (2 * (speed - ego.speed)) / duration;
        sample(terminal, lane, 0, ego.quintic ?? { x: initial * c, y: initial * s });
      }
    }
  }
  return paths;

  function sample(terminal, lane, skew, { x: ax, y: ay }) {
    const { distance, lateral, speed } = terminal;
    const end = targetPose(distance, lateral);
    const dx = end.x - ego.x;
    const dy = end.y - ego.y;
    const turn = end.heading - origin.heading;
    const X = axis(0, forward, ax * cos + ay * sin, dx * cos + dy * sin, speed * Math.cos(turn));
    const Y = axis(
      0,
      lateralSpeed,
      ay * cos - ax * sin,
      dy * cos - dx * sin,
      speed * Math.sin(turn),
      skew,
    );
    const worldPoints = [[ego.x, ego.y]];
    const points = mapped ? [[station, d0]] : worldPoints;
    const speeds = [ego.speed];
    const headings = [0];
    let heading = ego.heading;
    let quintic;
    for (let i = 1; i < bank.frames; i++) {
      const x = X(i / hz);
      const y = Y(i / hz);
      const vx = x.v * cos - y.v * sin;
      const vy = x.v * sin + y.v * cos;
      const speed = Math.hypot(vx, vy);
      const next = speed < 1e-6 ? heading : Math.atan2(vy, vx);
      const turn = angle(next - heading);
      const acceleration = (speed - speeds[i - 1]) * hz;
      const mean = (speed + speeds[i - 1]) / 2;
      if (
        acceleration < -limits.braking - 1e-6 ||
        acceleration > limits.acceleration + 1e-6 ||
        Math.abs(turn) * hz > limits.curvature * Math.max(speed, speeds[i - 1]) + 1e-5 ||
        Math.abs(turn) * hz * mean > limits.lateral + 1e-6
      )
        return;
      const px = ego.x + x.p * cos - y.p * sin;
      const py = ego.y + x.p * sin + y.p * cos;
      worldPoints.push([px, py]);
      const previous = points[i - 1][0];
      if (mapped) {
        points.push(
          i === bank.frames - 1
            ? [station + terminal.distance, terminal.lateral]
            : projectRoute(road, px, py, previous),
        );
      }
      if (points[i][0] < previous - 1e-6) return;
      if (i === 1) quintic = { x: x.a * cos - y.a * sin, y: x.a * sin + y.a * cos };
      speeds.push(speed);
      headings.push(angle(next - ego.heading));
      heading = next;
    }
    paths.push({
      points,
      worldPoints,
      terminal,
      lane,
      skew,
      rollout: { speeds, headings },
      emergency: false,
      quintic,
    });
  }
}
