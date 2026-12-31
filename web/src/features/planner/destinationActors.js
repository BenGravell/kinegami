import { carLength, carWidth } from '../../visualization/carGeometry.js';
import { worldPose } from './worldPose.js';
import { laneWidth } from './roadGeometry.js';
import { crosswalkAt } from './cityMap.js';
import { inSirenSector } from './siren.js';

export const carLimit = 8;
export const pedestrianLimit = 3;
const radius = 0.4;

export const travelDirection = (car) => (car.oncoming ? -1 : 1);

// Sample a stable field along the road. Rechecking an occupied spawn point
// does not advance the random sequence or change another actor's behavior.
export function variation(seed, station, channel) {
  const value = Math.sin(seed + station * 12.9898 + channel * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

// Reuse vacant slots beyond the planning horizon. A new trip through a slot
// gets a fresh playback ID so interpolation never sweeps a car across town.
export function fillTraffic(road, traffic, station, firstGap, seed) {
  const cars = [...traffic];
  const previous = traffic
    .filter((car) => car.track)
    .map((car) => road.actorPose(car, car.x).world);
  function clearOfPreviousRoad(x, lateral) {
    if (!previous.length) return true;
    const pose = worldPose(road, x, lateral);
    return previous.every((point) => Math.hypot(point.x - pose.x, point.y - pose.y) >= 32);
  }
  const end = Math.min(road.samples.length - 1, station + 190);
  // Give approaching traffic its own spacing so a queue in ego's lane can't block it.
  const oncoming = cars.filter((car) => car.oncoming && !car.track);
  for (
    let x = Math.ceil(station + firstGap);
    x <= end && cars.length < carLimit && oncoming.length < 2;
    x += 5
  ) {
    const sample = road.samples[x];
    if (!sample.twoWay || oncoming.some((car) => Math.abs(car.x - x) < 70)) continue;
    if (!clearOfPreviousRoad(x, -2 * sample.offset)) continue;
    const pace = 0.65 + 0.33 * variation(seed, x, 12);
    const car = { x, lane: -2, oncoming: true, pace, speed: sample.limit * pace };
    cars.push(car);
    oncoming.push(car);
  }
  for (let x = Math.ceil(station + firstGap); x <= end && cars.length < carLimit; x += 5) {
    const sample = road.samples[x];
    const through = !!road.throughPose && x < road.exit;
    const lanes = 1 + Math.floor(sample.laneSpan / laneWidth);
    const lane = 0 - 2 * Math.floor(variation(seed, x, 0) * lanes);
    if (
      cars.some(
        (car) => !car.track && !car.oncoming && Math.abs(car.x - x) < (car.lane === lane ? 32 : 20),
      )
    )
      continue;
    if (!clearOfPreviousRoad(x, (lane * laneWidth) / 2)) continue;
    const pace = sample.walkable
      ? 0.65 + 0.33 * variation(seed, x, 1)
      : 0.48 + 0.5 * variation(seed, x, 1);
    const nextChange = 5 + 15 * variation(seed, x, 13);
    const changeInterval = 18 + 15 * variation(seed, x, 14);
    cars.push({ x, lane, through, pace, speed: sample.limit * pace, nextChange, changeInterval });
  }
  return cars;
}

// Keep the endpoints in world coordinates across live route changes.
function crossing({ x, y, angle, lane, halfLength }, station, time, seed) {
  const antagonistic = variation(seed, station, 2) < 0.5;
  const direction = variation(seed, station, 3) < 0.5 ? 1 : -1;
  const side = direction * halfLength;
  const start = { x: x - side * Math.sin(angle), y: y + side * Math.cos(angle) };
  const walkingSpeed = 1.2 + 0.6 * variation(seed, station, 4);
  const pauseAt = Math.abs(side - lane) / walkingSpeed;
  const pause = antagonistic ? 1 + 1.5 * variation(seed, station, 5) : 0;
  return {
    id: 'pedestrian-' + time + '-' + station,
    station,
    radius,
    start,
    heading: angle - (direction * Math.PI) / 2,
    walkingSpeed,
    pauseAt,
    pause,
    duration: (2 * halfLength) / walkingSpeed + pause,
    antagonistic,
    scheduled: antagonistic ? null : time + 2 + 10 * variation(seed, station, 6),
    startTime: null,
  };
}

export function pedestrianDeparture(pedestrian) {
  return pedestrian.waitingForAmbulance ? null : (pedestrian.startTime ?? pedestrian.scheduled);
}

function retreatDistance({ waitingForAmbulance, walkingSpeed }, time) {
  const { since, distance } = waitingForAmbulance;
  return Math.min(distance, Math.max(0, time - since) * walkingSpeed);
}

export function pedestrianPose(pedestrian, time) {
  const { start, heading, pause, pauseAt, duration, walkingSpeed } = pedestrian;
  const departure = pedestrianDeparture(pedestrian);
  const elapsed = departure === null ? 0 : Math.max(0, Math.min(duration, time - departure));
  const distance = pedestrian.waitingForAmbulance
    ? -retreatDistance(pedestrian, time)
    : walkingSpeed * (elapsed - Math.min(pause, Math.max(0, elapsed - pauseAt)));
  return {
    x: start.x + distance * Math.cos(heading),
    y: start.y + distance * Math.sin(heading),
    heading,
  };
}

function waitForAmbulance(p, road, ego, time) {
  if (p.waitingForAmbulance) return p;
  // The painted stripes can end inside the driving lane. Step back far enough
  // to clear the vehicle and its two-metre planning margin.
  const lane = worldPose(road, p.station, ego.lateral);
  const lateral =
    (p.start.y - lane.y) * Math.cos(lane.heading) - (p.start.x - lane.x) * Math.sin(lane.heading);
  const distance = Math.max(0, carWidth / 2 + p.radius + 2 - Math.abs(lateral));
  return { ...p, waitingForAmbulance: { since: time, distance } };
}

function startCrossing(p, time) {
  if (!p.waitingForAmbulance) return { ...p, startTime: time };
  const extra = retreatDistance(p, time) / p.walkingSpeed;
  return {
    ...p,
    start: pedestrianPose(p, time),
    pauseAt: p.pauseAt + extra,
    duration: p.duration + extra,
    waitingForAmbulance: null,
    startTime: time,
  };
}

// Distance from the disk to the oriented car footprint, negative on overlap.
export function pedestrianClearance(x, y, heading, point, radius) {
  const dx = point.x - x;
  const dy = point.y - y;
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  const along = Math.abs(dx * cos + dy * sin) - carLength / 2;
  const across = Math.abs(dy * cos - dx * sin) - carWidth / 2;
  return Math.hypot(Math.max(0, along), Math.max(0, across)) - radius;
}

export function updatePedestrians({
  road,
  time,
  ego,
  traffic,
  pedestrians = [],
  nextCrossing,
  seed,
}) {
  const active = pedestrians.filter((p) => {
    if (p.startTime !== null) return time < p.startTime + p.duration;
    return !p.detached && (p.waitingForAmbulance || p.station > ego.station + 5);
  });
  let station = Math.max(nextCrossing ?? 0, Math.ceil(ego.station + 35));
  const end = Math.min(road.length - 10, ego.station + 100);
  while (station <= end && active.length < pedestrianLimit) {
    const sample = road.samples[station];
    const mark = sample.walkable && crosswalkAt(sample);
    if (!mark) {
      station++;
      continue;
    }
    active.push(crossing(mark, station, time, seed));
    station += 100 + Math.floor(50 * variation(seed, station, 7));
  }
  const waiting = active.map((p) => {
    const gap = p.station - ego.station;
    const siren =
      ego.emergencyMode && !p.detached && inSirenSector(ego, worldPose(road, p.station));
    if (p.startTime !== null) {
      if (!siren || !p.pause) return p;
      // Keep time already spent standing still, but finish crossing without another pause.
      const pause = Math.min(p.pause, Math.max(0, time - p.startTime - p.pauseAt));
      return { ...p, pause, duration: p.duration - (p.pause - pause) };
    }
    // Keep a waiting walker at the curb until the rear of the ambulance clears the crossing.
    if (siren || (p.waitingForAmbulance && gap >= -carLength && (ego.emergencyMode || gap <= 5)))
      return waitForAmbulance(p, road, ego, time);
    // Time the first step to put the walker in ego's lane on arrival.
    if (p.antagonistic && gap > 5 + ego.speed * (p.pauseAt + 1.5)) return p;
    if (p.scheduled > time) return p;
    // Let a car already passing the curb clear the crossing before stepping out.
    const occupied =
      (gap >= -carLength && gap < 5 + ego.speed * 0.8) ||
      traffic.some((car) => {
        const gap = (p.station - car.x) * travelDirection(car);
        return !car.track && gap > -3 && gap < 7;
      });
    return occupied ? { ...p, scheduled: time + 0.2 } : startCrossing(p, time);
  });
  return { pedestrians: waiting, nextCrossing: station };
}
