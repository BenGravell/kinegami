import { projectRoute } from './worldPose.js';
import { referenceLine, projectStart, frameMotion, frenetEndpoint } from './frenetReference.js';
import { axis, duration } from './quinticAxis.js';
import { intervalAction, vehicleLimits as limits } from './roadGeometry.js';
import terminalStates from './terminalStates.json' with { type: 'json' };

export const sampleRate = 10;
export const frames = duration * sampleRate + 1;

const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v));
const accelerationLevels = [
  0.5,
  1,
  2,
  limits.acceleration,
  0,
  -0.5,
  -1,
  -2,
  -3,
  -4.5,
  -limits.braking,
];

// Follow the reference at constant acceleration. Relax heading error with distance
// travelled, so steering never has to finish a lateral move at zero speed.
function constantAccelerationCurve(line, start, speed, yaw, acceleration, target) {
  const stopTime = acceleration < 0 ? -speed / acceleration : Infinity;
  const alignmentLength = Math.max(5, speed * 1.5);
  // Critically damped lateral tracking in distance, using d' ≈ heading error.
  const correction = (target - start.d) / alignmentLength - yaw;
  let station = start.q;
  let lateral = start.d;
  let distance = 0;
  function direction(q, d, travel) {
    const frame = line(q);
    const scale = frame.length - d * frame.turn;
    const u = travel / alignmentLength;
    const decay = Math.exp(-u);
    const error = (yaw + correction * u) * decay;
    const turn = (correction * decay - error) / alignmentLength;
    return { along: Math.cos(error) / scale, across: Math.sin(error), error, turn, frame };
  }
  // Integrate dq/distance and dd/distance at the midpoint of each step.
  return (time) => {
    const elapsed = Math.min(time, stopTime);
    const travel = elapsed * (speed + 0.5 * acceleration * elapsed);
    const step = travel - distance;
    const from = direction(station, lateral, distance);
    const mid = direction(
      station + (step * from.along) / 2,
      lateral + (step * from.across) / 2,
      distance + step / 2,
    );
    station += step * mid.along;
    lateral += step * mid.across;
    distance = travel;
    const end = direction(station, lateral, distance);
    const v = time >= stopTime ? 0 : speed + acceleration * time;
    const a = time >= stopTime ? 0 : acceleration;
    const s = { p: station, v: v * end.along };
    const d = { p: lateral, v: v * end.across };
    const yawRate = end.frame.turn * s.v + v * end.turn;
    return {
      s,
      d,
      distance,
      frame: end.frame,
      along: a * Math.cos(end.error) - d.v * yawRate,
      across: a * end.across + v * Math.cos(end.error) * yawRate,
    };
  };
}

// Keep exact lane centers first for score ties. Fill each gap once, including
// the divider, and divide the usable outer margins evenly as well.
function* lateralTargets(
  lanes,
  {
    laneWidth: width,
    outerClearance,
    leftClearance = outerClearance,
    rightClearance = outerClearance,
  },
) {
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
  const leftSteps = Math.ceil(leftClearance / targetSpacing);
  const rightSteps = Math.ceil(rightClearance / targetSpacing);
  for (let i = 1; i <= Math.max(leftSteps, rightSteps); i++) {
    if (i <= leftSteps)
      yield { lane: low, target: (low * width) / 2 - (i * leftClearance) / leftSteps, offset: -i };
    if (i <= rightSteps)
      yield {
        lane: high,
        target: (high * width) / 2 + (i * rightClearance) / rightSteps,
        offset: i,
      };
  }
}

// The story shows the learned entries on a straight reference, with a
// full set of timings for each requested lateral displacement.
export function learnedTrajectories(speed, offsets, { checkFeasibility = true } = {}) {
  const ego = { x: 0, y: 0, heading: 0, speed };
  const targets = offsets.map((target) => ({ target, offset: 0 }));
  return generateProposals(
    ego,
    { straight: true },
    { roadCenter: () => 0 },
    targets,
    [],
    checkFeasibility,
  )
    .map(({ path }) => path())
    .filter(Boolean);
}

export function quinticProposals(ego, road, lanes, geometry) {
  return generateProposals(ego, road, geometry, lateralTargets(lanes, geometry), lanes);
}

export function quinticCandidates(ego, road, lanes, geometry) {
  return quinticProposals(ego, road, lanes, geometry)
    .map(({ path }) => path())
    .filter(Boolean);
}

// A return is a spatial curve, so a stopped vehicle can also have a valid
// continuation. Match the terminal heading and curvature, then join the
// smoothed route with zero lateral displacement, slope and second derivative.
export function canRejoin(road, geometry, path, heading) {
  const [station] = path.points.at(-1);
  if (station >= road?.length) return true;
  const [x, y] = path.worldPoints.at(-1);
  const line = referenceLine(road, geometry);
  const { speeds, actions } = path.rollout;
  const speed = speeds.at(-1);
  // Moving quintics already end parallel to the reference with zero
  // lateral derivatives. All their timing variants share this endpoint.
  if (speed > 1e-6 && path.constantAcceleration === null) {
    const { q, lateral: d } = path.terminal;
    return d === 0 || checkReturn(road, line, geometry, { q, d, slope: 0, second: 0, speed, x, y });
  }
  // Tracking and braking paths can finish with residual heading error.
  const start = projectStart(line, { x, y, station });
  if (!start) return false;
  const { q, d, h, frame } = start;
  const yaw = angle(heading - Math.atan2(frame.sin, frame.cos));
  if (Math.cos(yaw) <= 0) return false;
  const slope = h * Math.tan(yaw);
  // A stationary tail has no turn rate. Use the last moving interval.
  const last = actions?.findLast((_, i) => speeds[i] > 0);
  const curvature = last?.curvature ?? 0;
  const drift = frameMotion(frame, d, 1, slope);
  const second = (curvature * Math.hypot(h, slope) ** 3 + slope * drift.along) / h - drift.across;
  return checkReturn(road, line, geometry, { q, d, slope, second, speed, x, y });
}

function checkReturn(road, line, geometry, { q, d, slope, second, speed, x, y }) {
  // Try short merges before longer ones. A short gap can close before a
  // gentle merge completes, while a wider offset needs more steering room.
  const remaining = (road?.length ?? Infinity) - q;
  const mergeSpeed = 5;
  const acceleration = speed > mergeSpeed ? -2 : 1;
  // The straight-line distance to the join is a lower bound on travel.
  // If braking would reach the speed floor, use the initial speed as a
  // conservative upper bound for the whole interval.
  const brakingToFloor = acceleration < 0 && speed + acceleration * duration < mergeSpeed;
  const reach = brakingToFloor
    ? speed * duration
    : speed * duration + 0.5 * acceleration * duration ** 2;
  for (const distance of [6, 10, 12, 20, 32, 50, 80]) {
    const length = Math.min(distance, remaining);
    if (length <= 0) return false;
    const end = line(q + length);
    if (Math.hypot(end.x - x, end.y - y) > reach + 1e-6) {
      if (length === remaining) break;
      continue;
    }
    const scale = length / duration;
    const lateral = axis(d, slope * scale, second * scale ** 2, 0, 0);
    const steps = Math.ceil(2 * length);
    let previousX = x,
      previousY = y,
      travel = 0;
    let elapsed = 0;
    let previousSpeed = speed;
    let feasible = true;
    for (let i = 1; i <= steps; i++) {
      const s = q + (length * i) / steps;
      const f = i === steps ? end : line(s);
      const offset = lateral((duration * i) / steps);
      const along = f.length - offset.p * f.turn;
      const across = offset.v / scale;
      const motion = frameMotion(f, offset.p, 1, across);
      const turn =
        (along * (offset.a / scale ** 2 + motion.across) - across * motion.along) /
        Math.hypot(along, across) ** 3;
      const px = f.x - offset.p * f.sin;
      const py = f.y + offset.p * f.cos;
      const step = Math.hypot(px - previousX, py - previousY);
      travel += step;
      // Accelerate from rest or brake toward a moderate merge speed.
      const speedSquared =
        speed > mergeSpeed
          ? Math.max(mergeSpeed ** 2, speed ** 2 + 2 * acceleration * travel)
          : Math.min(mergeSpeed ** 2, speed ** 2 + 2 * acceleration * travel);
      const nextSpeed = Math.sqrt(speedSquared);
      elapsed += (2 * step) / (previousSpeed + nextSpeed);
      previousSpeed = nextSpeed;
      const direction = Math.atan2(f.sin, f.cos) + Math.atan2(across, along);
      if (
        elapsed > duration ||
        !(along > 0.1) ||
        Math.abs(turn) > limits.curvature ||
        Math.abs(turn) * speedSquared > limits.lateral ||
        !geometry.onRoad(px, py, direction, s)
      ) {
        feasible = false;
        break;
      }
      previousX = px;
      previousY = py;
    }
    if (feasible) return true;
    if (length === remaining) break;
  }
  return false;
}

function generateProposals(ego, road, geometry, targets, lanes, checkFeasibility = true) {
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

  const limit = geometry.speedLimit;
  const anchors = lanes.length
    ? [...new Set([forward, limit, 0])].map((speed) => [speed - forward, 0])
    : [];
  const proposals = [...anchors, ...terminalStates.longitudinal];
  const candidates = [];
  for (const { lane, target, offset } of targets) {
    const settled =
      Math.abs(target - d0) < 1e-6 && Math.abs(lateralSpeed) < 1e-6 && Math.abs(across) < 1e-6;
    const skews = settled ? [0] : terminalStates.skew;
    for (const [index, [dv, residual]] of proposals.entries()) {
      const speed = Math.max(0, forward + dv);
      const distance = (duration * (forward + speed)) / 2 + residual;
      if (distance < 0) continue;
      const end = frenetEndpoint(line, start, distance, target, speed);
      if (!end) continue;
      const profile = index - anchors.length;
      for (const [phase, skew] of skews.entries()) {
        // Keep every timing at lane centers and for cruise, limit and stop.
        if (offset && profile >= 0 && (profile + offset - phase) % skews.length !== 0) continue;
        candidates.push(sample(end.terminal, end.rate, lane, skew));
      }
    }
  }

  for (const a of accelerationLevels) {
    for (const lane of lanes) {
      const target = (lane * geometry.laneWidth) / 2;
      const curve = constantAccelerationCurve(line, start, ego.speed, angle(yaw), a, target);
      const path = rollout(curve, lane, 0, a);
      if (path) candidates.push({ progress: path.points.at(-1)[0] - station, path: () => path });
      // Coasting and braking at rest all produce the same hold.
      if (ego.speed === 0 && a === 0) return candidates;
    }
  }
  return candidates;

  function sample(terminal, rate, lane, skew) {
    const S = axis(q, stationSpeed, acceleration.along, terminal.q, rate);
    const D = axis(d0, lateralSpeed, acceleration.across, terminal.lateral, 0, skew);
    // Evaluate the exact last sample before committing to the full rollout.
    // On a bend the projected station can differ from the Frenet endpoint.
    const s = S(duration);
    const d = D(duration);
    const frame = line(s.p);
    const x = frame.x - d.p * frame.sin;
    const y = frame.y + d.p * frame.cos;
    const point = mapped ? projectRoute(road, x, y, s.p) : [x, y];
    return {
      progress: point[0] - station,
      path: () =>
        rollout((t) => ({ s: S(t), d: D(t) }), lane, skew, null, terminal, {
          s,
          d,
          frame,
          point,
        }),
    };
  }

  function rollout(curve, lane, skew, constantAcceleration, terminal, end) {
    const worldPoints = [[ego.x, ego.y]];
    const points = mapped ? [[station, ego.lateral ?? d0]] : worldPoints;
    const speeds = [ego.speed];
    const headings = [0];
    const actions = [];
    let heading = ego.heading;
    let quintic;
    for (let i = 1; i < frames; i++) {
      const sample = (i === frames - 1 && end) || curve(i / sampleRate);
      const { s, d, distance } = sample;
      const frame = sample.frame ?? line(s.p);
      const scale = frame.length - d.p * frame.turn;
      if (!(scale > 0.1) || (checkFeasibility && s.v < -1e-6)) return;
      const vx = scale * s.v * frame.cos - d.v * frame.sin;
      const vy = scale * s.v * frame.sin + d.v * frame.cos;
      const speed = Math.hypot(vx, vy);
      if (constantAcceleration !== null && i === frames - 1) {
        terminal = { distance, lateral: d.p, speed };
        lane = lanes.reduce((nearest, candidate) =>
          Math.abs(d.p - (candidate * geometry.laneWidth) / 2) <
          Math.abs(d.p - (nearest * geometry.laneWidth) / 2)
            ? candidate
            : nearest,
        );
      }
      const next = speed < 1e-6 ? heading : Math.atan2(vy, vx);
      const turn = angle(next - heading);
      const action = intervalAction(speeds[i - 1], speed, turn, sampleRate);
      if (
        checkFeasibility &&
        (action.acceleration < -limits.braking - 1e-6 ||
          action.acceleration > limits.acceleration + 1e-6 ||
          Math.abs(action.curvature) > limits.curvature + 1e-6 ||
          Math.abs(action.lateralAcceleration) > limits.lateral + 1e-6)
      )
        return;
      const px = frame.x - d.p * frame.sin;
      const py = frame.y + d.p * frame.cos;
      worldPoints.push([px, py]);
      const previous = points[i - 1][0];
      if (mapped) points.push(sample.point ?? projectRoute(road, px, py, s.p));
      if (checkFeasibility && points[i][0] < previous - 1e-6) return;
      if (i === 1) {
        const drift = frameMotion(frame, d.p, s.v, d.v);
        const along = sample.along ?? scale * s.a + drift.along;
        const across = sample.across ?? d.a + drift.across;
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
    return {
      points,
      worldPoints,
      terminal,
      constantAcceleration,
      brake: constantAcceleration < 0 ? -constantAcceleration : 0,
      lane,
      skew,
      rollout: { speeds, headings, actions },
      emergency: false,
      quintic,
    };
  }
}
