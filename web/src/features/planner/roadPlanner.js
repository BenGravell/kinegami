import { intervalAction, laneTrackingMargin, laneWidth, vehicleLimits } from './roadGeometry.js';
import { projectRoute, worldPose } from './worldPose.js';
import { canRejoin, quinticProposals, frames, sampleRate } from './quinticPlanner.js';
import { rollout } from '../../model/rollout.js';
import {
  carBodyCenter,
  carCenterOffset,
  carLength,
  carWidth,
} from '../../visualization/carGeometry.js';
import { trajectoryHeadings } from '../../visualization/trajectoryPose.js';
import {
  pedestrianClearance,
  pedestrianDeparture,
  pedestrianPose,
  travelDirection,
} from './destinationActors.js';
import { inSirenSector } from './siren.js';

export { laneWidth };
export const roadHalfWidth = laneWidth;
const outerClearance = (laneWidth - carWidth) / 2;
// The body center leads the rear axle slightly as the heading settles at the edge.
const boundaryTolerance = 0.001;
export const speedLimit = 20;
export const egoLimit = (limit, emergencyMode) => (emergencyMode ? limit * 1.5 : limit);
// Five seconds at the speed limit, with clearance for the vehicle's footprint.
export const trafficRecycleDistance = 5 * speedLimit + 20;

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

function footprint(x, y, heading) {
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  return { x: x + carCenterOffset * cos, y: y + carCenterOffset * sin, cos, sin };
}

// Separating axes of the two oriented rectangles. A shared edge or corner
// has zero overlap. The tolerance only absorbs roundoff at exact contact.
function vehiclesOverlap(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx * dx + dy * dy >= carLength ** 2 + carWidth ** 2) return false;
  const parallel = Math.abs(a.cos * b.cos + a.sin * b.sin);
  const transverse = Math.abs(a.cos * b.sin - a.sin * b.cos);
  const length = (carLength * (1 + parallel) + carWidth * transverse) / 2;
  const width = (carWidth * (1 + parallel) + carLength * transverse) / 2;
  const tolerance = 1e-10;
  return (
    Math.abs(dx * a.cos + dy * a.sin) < length - tolerance &&
    Math.abs(dy * a.cos - dx * a.sin) < width - tolerance &&
    Math.abs(dx * b.cos + dy * b.sin) < length - tolerance &&
    Math.abs(dy * b.cos - dx * b.sin) < width - tolerance
  );
}

// Distance of closest encounter in the planner's longitudinal/lateral envelope.
// The closest sample has the largest intrusion into this envelope.
export function trafficCollisionCost(longitudinal, lateral) {
  const distance = Math.max(Math.abs(longitudinal) / 8, Math.abs(lateral) / 2.3);
  return Math.max(0, 1 - distance) ** 2;
}

const standstillGap = 2;
const timeHeadway = 1.5;

function encounterWeight(relativeSpeed, speed) {
  // Even a small relative speed at highway speed leaves little time to react.
  const approachSpeed = Math.max(relativeSpeed, speed / 2);
  const fast = Math.min(1, Math.max(0, (approachSpeed - 4) / 2));
  return 2 * approachSpeed ** 2 + 50000 * fast ** 2;
}

function sampleAt(road, station) {
  const { samples } = road;
  return samples[Math.max(0, Math.min(samples.length - 1, Math.round(station)))];
}

function boundaryOffset(sample, offset) {
  if (!sample) return Math.abs(offset) - laneWidth / 2;
  return Math.max(offset, -(sample.lanes - 1) * laneWidth - offset);
}

// Measured pavement often extends past the nominal street width. Include the
// shoulders and opposing lanes, stopping at gaps such as a divided carriageway.
function pavedReach(road, station, side) {
  const { halfWidth, offset } = sampleAt(road, station);
  const width = halfWidth - side * offset;
  const step = laneWidth / 10;
  let reach = 0;
  // Limit probing at open junctions, where a cross street can extend for miles.
  while (reach < width + laneWidth && road.onPavement(station, (reach + step) * side, 0))
    reach += step;
  return Math.max(reach, width - carWidth / 2);
}

function fullPavement(ego, road) {
  return (ego.emergencyMode || ego.returningToLane) && !!road?.onWorldPavement;
}

export function setEmergencyMode(ego, road, enabled) {
  ego.emergencyMode = enabled;
  // Switching off mid-pass restores the limit immediately. Give the car room
  // to merge without declaring its initial position a collision.
  ego.returningToLane =
    !enabled && boundaryOffset(sampleAt(road, ego.station), ego.lateral) > laneTrackingMargin;
}

function routeOffset(road, x) {
  x = Math.max(0, Math.min(x, road.samples.length - 1));
  const i = Math.min(Math.floor(x), road.samples.length - 2);
  const a = road.samples[i].offset;
  return a + (road.samples[i + 1].offset - a) * (x - i);
}

// The route origin shifts toward the ramp while through lanes stay on the main road.
function freewayY(x, lane, road) {
  const i = Math.min(Math.floor(x), road.samples.length - 2);
  const span = (road.samples[i].lanes - 1) * laneWidth;
  return Math.max(-span, (lane * laneWidth + span) / 2 - routeOffset(road, x));
}

// A route can include mapped pavement beyond the ego's destination.
export function onTrafficRoad(car, road) {
  const track = car.track ?? road;
  if (car.through) return car.x <= track.throughLength;
  if (car.x < 0 || car.x > track.samples.length - 1) return false;
  return !car.oncoming || sampleAt(track, car.x).twoWay;
}

// Lane indices are in half-lane units. The last part of a pull-over stays
// inside the outer lane, leaving a little room between the body and the kerb.
const shoulderBias = outerClearance - 0.12;
const shoulder = (2 * shoulderBias) / laneWidth;
const passingSeparation = carWidth + 0.5;
const stalledTicks = 5 * sampleRate;
const creepSpeed = 1.5;
const restartGap = carLength + standstillGap + timeHeadway * creepSpeed;

function lanePosition(car) {
  const change = car.laneChange;
  if (!change) return car.lane;
  const progress = Math.min(1, change.elapsed / change.duration);
  const blend = progress * progress * (3 - 2 * progress);
  return change.from + (change.to - change.from) * blend;
}

export function trafficPose(car, road) {
  if (car.track && road.actorPose) return { ...car, ...road.actorPose(car, car.x) };
  const lane = lanePosition(car);
  const change = car.laneChange;
  const progress = change ? Math.min(1, change.elapsed / change.duration) : 0;
  const lateralSpeed = change
    ? ((change.to - change.from) * laneWidth * 3 * progress * (1 - progress)) / change.duration
    : 0;
  // A queued car can still make room at the edge without turning sideways.
  const yaw = Math.atan2(lateralSpeed, Math.max(car.speed, 4));
  if (car.through) {
    const pose = road.throughPose(car.x, lane);
    pose.world.heading += yaw;
    return { ...car, ...pose, heading: pose.heading + yaw };
  }
  if (car.oncoming) {
    // Mirror the right-hand lane across the street centre, including narrow streets.
    const offset = routeOffset(road, car.x);
    const bias = ((lane + 2) * laneWidth) / 2;
    return { ...car, y: -2 * offset + bias, heading: Math.PI - yaw };
  }
  const offset = (lane * laneWidth) / 2;
  return {
    ...car,
    y:
      car.freeway && road?.samples
        ? freewayY(car.x, lane, road)
        : roadCenter(car.x, road) +
          (car.pace ? Math.max(offset, -sampleAt(road, car.x).laneSpan) : offset),
    heading: roadHeading(car.x, road) + yaw,
    curvature: roadCurvature(car.x, road),
    acceleration: car.acceleration ?? 0,
  };
}

// Transfer the same actor onto its own road when the opposing lane turns away.
function takeOncomingExit(car, previousX, road) {
  const track = car.track ?? road;
  if (!track.oncomingExit) return;
  let start = Math.max(0, Math.round(car.x));
  while (start < previousX && !track.samples[start].twoWay) start++;
  const station = Math.max(0, start - 0.5);
  car.track = track.oncomingExit(station);
  car.exitStation = station;
  car.x = station - car.x;
  car.oncoming = false;
  car.lane = -2 - car.lane;
  if (car.laneChange) {
    const change = car.laneChange;
    car.laneChange = { ...change, from: -2 - change.from, to: -2 - change.to };
  }
}

// Advance a scheduled traffic maneuver.
export function advanceTraffic(car, dt, road) {
  const speed = Math.max(0, car.speed + (car.acceleration ?? 0) * dt);
  const moved = {
    ...car,
    speed,
    x:
      car.x +
      travelDirection(car) * ((car.speed + speed) / 2) * Math.cos(roadHeading(car.x, road)) * dt,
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

function occupiedLanes(car, road) {
  if (car.laneChange) return [Math.round(car.lane), Math.round(car.laneChange.to)];
  // Start yielding to the right lane before the taper brings the bodies together.
  if (car.pace && !car.through && !car.oncoming && car.lane < 0) {
    const span = sampleAt(car.track ?? road, car.x + 30).laneSpan;
    if (span < (-car.lane * laneWidth) / 2) return [car.lane, car.lane + 2];
  }
  return [Math.round(car.lane)];
}

// IDM: desired speed, time headway, relative speed, and bumper gap determine acceleration.
export function idmAcceleration(car, leader) {
  const acceleration = 1.5;
  const comfortableBraking = 2;
  const desiredSpeed = car.targetSpeed ?? car.speed;
  const freeRoad = desiredSpeed > 0 ? 1 - (car.speed / desiredSpeed) ** 4 : -1;
  if (!leader) return acceleration * freeRoad;
  const gap = Math.max(0.1, (leader.x - car.x) * travelDirection(car) - carLength);
  const closingSpeed = car.speed - leader.speed;
  const desiredGap =
    standstillGap +
    Math.max(
      0,
      car.speed * timeHeadway +
        (car.speed * closingSpeed) / (2 * Math.sqrt(acceleration * comfortableBraking)),
    );
  return Math.max(-12, acceleration * (freeRoad - (desiredGap / gap) ** 2));
}

function sameRoad(a, b, road) {
  return (
    a.track === b.track &&
    !!a.oncoming === !!b.oncoming &&
    (!road?.samples || !!a.through === !!b.through)
  );
}

function clearLane(car, target, traffic, ego, road) {
  const lane = Math.round(target);
  const clear = (other) => {
    const gap = Math.abs(other.x - car.x);
    const closing = Math.sign(other.x - car.x) * (car.speed - other.speed);
    return gap >= (car.yielding ? 10 : 25) + Math.max(0, closing) * 4;
  };
  if (ego && !car.track) {
    const y = car.through
      ? road.throughPose(car.x, lane).y
      : roadCenter(car.x, road) + (lane * laneWidth) / 2;
    if (Math.abs(ego.y - y) < laneWidth * 0.8 && !clear(ego)) return false;
  }
  return traffic.every(
    (other) =>
      other === car ||
      !sameRoad(car, other, road) ||
      !occupiedLanes(other, road).includes(lane) ||
      clear(other),
  );
}

function roomToPass(car, road) {
  const track = car.track ?? road;
  const sample = sampleAt(car.through && track.throughRoad ? track.throughRoad : track, car.x);
  const { halfWidth, offset } = sample;
  // Compare the pulled-over driver's centre with the furthest usable centre
  // on the other side. One lane in ego's direction can still have an opposing lane.
  const edge = halfWidth - carWidth / 2;
  return offset + shoulderBias <= edge && edge + shoulderBias + offset >= passingSeparation;
}

function shouldYield(car, ego, road) {
  if (!ego?.emergencyMode || ego.complete) return false;
  if (!roomToPass(car, road)) return false;
  // Keep the response latched through bends and while the ambulance is alongside.
  if (car.yielding && !car.track && (!car.through || ego.station < road.exit))
    return car.x >= ego.station - carLength;
  const pose = trafficPose(car, road);
  const point = pose.world ?? worldPose(road, pose.x, pose.y, pose.heading);
  if (!car.yielding) return inSirenSector(ego, point);
  // A different road has its own station coordinates.
  const forward =
    (point.x - ego.x) * Math.cos(ego.heading) + (point.y - ego.y) * Math.sin(ego.heading);
  return forward >= -carLength;
}

function shouldCreep(car, ego, road) {
  const stalled = ego.stoppedTicks >= stalledTicks;
  if (car.track || (!stalled && !car.creeping)) return false;
  if (!car.oncoming && (car.laneChange || car.lane !== shoulder)) return false;
  const pose = trafficPose(car, road);
  const gap = pose.x - ego.station;
  const clearance = Math.abs(pose.y - ego.lateral);
  if (Math.hypot(gap, clearance) > 30) return false;
  if (car.oncoming) return stalled && clearance > passingSeparation;
  // A brief roll resets stoppedTicks. Wait for the ambulance to reach crawling
  // speed with enough space to follow or pass before stopping again.
  return (
    gap > 0 && (ego.speed < creepSpeed || (gap < restartGap && clearance <= passingSeparation))
  );
}

function yieldingAcceleration(car, ego, road, dt) {
  // Oncoming cars close the gap from both ends, so brake during the pull-over.
  if (!car.oncoming && (car.laneChange || car.lane !== shoulder)) return Infinity;
  if (car.creeping) return Math.max(-12, (creepSpeed - car.speed) / dt);
  if (!car.oncoming) return -4;
  // Leave room for both front overhangs when the siren comes on at close range.
  const space = car.x - ego.station - carLength - 2 * carCenterOffset - 1;
  const braking = (car.speed * (ego.speed + car.speed / 2)) / Math.max(space, 0.1);
  return -Math.min(12, Math.max(4, braking));
}

function scheduleManeuver(car, traffic, ego, reference, road, dt) {
  const mapped = !!road?.samples;
  if (mapped && (ego?.emergencyMode || car.yielding)) {
    car.yielding = shouldYield(car, ego, road);
    if (car.yielding) car.targetSpeed ??= car.speed;
  }
  const edge = car.oncoming ? -2 - shoulder : shoulder;
  const change = car.laneChange;
  if (car.yielding) {
    if (change && (car.oncoming || change.to >= change.from)) return;
    const from = lanePosition(car);
    if (from === edge) return;
    const to = car.oncoming || from >= -2 ? edge : car.lane + 2;
    if (from >= 0 || car.oncoming || clearLane(car, to, traffic, reference, road)) {
      car.laneChange = { from, to, elapsed: 0, duration: from >= 0 || car.oncoming ? 1.6 : 3 };
    }
    return;
  }
  if (mapped && (change?.to ?? car.lane) === edge) {
    car.laneChange = {
      from: lanePosition(car),
      to: car.oncoming ? -2 : 0,
      elapsed: 0,
      duration: 2,
    };
    return;
  }
  if (change || car.nextChange === undefined || car.oncoming) return;
  car.nextChange -= dt;
  if (car.nextChange > 0) return;
  const track = car.track ?? road;
  const span = mapped
    ? Math.min(sampleAt(track, car.x).laneSpan, sampleAt(track, car.x + car.speed * 4).laneSpan)
    : 0;
  const targets = mapped ? [car.lane + 2, car.lane - 2] : [-car.lane];
  for (const to of targets) {
    if (mapped && (to > 0 || (-to * laneWidth) / 2 > span)) continue;
    if (!clearLane(car, to, traffic, reference, road)) continue;
    car.laneChange = { from: car.lane, to, elapsed: 0, duration: 4 };
    car.nextChange = car.changeInterval;
    break;
  }
}

export function stepTraffic(traffic, dt, ego, road, pedestrians = [], time = 0) {
  const reference =
    ego?.station === undefined ? ego : { x: ego.station, y: ego.lateral, speed: ego.speed };
  const scheduled = traffic.map((car) => ({ ...car }));
  for (const car of scheduled) {
    scheduleManeuver(car, scheduled, ego, reference, road, dt);
    if (car.yielding) car.creeping = shouldCreep(car, ego, road);
    else delete car.creeping;
  }
  // In a forecast the reference itself follows traffic in ego's current lane.
  if (ego?.forecast) scheduled.push(ego.forecast);
  const next = Array(scheduled.length);
  // Process leaders first in each direction so followers can use their updated positions.
  const stations = scheduled.map((car) => travelDirection(car) * car.x);
  const order = scheduled.map((_, index) => index).sort((a, b) => stations[b] - stations[a]);
  const lanes = scheduled.map((car) => occupiedLanes(car, road));
  for (const index of order) {
    const car = scheduled[index];
    const direction = travelDirection(car);
    const leaders = order.filter(
      (other) =>
        stations[other] > stations[index] &&
        sameRoad(car, scheduled[other], road) &&
        lanes[other].some((lane) => lanes[index].includes(lane)),
    );
    const leaderIndex = leaders.at(-1);
    const leader = leaderIndex === undefined ? null : scheduled[leaderIndex];
    let acceleration = idmAcceleration(car, leader);
    if (car.yielding)
      acceleration = Math.min(acceleration, yieldingAcceleration(car, ego, road, dt));
    if (
      car.pace &&
      !car.oncoming &&
      !car.track &&
      !ego?.forecast &&
      reference &&
      reference.x > car.x &&
      (!car.through || reference.x < road.exit)
    ) {
      const offset = trafficPose(car, road).y;
      if (Math.abs(reference.y - offset) < carWidth + 0.1)
        acceleration = Math.min(acceleration, idmAcceleration(car, reference));
    }
    if (car.junction !== undefined && car.x < car.crossingStation - 6) {
      // Side-street drivers yield to traffic already approaching the junction.
      const occupied = scheduled.some((other) => {
        if (other.track) return false;
        const gap = (car.junction - other.x) * travelDirection(other);
        return gap > -5 && gap < 8 + other.speed * 2;
      });
      if (occupied) {
        const stop = { x: car.crossingStation - 3, speed: 0 };
        acceleration = Math.min(acceleration, idmAcceleration(car, stop));
      }
    }
    for (const p of pedestrians) {
      if (
        p.detached ||
        car.track ||
        p.startTime === null ||
        p.startTime > time ||
        time >= p.startTime + p.duration ||
        (p.station - car.x) * direction <= 0
      )
        continue;
      // Stop the front bumper short of the disk until the sidewalk is clear.
      const stop = { x: p.station - direction * p.radius, speed: 0 };
      acceleration = Math.min(acceleration, idmAcceleration(car, stop));
    }
    const moved = advanceTraffic({ ...car, acceleration }, dt, road);
    if (
      leader &&
      sameRoad(car, next[leaderIndex], road) &&
      (next[leaderIndex].x - moved.x) * direction < 5
    ) {
      moved.x = direction * Math.max(stations[index], direction * next[leaderIndex].x - 5);
      moved.speed = Math.min(moved.speed, next[leaderIndex].speed);
      moved.acceleration = (moved.speed - car.speed) / dt;
    }
    if (car.oncoming && !onTrafficRoad(moved, road)) takeOncomingExit(moved, car.x, road);
    next[index] = moved;
  }
  return next;
}

// Forecast the same interactions as the simulation, including a lead car
// braking for a crossing and the follower yielding to ego. Keep ego's
// current lane as the reference shared by all candidate paths.
function predictMappedTraffic(traffic, ego, road, pedestrians, time) {
  const predictions = traffic.map(() => []);
  const reference = {
    x: ego.station,
    lane: 2 * Math.round(ego.lateral / laneWidth),
    through: !!road.throughPose && ego.station < road.exit,
    speed: ego.speed,
    targetSpeed: ego.speed,
  };
  let cars = traffic;
  let driver = { ...ego, forecast: reference };
  for (let i = 0; i < frames; i++) {
    for (let j = 0; j < traffic.length; j++) {
      const car = cars[j];
      if (predictions[j].length !== i || !onTrafficRoad(car, road)) continue;
      const pose = trafficPose(car, road);
      const world = pose.world ?? worldPose(road, pose.x, pose.y, pose.heading);
      predictions[j].push([pose.x, pose.y, world]);
    }
    if (i === frames - 1) break;
    cars = stepTraffic(cars, 1 / sampleRate, driver, road, pedestrians, time + i / sampleRate);
    const forecast = cars.pop();
    const station = forecast.x;
    driver = { ...driver, station, forecast, ...worldPose(road, station, ego.lateral) };
  }
  return predictions;
}

// Cubic Hermite interpolation matches the current and target positions and velocities.
export function predictTraffic(car, frames, rate, road) {
  if (road?.samples) {
    const points = [];
    for (let i = 0; i < frames; i++) {
      const x = (car.station ?? car.x) + (travelDirection(car) * (car.speed * i)) / rate;
      const future = { ...car, x };
      if (!onTrafficRoad(future, road)) break;
      const pose = trafficPose(future, road);
      const world = pose.world ?? worldPose(road, pose.x, pose.y, pose.heading);
      points.push([pose.x, pose.y, world]);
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

function mapRollout(ego, road, rollout) {
  const cos = Math.cos(ego.heading);
  const sin = Math.sin(ego.heading);
  const worldPoints = [];
  const points = road?.samples ? [] : worldPoints;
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

function actionAt({ actions, speeds, headings }, i, hz) {
  if (actions) return actions[i];
  const turn = headings[i + 1] - headings[i];
  return intervalAction(speeds[i], speeds[i + 1], Math.atan2(Math.sin(turn), Math.cos(turn)), hz);
}

export function planHighway(ego, traffic, road, pedestrians = [], time = 0) {
  // The viewer may request the other paths after the simulation has advanced.
  // Keep the inputs used by deferred rollouts and scoring at this tick.
  ego = { ...ego };
  // Accept a route-relative starting pose for standalone planner calls.
  if (road?.samples && ego.station === undefined) {
    ego = { ...ego, station: ego.x, lateral: ego.y, ...worldPose(road, ego.x, ego.y, ego.heading) };
  }
  const start = ego.station ?? ego.x;
  const unrestricted = fullPavement(ego, road);
  const limitAt = (s) => egoLimit(road?.limitAt?.(s) ?? speedLimit, ego.emergencyMode);
  const lanes = road?.samples
    ? Array.from({ length: sampleAt(road, start).lanes }, (_, i) => 0 - 2 * i)
    : [-1, 1];
  const geometry = {
    roadCenter,
    roadHeading,
    laneWidth,
    outerClearance,
    speedLimit: limitAt(start),
    onRoad(x, y, heading, station) {
      if (road?.onWorldPavement?.(x, y, heading, station) === false) return false;
      if (unrestricted) return true;
      const body = carBodyCenter(x, y, heading);
      const [s, d] = road?.samples ? projectRoute(road, ...body, station + carCenterOffset) : body;
      const sample = road?.samples && sampleAt(road, s);
      return boundaryOffset(sample, d - roadCenter(s, road)) <= outerClearance + boundaryTolerance;
    },
  };
  if (unrestricted) {
    const left = pavedReach(road, start, -1);
    const right = pavedReach(road, start, 1);
    while (lanes.length * laneWidth <= left) lanes.push(-2 * lanes.length);
    geometry.leftClearance = Math.max(outerClearance, left - (lanes.length - 1) * laneWidth);
    geometry.rightClearance = Math.max(outerClearance, right);
  }
  const proposals = quinticProposals(ego, road, lanes, geometry);
  const actors = traffic.map((car) => trafficPose(car, road));
  const predictions =
    road?.samples &&
    (ego.emergencyMode || traffic.some((car) => car.pace || car.yielding || car.oncoming))
      ? predictMappedTraffic(traffic, ego, road, pedestrians, time)
      : actors.map((car) => predictTraffic(car, frames, sampleRate, road));
  const bodyPredictions = predictions.map((points, index) => {
    const headings = trajectoryHeadings(points, actors[index].heading);
    const bodies = points.map(([x, y, world], i) => {
      const body = world
        ? footprint(world.x, world.y, world.heading)
        : footprint(x, y, i === 0 ? actors[index].heading : headings[i]);
      // The soft proximity cost still uses road-aligned distances.
      const [actorX, actorY] = carBodyCenter(x, y, headings[i]);
      return { body, actorX, actorY, center: roadCenter(actorX, road) };
    });
    for (let i = 0; i < bodies.length; i++) {
      const before = bodies[Math.max(0, i - 1)].body;
      const after = bodies[Math.min(i + 1, bodies.length - 1)].body;
      const rate = i === 0 || i === bodies.length - 1 ? sampleRate : sampleRate / 2;
      bodies[i].vx = (after.x - before.x) * rate;
      bodies[i].vy = (after.y - before.y) * rate;
    }
    return bodies;
  });
  const encounters = traffic.map(({ x, speed, oncoming }) => ({ x, speed, oncoming }));
  const pedestrianRadii = pedestrians.map((p) => p.radius);
  const pedestrianPredictions = pedestrians.map((p) => {
    const points = [];
    const departure = pedestrianDeparture(p);
    for (let i = 0; i < frames; i++) {
      const at = time + i / sampleRate;
      if (departure !== null && at > departure + p.duration) break;
      points.push(pedestrianPose(p, at));
    }
    return points;
  });
  // Skew changes the timing of a quintic, but moving variants share the
  // same terminal pose. Stopped variants can retain different headings.
  const returns = new Map();
  function hasReturn(path) {
    const shared = path.constantAcceleration === null && path.terminal.speed > 1e-6;
    if (shared && returns.has(path.terminal)) return returns.get(path.terminal);
    const feasible = canRejoin(road, geometry, path, ego.heading + path.rollout.headings.at(-1));
    if (shared) returns.set(path.terminal, feasible);
    return feasible;
  }
  function scorePath(path, progress, cutoff) {
    const { points } = path;
    const speeds = path.rollout.speeds;
    let excess = 0;
    for (let i = 0; i < speeds.length; i++) {
      const weight = i === 0 || i === speeds.length - 1 ? 0.5 : 1;
      excess += weight * Math.max(0, speeds[i] - limitAt(points[i][0]));
    }
    const speedLimitPenalty = (20 / sampleRate) * excess;
    if (progress - speedLimitPenalty < cutoff) return;
    let roadPenalty = 0;
    let trafficPenalty = 0;
    let roadInfeasible = false;
    let trafficInfeasible = false;
    let nextStepOnRoad = true;
    const projectedBody = [0, 0];
    const closest = new Float64Array(traffic.length);
    for (let i = 0; i < points.length; i++) {
      const [rearX, rearY] = path.worldPoints[i];
      const heading = ego.heading + path.rollout.headings[i];
      const body = footprint(rearX, rearY, heading);
      const { x: bodyX, y: bodyY } = body;
      const [x, y] = road?.samples
        ? projectRoute(road, bodyX, bodyY, points[i][0] + carCenterOffset, projectedBody)
        : [bodyX, bodyY];
      const center = roadCenter(x, road);
      const offset = y - center;
      const sample = road?.samples && sampleAt(road, x);
      const outside = boundaryOffset(sample, offset);
      const speed = path.rollout.speeds[i];
      // Avoid rewarding a stop near the edge just because later samples are stationary.
      const edgeWeight = 20 + 24980 * Math.min(1, Math.max(ego.speed, speed) / 5) ** 2;
      roadInfeasible ||= !unrestricted && outside > outerClearance + boundaryTolerance;
      if (cutoff !== undefined && roadInfeasible) return;
      if (
        !roadInfeasible &&
        road?.onWorldPavement &&
        !road.onWorldPavement(rearX, rearY, heading, points[i][0])
      ) {
        roadInfeasible = true;
        roadPenalty += 25000;
      }
      if (i === 1) nextStepOnRoad = !roadInfeasible;
      if (i > 0 && path.quintic) {
        const action = actionAt(path.rollout, i - 1, sampleRate);
        roadPenalty += 0.08 * Math.max(0, Math.abs(action.lateralAcceleration) - 2.5) ** 2;
      }
      if (unrestricted) {
        // Prefer returning to the route when clear, without enforcing lane edges.
        const weight = ego.returningToLane ? 1 : 0.02;
        roadPenalty += (weight * Math.abs(offset)) / laneWidth;
      } else if (sample?.lanes > 1) {
        const closingLane = Math.max(0, -offset - sample.laneSpan);
        roadPenalty += 10 * closingLane ** 2;
        const laneError = offset - laneWidth * Math.round(offset / laneWidth);
        // Prefer a centred, right-hand lane once there is room to return.
        roadPenalty +=
          edgeWeight * Math.max(0, outside - 0.45) ** 2 +
          0.055 * laneError ** 2 +
          (0.026 * Math.abs(offset)) / laneWidth;
      } else {
        roadPenalty +=
          edgeWeight *
          Math.max(
            0,
            Math.abs(offset) - (road?.samples ? laneTrackingMargin : roadHalfWidth - 1.5),
          ) **
            2;
      }
      for (let actor = 0; actor < pedestrianPredictions.length; actor++) {
        const point = pedestrianPredictions[actor][i];
        if (!point || Math.abs(point.x - bodyX) > 6 || Math.abs(point.y - bodyY) > 6) continue;
        const clearance = pedestrianClearance(bodyX, bodyY, heading, point, pedestrianRadii[actor]);
        trafficInfeasible ||= clearance <= 0;
        trafficPenalty += 50000 * Math.max(0, 1 - clearance / 2) ** 2;
      }
      for (let actor = 0; actor < bodyPredictions.length; actor++) {
        if (i >= bodyPredictions[actor].length) continue;
        const other = bodyPredictions[actor][i];
        const overlap = vehiclesOverlap(body, other.body);
        trafficInfeasible ||= overlap;
        if (overlap) trafficPenalty += 50000;
        const { actorX, actorY } = other;
        // Longitudinal separation is at least the absolute x separation.
        if (Math.abs(actorX - x) >= 8) continue;
        const cosine = Math.cos(roadHeading((x + actorX) / 2, road));
        const longitudinal = (actorX - x) / cosine;
        const lateral = (actorY - other.center - (y - center)) * cosine;
        const proximity = trafficCollisionCost(longitudinal, lateral);
        if (proximity > 0) {
          closest[actor] = Math.max(closest[actor], proximity);
          const relativeSpeed = Math.hypot(
            speed * body.cos - other.vx,
            speed * body.sin - other.vy,
          );
          trafficPenalty += proximity * encounterWeight(relativeSpeed, speed);
        }
        const car = encounters[actor];
        const following = !car.oncoming && longitudinal > 0 && Math.abs(lateral) < carWidth / 2;
        if (following) {
          const gap = Math.max(0, longitudinal - carLength);
          const desiredGap = standstillGap + timeHeadway * speed;
          trafficPenalty += 10 * Math.max(0, 1 - gap / desiredGap) ** 2;
        }
        // Prefer overtaking on the left when approaching a slower car.
        if (
          !unrestricted &&
          sample?.lanes > 1 &&
          !car.oncoming &&
          lateral < -2.3 &&
          car.x > start &&
          speed > car.speed
        )
          trafficPenalty += 0.35;
      }
      if (
        cutoff !== undefined &&
        (trafficInfeasible || progress - roadPenalty - trafficPenalty - speedLimitPenalty < cutoff)
      )
        return;
    }
    // Count static proximity once per actor, even if a slow pass spans many frames.
    for (const proximity of closest) trafficPenalty += 25 * proximity;
    if (
      cutoff !== undefined &&
      progress - roadPenalty - trafficPenalty - speedLimitPenalty < cutoff
    )
      return;
    if (!roadInfeasible && !hasReturn(path)) {
      roadInfeasible = true;
      roadPenalty += 25000;
    }
    path.costTerms = { progress, roadPenalty, trafficPenalty, speedLimitPenalty };
    path.nextStepOnRoad = nextStepOnRoad;
    path.roadInfeasible = roadInfeasible;
    path.trafficInfeasible = trafficInfeasible;
    path.safetyFeasible = !roadInfeasible && !trafficInfeasible;
    path.score = progress - roadPenalty - trafficPenalty - speedLimitPenalty;
  }
  // All penalties are nonnegative, so a shorter proposal cannot beat a
  // feasible winner with a higher score. Keep generation order for ties.
  const ranked = proposals.map(({ progress }, index) => ({ index, progress }));
  ranked.sort((a, b) => b.progress - a.progress);
  const paths = new Array(proposals.length);
  function evaluate(index, cutoff) {
    if (paths[index] === undefined) paths[index] = proposals[index].path() ?? null;
    const path = paths[index];
    if (path && path.score === undefined) scorePath(path, proposals[index].progress, cutoff);
    return path;
  }
  let best;
  let bestIndex;
  for (const { index, progress } of ranked) {
    if (best && progress < best.score) break;
    const path = evaluate(index, best?.score ?? -Infinity);
    if (
      path?.safetyFeasible &&
      (!best || path.score > best.score || (path.score === best.score && index < bestIndex))
    ) {
      best = path;
      bestIndex = index;
    }
  }
  let allPaths;
  function completeScores() {
    if (allPaths) return allPaths;
    for (let i = 0; i < proposals.length; i++) evaluate(i);
    allPaths = paths.filter(Boolean);
    return allPaths;
  }
  if (!best) {
    // When every path is infeasible, minimize safety penalties and break ties by score.
    const candidates = completeScores();
    // A singular projection or excessive curvature can reject even the brakes.
    if (!candidates.length) {
      const stop = rollout(frames, () => [-vehicleLimits.braking, 0], ego.speed, sampleRate);
      const path = { ...mapRollout(ego, road, stop), lane: null, emergency: true };
      scorePath(path, path.points.at(-1)[0] - start);
      candidates.push(path);
    }
    const safetyCost = (path) => path.costTerms.roadPenalty + path.costTerms.trafficPenalty;
    best = candidates.reduce((current, path) => {
      // A predicted violation later in the horizon should never displace a
      // safe first step with one that immediately leaves the road.
      if (road?.samples && path.nextStepOnRoad !== current.nextStepOnRoad)
        return path.nextStepOnRoad ? path : current;
      const difference = safetyCost(path) - safetyCost(current);
      return difference < 0 || (difference === 0 && path.score > current.score) ? path : current;
    });
  }
  // A simulation step only needs the winner. The viewer also reads the
  // complete candidate set, including the scores of rejected paths.
  return {
    get paths() {
      return completeScores();
    },
    best,
    predictions,
    pedestrianPredictions,
  };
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

export function stepHighway(state) {
  const { road } = state;
  const { pedestrians = [], time = 0 } = state;
  const plan = planHighway(state.ego, state.traffic, road, pedestrians, time);
  const { points, rollout } = plan.best;
  const [station, lateral] = points[1];
  const [x, y] = plan.best.worldPoints[1];
  const turn = rollout.headings[1];
  const heading = state.ego.heading + turn;
  const dt = 1 / sampleRate;
  const speed = rollout.speeds[1];
  const action = actionAt(rollout, 0, sampleRate);
  const ego = {
    x,
    y,
    heading,
    speed,
    ...(state.ego.emergencyMode && { emergencyMode: true }),
    ...(speed < 0.25 && { stoppedTicks: (state.ego.stoppedTicks ?? 0) + 1 }),
    ...(road?.samples && { station, lateral }),
    ...(plan.best.quintic && { quintic: plan.best.quintic }),
    longitudinalAcceleration: action.acceleration,
    lateralAcceleration: action.lateralAcceleration,
  };
  const traffic = stepTraffic(state.traffic, dt, state.ego, road, pedestrians, time);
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
  const body = footprint(x, y, heading);
  const center = [body.x, body.y];
  const [bodyX, bodyY] = road?.samples
    ? projectRoute(road, ...center, station + carCenterOffset)
    : center;
  const collisions = traffic.flatMap((car) => {
    const observed = trafficPose(car, road);
    const world =
      observed.world ??
      (road?.samples ? worldPose(road, observed.x, observed.y, observed.heading) : observed);
    const other = footprint(world.x, world.y, world.heading);
    if (!vehiclesOverlap(body, other)) return [];
    const [actorX, actorY] = carBodyCenter(observed.x, observed.y, observed.heading);
    return [{ x: (bodyX + actorX) / 2, y: (bodyY + actorY) / 2, type: 'traffic' }];
  });
  for (const p of pedestrians) {
    const point = pedestrianPose(p, time + dt);
    if (pedestrianClearance(...center, heading, point, p.radius) <= 0)
      collisions.push({ x: point.x, y: point.y, type: 'pedestrian' });
  }
  const offset = bodyY - roadCenter(bodyX, road);
  const outside = boundaryOffset(road?.samples && sampleAt(road, bodyX), offset);
  if (state.ego.returningToLane && outside > laneTrackingMargin) ego.returningToLane = true;
  if (
    (!fullPavement(state.ego, road) && outside > outerClearance + boundaryTolerance) ||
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
