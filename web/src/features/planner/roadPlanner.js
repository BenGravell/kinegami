import { intervalAction, laneTrackingMargin, vehicleLimits } from './roadGeometry.js';
import { projectRoute, worldPose } from './worldPose.js';
import { quinticCandidates } from './quinticPlanner.js';
import { cubicCandidates } from './cubicPlanner.js';
import { continuousSpeedCoefficients } from '../../model/continuousSpeed.js';
import { rollout, rolloutCoefficients } from '../../model/rollout.js';
import {
  carBodyCenter,
  carCenterOffset,
  carLength,
  carWidth,
} from '../../visualization/carSprite.js';
import { trajectoryHeadings } from '../../visualization/trajectoryPose.js';

export const laneWidth = 3.4;
export const roadHalfWidth = laneWidth;
const outerClearance = (laneWidth - carWidth) / 2;
// The body center leads the rear axle slightly as the heading settles at the edge.
const boundaryTolerance = 0.001;
export const speedLimit = 20;
// Five seconds at the speed limit, with clearance for the vehicle's footprint.
export const trafficRecycleDistance = 5 * speedLimit + 20;

export function crossingTraffic(road) {
  return road?.crossCar ? [road.crossCar] : (road?.crossCars ?? []);
}

// Superimposed long and short bends form a continuous neighborhood route.
export function roadCenter(x, road = { phase: 0 }) {
  if (road.straight) return 0;
  return 9 * Math.sin((x + road.phase) / 65) + 4 * Math.sin((x + road.phase) / 27);
}
export function roadHeading(x, road = { phase: 0 }) {
  if (road.straight) return 0;
  x += road.phase;
  return Math.atan((9 / 65) * Math.cos(x / 65) + (4 / 27) * Math.cos(x / 27));
}
export function roadCurvature(x, road = { phase: 0 }) {
  if (road.straight) return 0;
  x += road.phase;
  const slope = (9 / 65) * Math.cos(x / 65) + (4 / 27) * Math.cos(x / 27);
  const second = (-9 / 65 ** 2) * Math.sin(x / 65) - (4 / 27 ** 2) * Math.sin(x / 27);
  return second / (1 + slope ** 2) ** 1.5;
}

// Approximate road-aligned separation using the centerline at each position.
export function trafficSeparation(x, y, actorX, actorY, road) {
  const heading = roadHeading((x + actorX) / 2, road);
  const cosine = Math.cos(heading);
  return {
    longitudinal: (actorX - x) / cosine,
    lateral: (actorY - roadCenter(actorX, road) - (y - roadCenter(x, road))) * cosine,
  };
}

export function trafficCollisionCost(longitudinal, lateral) {
  const distance = Math.max(Math.abs(longitudinal) / 8, Math.abs(lateral) / 2.3);
  return 50000 * Math.max(0, 1 - distance) ** 2;
}
function sampleAt(road, station) {
  const { samples } = road;
  return samples[Math.max(0, Math.min(samples.length - 1, Math.round(station)))];
}

function boundaryOffset(sample, offset) {
  if (!sample) return Math.abs(offset) - laneWidth / 2;
  return Math.max(offset, -(sample.lanes - 1) * laneWidth - offset);
}

// The route origin shifts toward the ramp while through lanes stay on the main road.
function freewayY(x, lane, road) {
  x = Math.min(x, road.samples.length - 1);
  const i = Math.min(Math.floor(x), road.samples.length - 2);
  const a = road.samples[i].offset;
  const offset = a + (road.samples[i + 1].offset - a) * (x - i);
  const span = (road.samples[i].lanes - 1) * laneWidth;
  return Math.max(-span, (lane * laneWidth + span) / 2 - offset);
}

// A route can include mapped pavement beyond the ego's destination.
export function trafficEnd(car, road) {
  const track = car.track ?? road;
  return car.through ? track.throughLength : track.samples.length - 1;
}

export function trafficPose(car, road) {
  if (car.track && road.actorPose) return { ...car, ...road.actorPose(car, car.x) };
  if (car.through) return { ...car, ...road.throughPose(car.x, car.lane) };
  const change = car.laneChange;
  const progress = change ? Math.min(1, change.elapsed / change.duration) : 0;
  const blend = progress * progress * (3 - 2 * progress);
  const lane = change ? change.from + (change.to - change.from) * blend : car.lane;
  const lateralSpeed = change
    ? ((change.to - change.from) * laneWidth * 3 * progress * (1 - progress)) / change.duration
    : 0;
  return {
    ...car,
    y:
      car.freeway && road?.samples
        ? freewayY(car.x, lane, road)
        : roadCenter(car.x, road) + (lane * laneWidth) / 2,
    heading: roadHeading(car.x, road) + Math.atan2(lateralSpeed, Math.max(car.speed, 0.01)),
    curvature: roadCurvature(car.x, road),
    acceleration: car.acceleration ?? 0,
  };
}

// Advance a scheduled traffic maneuver.
export function advanceTraffic(car, dt, road) {
  const speed = Math.max(0, car.speed + (car.acceleration ?? 0) * dt);
  const moved = {
    ...car,
    speed,
    x: car.x + ((car.speed + speed) / 2) * Math.cos(roadHeading(car.x, road)) * dt,
  };
  if (car.laneChange) {
    const elapsed = Math.min(car.laneChange.duration, car.laneChange.elapsed + dt);
    if (elapsed >= car.laneChange.duration - 1e-9) {
      moved.lane = car.laneChange.to;
      moved.laneChange = null;
    } else moved.laneChange = { ...car.laneChange, elapsed };
  }
  return moved;
}

const occupiedLanes = (car) =>
  car.laneChange ? [car.laneChange.from, car.laneChange.to] : [car.lane];

// IDM: desired speed, time headway, relative speed, and bumper gap determine acceleration.
export function idmAcceleration(car, leader) {
  const acceleration = 1.5;
  const comfortableBraking = 2;
  const desiredSpeed = car.targetSpeed ?? car.speed;
  const freeRoad = desiredSpeed > 0 ? 1 - (car.speed / desiredSpeed) ** 4 : -1;
  if (!leader) return acceleration * freeRoad;
  const gap = Math.max(0.1, leader.x - car.x - carLength);
  const closingSpeed = car.speed - leader.speed;
  const desiredGap =
    2 +
    Math.max(
      0,
      car.speed * 1.5 +
        (car.speed * closingSpeed) / (2 * Math.sqrt(acceleration * comfortableBraking)),
    );
  return Math.max(-12, acceleration * (freeRoad - (desiredGap / gap) ** 2));
}

export function stepTraffic(traffic, dt, ego, road) {
  if (ego?.station !== undefined) ego = { x: ego.station, y: ego.lateral, speed: ego.speed };
  const scheduled = traffic.map((car) => ({ ...car }));
  for (let index = 0; index < scheduled.length; index++) {
    const car = scheduled[index];
    if (car.laneChange || car.nextChange === undefined) continue;
    car.nextChange -= dt;
    if (car.nextChange > 0) continue;
    const target = -car.lane;
    const clear = [...scheduled.filter((_, i) => i !== index), ...(ego ? [ego] : [])].every(
      (other) => {
        const occupiesTarget =
          other.lane === undefined
            ? Math.abs(other.y - (roadCenter(other.x, road) + (target * laneWidth) / 2)) <
              laneWidth * 0.8
            : occupiedLanes(other).includes(target);
        return (
          !occupiesTarget || Math.abs(other.x - car.x) >= 25 + Math.abs(other.speed - car.speed) * 4
        );
      },
    );
    if (clear) {
      car.laneChange = { from: car.lane, to: target, elapsed: 0, duration: 4 };
      car.nextChange = car.changeInterval;
    }
  }
  const next = Array(scheduled.length);
  const order = scheduled.map((_, index) => index).sort((a, b) => scheduled[b].x - scheduled[a].x);
  for (const index of order) {
    const car = scheduled[index];
    const lanes = occupiedLanes(car);
    const leaders = order.filter(
      (other) =>
        scheduled[other].x > car.x &&
        (!road?.samples || !!scheduled[other].through === !!car.through) &&
        occupiedLanes(scheduled[other]).some((lane) => lanes.includes(lane)),
    );
    const leaderIndex = leaders.at(-1);
    const leader = leaderIndex === undefined ? null : scheduled[leaderIndex];
    const acceleration = idmAcceleration(car, leader);
    const moved = advanceTraffic({ ...car, acceleration }, dt, road);
    if (leader && moved.x > next[leaderIndex].x - 5) {
      moved.x = Math.max(car.x, next[leaderIndex].x - 5);
      moved.speed = Math.min(moved.speed, next[leaderIndex].speed);
      moved.acceleration = (moved.speed - car.speed) / dt;
    }
    next[index] = moved;
  }
  return next;
}

// Cubic Hermite interpolation matches the current and target positions and velocities.
export function predictTraffic(car, frames, rate, road) {
  if (road?.samples) {
    const points = [];
    const end = trafficEnd(car, road);
    for (let i = 0; i < frames; i++) {
      const x = (car.station ?? car.x) + (car.speed * i) / rate;
      if (x > end) break;
      if (car.track || car.through) {
        const pose = car.track ? road.actorPose(car, x) : road.throughPose(x, car.lane);
        points.push([pose.x, pose.y, pose.world]);
        continue;
      }
      points.push([x, car.freeway ? freewayY(x, car.lane, road) : car.y]);
    }
    return points;
  }
  const horizon = 5;
  if (car.speed < 0.01) return Array.from({ length: frames }, () => [car.x, car.y]);
  const targetLane = car.laneChange?.to ?? car.lane;
  // Midpoint approximation of five seconds of road-aligned travel at current speed.
  const midpointX = car.x + (car.speed * horizon * Math.cos(roadHeading(car.x, road))) / 2;
  const targetX = car.x + car.speed * horizon * Math.cos(roadHeading(midpointX, road));
  const targetY = roadCenter(targetX, road) + (targetLane * laneWidth) / 2;
  const targetHeading = roadHeading(targetX, road);
  const startVelocity = [car.speed * Math.cos(car.heading), car.speed * Math.sin(car.heading)];
  const endVelocity = [car.speed * Math.cos(targetHeading), car.speed * Math.sin(targetHeading)];
  return Array.from({ length: frames }, (_, i) => {
    const t = i / (rate * horizon);
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    return [
      h00 * car.x +
        h10 * horizon * startVelocity[0] +
        h01 * targetX +
        h11 * horizon * endVelocity[0],
      h00 * car.y +
        h10 * horizon * startVelocity[1] +
        h01 * targetY +
        h11 * horizon * endVelocity[1],
    ];
  });
}

// Aim at a point on the actual lane, including the lateral shift at merges.
function laneCurvature(road, station, lateral, x, y, heading, lookahead) {
  const target = worldPose(road, station + lookahead, lateral);
  const dx = target.x - x;
  const dy = target.y - y;
  return (2 * (dy * Math.cos(heading) - dx * Math.sin(heading))) / Math.max(1, dx * dx + dy * dy);
}

// Fit a feedback road-following rollout in the bank's four curvature modes.
export function roadFollowingCoefficients(bank, ego, lane, road) {
  const { modes, offset } = bank.decoder;
  const limit = bank.speed_model.curvature_limit_per_m ?? Infinity;
  const lookahead = Math.max(12, ego.speed * 1.5);
  const normal = Array.from({ length: 4 }, () => Array(5).fill(0));
  let { x, y, heading, station } = ego;
  const lateral = (lane * laneWidth) / 2;
  for (let t = 0; t < bank.frames - 1; t++) {
    let steer;
    if (road?.samples) {
      steer = laneCurvature(road, station, lateral, x, y, heading, lookahead);
    } else {
      const error = y - roadCenter(x, road) - lateral;
      const desiredHeading = roadHeading(x, road) - Math.atan2(error, lookahead);
      steer = roadCurvature(x, road) + (2 * Math.sin(desiredHeading - heading)) / lookahead;
    }
    const curvature = Math.max(-limit, Math.min(limit, steer));
    const basis = modes.slice(4, 8).map((mode) => mode[2 * t + 1]);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) normal[i][j] += basis[i] * basis[j];
      normal[i][4] += basis[i] * (curvature - offset[t][1]);
    }
    const distance = ego.speed / bank.sample_rate_hz;
    const turn = distance * curvature;
    x += distance * Math.cos(heading + turn / 2);
    y += distance * Math.sin(heading + turn / 2);
    heading += turn;
    if (road?.samples) [station] = projectRoute(road, x, y, station + distance);
  }
  // Pivoted elimination solves the four-variable least-squares system.
  for (let i = 0; i < 4; i++) {
    let pivot = i;
    for (let j = i + 1; j < 4; j++)
      if (Math.abs(normal[j][i]) > Math.abs(normal[pivot][i])) pivot = j;
    [normal[i], normal[pivot]] = [normal[pivot], normal[i]];
    if (Math.abs(normal[i][i]) < 1e-12) return Array(8).fill(0);
    const divisor = normal[i][i];
    for (let j = i; j < 5; j++) normal[i][j] /= divisor;
    for (let row = 0; row < 4; row++) {
      if (row === i) continue;
      const factor = normal[row][i];
      for (let j = i; j < 5; j++) normal[row][j] -= factor * normal[i][j];
    }
  }
  return [0, 0, 0, 0, ...normal.map((row) => row[4])];
}

function limitCombinedCurvature(bank, coefficients) {
  const limit = bank.speed_model.curvature_limit_per_m;
  if (limit === undefined) return coefficients;
  const bound =
    bank.decoder.scale[1] * coefficients.slice(4).reduce((sum, value) => sum + Math.abs(value), 0);
  const scale = bound > limit ? limit / bound : 1;
  return coefficients.map((value, i) => (i < 4 ? value : value * scale));
}

function mapRollout(ego, road, rollout, previous) {
  const cos = Math.cos(ego.heading);
  const sin = Math.sin(ego.heading);
  const worldPoints = previous?.worldPoints ?? [];
  const points = road?.samples ? (previous?.points ?? []) : worldPoints;
  for (let i = 0; i < rollout.points.length; i++) {
    const [x, y] = rollout.points[i];
    const point = (worldPoints[i] ??= [0, 0]);
    point[0] = ego.x + x * cos - y * sin;
    point[1] = ego.y + x * sin + y * cos;
    if (road?.samples) {
      points[i] = i
        ? projectRoute(road, point[0], point[1], points[i - 1][0], points[i])
        : [ego.station, ego.lateral];
    }
  }
  return { points, worldPoints, rollout };
}

function actionCandidates(bank, ego, road, workspace, lanes) {
  const rows = continuousSpeedCoefficients(bank, ego.speed, 64);
  const baselines = lanes.map((lane) => ({
    lane,
    coefficients: roadFollowingCoefficients(bank, ego, lane, road),
  }));
  let slot = 0;
  const makePath = (coefficients) => {
    const previous = workspace?.[slot]?.points.length === bank.frames ? workspace[slot] : null;
    const rollout = rolloutCoefficients(bank, coefficients, ego.speed, Infinity, previous?.rollout);
    const path = mapRollout(ego, road, rollout, previous);
    if (workspace) workspace[slot++] = path;
    return { ...path, coefficients };
  };
  const candidates = baselines.flatMap(({ lane, coefficients: baseline }) =>
    rows.flatMap((row) =>
      [1, -1].map((sign) => ({
        ...makePath(
          limitCombinedCurvature(
            bank,
            row.map((value, i) => (i < 4 ? value : baseline[i] + sign * value)),
          ),
        ),
        lane,
      })),
    ),
  );
  // Include constant-speed and braking options even when learned actions lack them.
  for (const { lane, coefficients: baseline } of baselines) {
    candidates.push({ ...makePath(limitCombinedCurvature(bank, baseline)), lane });
    for (const deceleration of road?.samples ? [-2, 1, 3, 6] : [3, 6]) {
      const coefficients = baseline.slice();
      coefficients[0] = -deceleration / bank.decoder.modes[0][0];
      candidates.push({ ...makePath(limitCombinedCurvature(bank, coefficients)), lane });
    }
  }
  return { paths: candidates, baselines };
}

function actionAt({ actions, speeds, headings }, i, hz) {
  if (actions) return actions[i];
  const turn = headings[i + 1] - headings[i];
  return intervalAction(speeds[i], speeds[i + 1], Math.atan2(Math.sin(turn), Math.cos(turn)), hz);
}

export function planHighway(bank, ego, traffic, road, workspace, planner = 'legendre') {
  // Accept a route-relative starting pose for standalone planner calls.
  if (road?.samples && ego.station === undefined) {
    ego = { ...ego, station: ego.x, lateral: ego.y, ...worldPose(road, ego.x, ego.y, ego.heading) };
  }
  const start = ego.station ?? ego.x;
  const lanes = road?.samples
    ? Array.from({ length: sampleAt(road, start).lanes }, (_, i) => 0 - 2 * i)
    : [-1, 1];
  const geometry = { roadCenter, roadHeading, laneWidth, outerClearance, speedLimit };
  const { paths, baselines } =
    planner === 'quintic'
      ? { paths: quinticCandidates(bank, ego, road, lanes, geometry), baselines: [] }
      : planner === 'cubic'
        ? cubicCandidates(bank, ego, road, lanes, geometry)
        : actionCandidates(bank, ego, road, workspace, lanes);
  // A singular projection or excessive curvature can reject even the
  // road-following brakes. A straight stop needs no reference geometry.
  if (planner === 'quintic' && !paths.length) {
    const stop = rollout(
      bank.frames,
      () => [-vehicleLimits.braking, 0],
      ego.speed,
      bank.sample_rate_hz,
    );
    paths.push({ ...mapRollout(ego, road, stop), lane: null, emergency: true });
  }
  const actors = traffic.map((car) => trafficPose(car, road));
  const predictions = actors.map((car) =>
    predictTraffic(car, bank.frames, bank.sample_rate_hz, road),
  );
  const bodyPredictions = predictions.map((points, index) => {
    const headings = trajectoryHeadings(points, actors[index].heading);
    return points.map(([x, y], i) => carBodyCenter(x, y, headings[i]));
  });
  for (const cross of crossingTraffic(road)) {
    const poses = [];
    for (let i = 0; i < bank.frames; i++) {
      const time = cross.time + i / bank.sample_rate_hz;
      if (time > cross.endTime) break;
      poses.push(cross.at(time));
    }
    predictions.push(poses.map(({ x, y, world }) => [x, y, world]));
    bodyPredictions.push(poses.map(({ x, y, heading }) => carBodyCenter(x, y, heading)));
  }
  const predictionCenters = bodyPredictions.map((prediction) =>
    prediction.map(([x]) => roadCenter(x, road)),
  );
  const scorePath = (path) => {
    const { points } = path;
    let roadPenalty = 0;
    let trafficPenalty = 0;
    let roadInfeasible = false;
    let trafficInfeasible = false;
    let nextStepOnRoad = true;
    const projectedBody = [0, 0];
    for (let i = 0; i < points.length; i++) {
      const [rearX, rearY] = path.worldPoints[i];
      const heading = ego.heading + path.rollout.headings[i];
      const bodyX = rearX + carCenterOffset * Math.cos(heading);
      const bodyY = rearY + carCenterOffset * Math.sin(heading);
      const [x, y] = road?.samples
        ? projectRoute(road, bodyX, bodyY, points[i][0] + carCenterOffset, projectedBody)
        : [bodyX, bodyY];
      const center = roadCenter(x, road);
      const offset = y - center;
      const sample = road?.samples && sampleAt(road, x);
      const outside = boundaryOffset(sample, offset);
      roadInfeasible ||= outside > outerClearance + boundaryTolerance;
      if (
        !roadInfeasible &&
        road?.onWorldPavement &&
        !road.onWorldPavement(rearX, rearY, heading, points[i][0])
      ) {
        roadInfeasible = true;
        roadPenalty += 25000;
      }
      if (i === 1) nextStepOnRoad = !roadInfeasible;
      if (i > 0 && (path.quintic || sample?.lanes > 1)) {
        const action = actionAt(path.rollout, i - 1, bank.sample_rate_hz);
        roadPenalty += 0.08 * Math.max(0, Math.abs(action.lateralAcceleration) - 2.5) ** 2;
      }
      if (sample?.lanes > 1) {
        const closingLane = Math.max(0, -offset - sample.laneSpan);
        roadPenalty += 10 * closingLane ** 2;
        const laneError = offset - laneWidth * Math.round(offset / laneWidth);
        // Prefer a centred, right-hand lane once there is room to return.
        roadPenalty +=
          25000 * Math.max(0, outside - 0.45) ** 2 +
          0.055 * laneError ** 2 +
          (0.026 * Math.abs(offset)) / laneWidth;
      } else {
        roadPenalty +=
          25000 *
          Math.max(
            0,
            Math.abs(offset) - (road?.samples ? laneTrackingMargin : roadHalfWidth - 1.5),
          ) **
            2;
      }
      for (let actor = 0; actor < bodyPredictions.length; actor++) {
        if (i >= bodyPredictions[actor].length) continue;
        const [actorX, actorY] = bodyPredictions[actor][i];
        // Longitudinal separation is at least the absolute x separation.
        if (Math.abs(actorX - x) >= 8) continue;
        const cosine = Math.cos(roadHeading((x + actorX) / 2, road));
        const longitudinal = (actorX - x) / cosine;
        const lateral = (actorY - predictionCenters[actor][i] - (y - center)) * cosine;
        trafficInfeasible ||=
          actor < actors.length
            ? Math.abs(longitudinal) < carLength && Math.abs(lateral) < carWidth + 0.1
            : Math.abs(actorX - x) < 3.3 && Math.abs(actorY - y) < 3.3;
        trafficPenalty += trafficCollisionCost(longitudinal, lateral);
        // Prefer overtaking on the left when approaching a slower car.
        if (
          sample?.lanes > 1 &&
          lateral < -2.3 &&
          traffic[actor]?.x > start &&
          path.rollout.speeds[i] > traffic[actor].speed
        )
          trafficPenalty += 0.35;
      }
    }
    const progress = points.at(-1)[0] - start;
    // Strongly discourage sustained speeding while leaving safety penalties dominant.
    const speeds = path.rollout.speeds;
    const speedLimitPenalty =
      (20 / bank.sample_rate_hz) *
      speeds.reduce(
        (sum, speed, i) =>
          sum +
          (i === 0 || i === speeds.length - 1 ? 0.5 : 1) *
            Math.max(0, speed - (road?.limitAt?.(points[i][0]) ?? speedLimit)),
        0,
      );
    path.costTerms = { progress, roadPenalty, trafficPenalty, speedLimitPenalty };
    path.nextStepOnRoad = nextStepOnRoad;
    path.roadInfeasible = roadInfeasible;
    path.trafficInfeasible = trafficInfeasible;
    path.safetyFeasible = !roadInfeasible && !trafficInfeasible;
    return progress - roadPenalty - trafficPenalty - speedLimitPenalty;
  };
  let best;
  for (const path of paths) {
    path.score = scorePath(path);
    if (path.safetyFeasible && (!best || path.score > best.score)) best = path;
  }
  if (!best) {
    // When every path is infeasible, minimize safety penalties and break ties by score.
    const safetyCost = (path) => path.costTerms.roadPenalty + path.costTerms.trafficPenalty;
    best = paths.reduce((current, path) => {
      // A predicted violation later in the horizon should never displace a
      // safe first step with one that immediately leaves the road.
      if (road?.samples && path.nextStepOnRoad !== current.nextStepOnRoad)
        return path.nextStepOnRoad ? path : current;
      const difference = safetyCost(path) - safetyCost(current);
      return difference < 0 || (difference === 0 && path.score > current.score) ? path : current;
    });
  }
  return { paths, best, predictions, baselines };
}

export function initialHighway() {
  return {
    ego: { x: 0, y: laneWidth / 2, heading: roadHeading(0), speed: 10 },
    traffic: [
      { x: 55, lane: 1, speed: 10, targetSpeed: 10, nextChange: 5, changeInterval: 13 },
      { x: 90, lane: -1, speed: 12, targetSpeed: 12, nextChange: 8, changeInterval: 15 },
      { x: 130, lane: 1, speed: 14, targetSpeed: 14, nextChange: 12, changeInterval: 14 },
      { x: 175, lane: -1, speed: 16, targetSpeed: 16, nextChange: 15, changeInterval: 16 },
      { x: 220, lane: 1, speed: 18, targetSpeed: 18, nextChange: 19, changeInterval: 17 },
    ],
    distance: 0,
    collision: false,
  };
}

export function randomHighway(random = Math.random) {
  const road = { phase: random() * 2000 };
  const traffic = Array.from({ length: 5 }, (_, i) => {
    const speed = 10 + Math.floor(random() * 9);
    return {
      x: 55 + i * 40 + random() * 15,
      lane: random() < 0.5 ? -1 : 1,
      speed,
      targetSpeed: speed,
      nextChange: 4 + random() * 15,
      changeInterval: 12 + random() * 8,
    };
  });
  return {
    road,
    ego: { x: 0, y: roadCenter(0, road) + laneWidth / 2, heading: roadHeading(0, road), speed: 10 },
    traffic,
    distance: 0,
    collision: false,
  };
}

export function stepHighway(bank, state, workspace, planner) {
  const { road } = state;
  const plan = planHighway(bank, state.ego, state.traffic, road, workspace, planner);
  const { points, rollout } = plan.best;
  const [station, lateral] = points[1];
  const [x, y] = plan.best.worldPoints[1];
  const turn = rollout.headings[1];
  const heading = state.ego.heading + turn;
  const dt = 1 / bank.sample_rate_hz;
  const speed = rollout.speeds[1];
  const action = actionAt(rollout, 0, bank.sample_rate_hz);
  const ego = {
    x,
    y,
    heading,
    speed,
    ...(road?.samples && { station, lateral }),
    ...(plan.best.quintic && { quintic: plan.best.quintic }),
    longitudinalAcceleration: action.acceleration,
    lateralAcceleration: action.lateralAcceleration,
  };
  const traffic = stepTraffic(state.traffic, dt, state.ego, road);
  for (const [index, car] of traffic.entries()) {
    // Keep both ends of a recycle outside the ego's planning window.
    const newX = Math.max(car.x + 250, ego.x + trafficRecycleDistance);
    if (
      !road?.samples &&
      car.x < ego.x - trafficRecycleDistance &&
      traffic.every((other, i) => i === index || Math.abs(other.x - newX) >= 25)
    ) {
      car.x = newX;
    }
  }
  const center = carBodyCenter(x, y, heading);
  const [bodyX, bodyY] = road?.samples
    ? projectRoute(road, ...center, station + carCenterOffset)
    : center;
  const collisions = traffic.flatMap((car) => {
    const observed = trafficPose(car, road);
    const [actorX, actorY] = carBodyCenter(observed.x, observed.y, observed.heading);
    const gap = trafficSeparation(bodyX, bodyY, actorX, actorY, road);
    return Math.abs(gap.longitudinal) < carLength && Math.abs(gap.lateral) < carWidth + 0.1
      ? [{ x: (bodyX + actorX) / 2, y: (bodyY + actorY) / 2, type: 'traffic' }]
      : [];
  });
  for (const cross of crossingTraffic(road)) {
    const crossing = cross.at(cross.time + dt);
    const [actorX, actorY] = carBodyCenter(crossing.x, crossing.y, crossing.heading);
    if (Math.abs(actorX - bodyX) < 3.3 && Math.abs(actorY - bodyY) < 3.3)
      collisions.push({ x: bodyX, y: bodyY, type: 'cross traffic' });
  }
  const offset = bodyY - roadCenter(bodyX, road);
  const outside = boundaryOffset(road?.samples && sampleAt(road, bodyX), offset);
  if (
    outside > outerClearance + boundaryTolerance ||
    road?.onWorldPavement?.(x, y, heading, station) === false
  ) {
    collisions.push({
      x: bodyX,
      y: roadCenter(bodyX, road) + Math.sign(offset) * roadHalfWidth,
      type: 'road boundary',
    });
  }
  return {
    ego,
    road,
    traffic,
    distance: Math.max(0, station),
    collision: collisions.length > 0,
    collisions,
    plan,
  };
}
