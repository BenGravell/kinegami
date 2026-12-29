import { projectRoute } from './worldPose.js';
import { referenceLine, projectStart, frameMotion } from './frenetReference.js';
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
export function learnedTrajectories(speed, offsets) {
  const ego = { x: 0, y: 0, heading: 0, speed };
  const targets = offsets.map((target) => ({ target, offset: 0 }));
  return generatePaths(ego, { straight: true }, { roadCenter: () => 0 }, targets, []);
}

export function quinticCandidates(ego, road, lanes, geometry) {
  return generatePaths(ego, road, geometry, lateralTargets(lanes, geometry), lanes);
}

function generatePaths(ego, road, geometry, targets, lanes) {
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
  const limit = geometry.speedLimit;
  const anchors = lanes.length
    ? [...new Set([forward, limit, 0])].map((speed) => [speed - forward, 0])
    : [];
  const proposals = [...anchors, ...terminalStates.longitudinal];
  const paths = [];
  for (const { lane, target, offset } of targets) {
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

  for (const a of accelerationLevels) {
    for (const lane of lanes) {
      const target = (lane * geometry.laneWidth) / 2;
      const curve = constantAccelerationCurve(line, start, ego.speed, angle(yaw), a, target);
      rollout(curve, lane, 0, a);
      // Coasting and braking at rest all produce the same hold.
      if (ego.speed === 0 && a === 0) return paths;
    }
  }
  return paths;

  function sample({ distance, lateral, speed, delta, rate }, lane, skew, initial) {
    const S = axis(q, stationSpeed, initial.along, q + delta, rate);
    const D = axis(d0, lateralSpeed, initial.across, lateral, 0, skew);
    rollout((t) => ({ s: S(t), d: D(t) }), lane, skew, null, { distance, lateral, speed });
  }

  function rollout(curve, lane, skew, constantAcceleration, terminal) {
    const worldPoints = [[ego.x, ego.y]];
    const points = mapped ? [[station, ego.lateral ?? d0]] : worldPoints;
    const speeds = [ego.speed];
    const headings = [0];
    const actions = [];
    let heading = ego.heading;
    let quintic;
    for (let i = 1; i < frames; i++) {
      const sample = curve(i / sampleRate);
      const { s, d, distance } = sample;
      const frame = sample.frame ?? line(s.p);
      const scale = frame.length - d.p * frame.turn;
      if (!(scale > 0.1) || s.v < -1e-6) return;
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
    paths.push({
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
    });
  }
}
