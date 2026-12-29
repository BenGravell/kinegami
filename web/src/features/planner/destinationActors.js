import { carLength, carWidth } from '../../visualization/carSprite.js';
import { worldPose } from './worldPose.js';
import { laneWidth } from './roadGeometry.js';

export const carLimit = 8;
export const pedestrianLimit = 3;
const radius = 0.4;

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
  const end = Math.min(road.samples.length - 1, station + 190);
  for (let x = Math.ceil(station + firstGap); x <= end && cars.length < carLimit; x += 5) {
    const sample = road.samples[x];
    const through = !!road.throughPose && x < road.exit;
    const lanes = 1 + Math.floor(sample.laneSpan / laneWidth);
    const lane = 0 - 2 * Math.floor(variation(seed, x, 0) * lanes);
    if (cars.some((car) => !car.track && Math.abs(car.x - x) < (car.lane === lane ? 32 : 20)))
      continue;
    if (previous.length) {
      const pose = worldPose(road, x, (lane * laneWidth) / 2);
      if (previous.some((point) => Math.hypot(point.x - pose.x, point.y - pose.y) < 32)) continue;
    }
    const pace = sample.walkable
      ? 0.65 + 0.33 * variation(seed, x, 1)
      : 0.48 + 0.5 * variation(seed, x, 1);
    cars.push({ x, lane, through, pace, speed: sample.limit * pace });
  }
  return cars;
}

// Keep the endpoints in world coordinates across live route changes.
function crossing(road, station, time, seed) {
  const { halfWidth, offset, tangent } = road.samples[station];
  const antagonistic = variation(seed, station, 2) < 0.5;
  const direction = variation(seed, station, 3) < 0.5 ? 1 : -1;
  const side = direction * (halfWidth + radius);
  const start = worldPose(road, station, side, 0, true);
  const walkingSpeed = 1.2 + 0.6 * variation(seed, station, 4);
  const pauseAt = Math.abs(side - offset) / walkingSpeed;
  const pause = antagonistic ? 1 + 1.5 * variation(seed, station, 5) : 0;
  return {
    id: 'pedestrian-' + time + '-' + station,
    station,
    radius,
    start,
    heading: tangent - (direction * Math.PI) / 2,
    walkingSpeed,
    pauseAt,
    pause,
    duration: (2 * Math.abs(side)) / walkingSpeed + pause,
    antagonistic,
    scheduled: antagonistic ? null : time + 2 + 10 * variation(seed, station, 6),
    startTime: null,
  };
}

export function pedestrianPose(pedestrian, time) {
  const { start, heading, startTime, scheduled, pause, pauseAt, duration, walkingSpeed } =
    pedestrian;
  const departure = startTime ?? scheduled;
  const elapsed = departure === null ? 0 : Math.max(0, Math.min(duration, time - departure));
  const distance = walkingSpeed * (elapsed - Math.min(pause, Math.max(0, elapsed - pauseAt)));
  return {
    x: start.x + distance * Math.cos(heading),
    y: start.y + distance * Math.sin(heading),
    heading,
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
    return !p.detached && p.station > ego.station + 5;
  });
  let station = Math.max(nextCrossing ?? 0, Math.ceil(ego.station + 35));
  const end = Math.min(road.length - 10, ego.station + 100);
  while (station <= end && active.length < pedestrianLimit) {
    const sample = road.samples[station];
    const before = road.samples[station - 6];
    const after = road.samples[station + 6];
    if (
      !sample.walkable ||
      !before.walkable ||
      !after.walkable ||
      sample.halfWidth - Math.abs(sample.offset) < 1.4 ||
      Math.cos(before.tangent - after.tangent) < 0.99 ||
      Math.abs(before.offset - after.offset) > 0.3
    ) {
      station++;
      continue;
    }
    active.push(crossing(road, station, time, seed));
    station += 100 + Math.floor(50 * variation(seed, station, 7));
  }
  const waiting = active.map((p) => {
    if (p.startTime !== null) return p;
    const gap = p.station - ego.station;
    // Time the first step to put the walker in ego's lane on arrival.
    if (p.antagonistic && gap > 5 + ego.speed * (p.pauseAt + 1.5)) return p;
    if (p.scheduled > time) return p;
    // Let a car already passing the curb clear the crossing before stepping out.
    const occupied =
      gap < 5 + ego.speed * 0.8 ||
      traffic.some((car) => !car.track && car.x > p.station - 7 && car.x < p.station + 3);
    return occupied ? { ...p, scheduled: time + 0.2 } : { ...p, startTime: time };
  });
  return { pedestrians: waiting, nextCrossing: station };
}
