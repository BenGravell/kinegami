import { projectRoute } from './worldPose.js';
import { referenceLine, projectStart, frameMotion } from './frenetReference.js';
import { axis, duration } from './quinticAxis.js';
import { intervalAction, laneTrackingMargin, vehicleLimits as limits } from './roadGeometry.js';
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
  const line = referenceLine(road, geometry);
  const start = projectStart(line, ego);
  if (!start) return [];
  const { q, d: d0, h, frame: origin } = start;
  const { cos, sin } = origin;
  const yaw = ego.heading - Math.atan2(sin, cos);
  const forward = ego.speed * Math.cos(yaw);
  const lateralSpeed = ego.speed * Math.sin(yaw);
  const stationSpeed = forward / h;
  const motion = frameMotion(origin, d0, stationSpeed, lateralSpeed);
  const inherited = ego.quintic;
  const acceleration = inherited
    ? {
        along: (inherited.x * cos + inherited.y * sin - motion.along) / h,
        across: inherited.y * cos - inherited.x * sin - motion.across,
      }
    : { along: 0, across: 0 };
  const { across } = acceleration;

  // Convert physical distance to station increment along the offset lane.
  // Simpson integration also handles synthetic roads parameterized by x.
  function endpoint(distance, lateral, speed) {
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
    return { distance, lateral, speed, delta, rate: speed / scale };
  }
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
      const terminal = endpoint(distance, target, speed);
      if (!terminal) continue;
      const profile = index - anchors.length;
      for (const [phase, skew] of skews.entries()) {
        // Keep every timing at lane centers and for cruise, limit and stop.
        if (offset && profile >= 0 && (profile + offset - phase) % skews.length !== 0) continue;
        sample(terminal, lane, skew, acceleration);
      }
    }
  }

  const cornerSpeed = Math.sqrt(limits.lateral / limits.curvature);
  if (mapped && ego.speed < cornerSpeed) {
    // At rest, accelerate along the wheels. Choose the terminal lateral
    // displacement that cancels the transverse cubic coefficient (initial jerk).
    const slope = h * Math.tan(yaw);
    const laneCenter = (lane) => (lane * geometry.laneWidth) / 2;
    const lane = lanes.reduce((nearest, candidate) =>
      Math.abs(d0 - laneCenter(candidate)) < Math.abs(d0 - laneCenter(nearest))
        ? candidate
        : nearest,
    );
    const center = laneCenter(lane);
    const target = (speed) => {
      const distance = (duration * (ego.speed + speed)) / 2;
      if (Math.cos(yaw) <= 0) return;
      let lateral = d0;
      // Match the initial jerk of the two axes along the wheel direction.
      // At rest this avoids a heading jump as the speed approaches zero.
      for (let i = 0; i < 3; i++) {
        const end = endpoint(distance, lateral, speed);
        if (!end) return;
        lateral =
          d0 +
          slope * (end.delta - 0.4 * duration * end.rate) +
          0.15 * duration ** 2 * (across - slope * acceleration.along);
      }
      const terminal = endpoint(distance, lateral, speed);
      if (!terminal) return;
      const endStation = q + terminal.delta;
      const end =
        road.samples[Math.max(0, Math.min(road.samples.length - 1, Math.round(endStation)))];
      if (lane < -2 * (end.lanes - 1) || speed > road.limitAt?.(endStation)) return;
      const clearance = end.lanes === 1 ? laneTrackingMargin : geometry.outerClearance;
      if (Math.abs(lateral - center) > clearance) return;
      return terminal;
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
        sample(
          terminal,
          lane,
          0,
          inherited
            ? acceleration
            : { along: (initial * Math.cos(yaw)) / h, across: initial * Math.sin(yaw) },
        );
      }
    }
  }
  return paths;

  function sample({ distance, lateral, speed, delta, rate }, lane, skew, initial) {
    const S = axis(q, stationSpeed, initial.along, q + delta, rate);
    const D = axis(d0, lateralSpeed, initial.across, lateral, 0, skew);
    const worldPoints = [[ego.x, ego.y]];
    const points = mapped ? [[station, ego.lateral ?? d0]] : worldPoints;
    const speeds = [ego.speed];
    const headings = [0];
    const actions = [];
    let heading = ego.heading;
    let quintic;
    for (let i = 1; i < bank.frames; i++) {
      const s = S(i / hz),
        d = D(i / hz);
      const frame = line(s.p);
      const scale = frame.length - d.p * frame.turn;
      if (!(scale > 0.1) || s.v < -1e-6) return;
      const vx = scale * s.v * frame.cos - d.v * frame.sin;
      const vy = scale * s.v * frame.sin + d.v * frame.cos;
      const speed = Math.hypot(vx, vy);
      const next = speed < 1e-6 ? heading : Math.atan2(vy, vx);
      const turn = angle(next - heading);
      const action = intervalAction(speeds[i - 1], speed, turn, hz);
      if (
        action.acceleration < -limits.braking - 1e-6 ||
        action.acceleration > limits.acceleration + 1e-6 ||
        Math.abs(action.curvature) > limits.curvature + 1e-6 ||
        Math.abs(action.lateralAcceleration) > limits.lateral + 1e-6
      )
        return;
      const px = frame.x - d.p * frame.sin;
      const py = frame.y + d.p * frame.cos;
      worldPoints.push([px, py]);
      const previous = points[i - 1][0];
      if (mapped) points.push(projectRoute(road, px, py, s.p));
      if (points[i][0] < previous - 1e-6) return;
      if (i === 1) {
        const drift = frameMotion(frame, d.p, s.v, d.v);
        const along = scale * s.a + drift.along;
        const across = d.a + drift.across;
        quintic = {
          x: along * frame.cos - across * frame.sin,
          y: along * frame.sin + across * frame.cos,
        };
      }
      speeds.push(speed);
      actions.push(action);
      headings.push(angle(next - ego.heading));
      heading = next;
    }
    paths.push({
      points,
      worldPoints,
      terminal: { distance, lateral, speed },
      lane,
      skew,
      rollout: { speeds, headings, actions },
      emergency: false,
      quintic,
    });
  }
}
