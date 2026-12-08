import { continuousSpeedCoefficients } from './continuousSpeed.js';
import { rolloutCoefficients } from './rollout.js';

export const laneWidth = 3.4;
export const roadHalfWidth = laneWidth;
export const speedLimit = 20;
export const targetSpeed = 12;

// Superimposed long and short bends form a continuous neighborhood route.
export function roadCenter(x) {
  return 9 * Math.sin(x / 65) + 4 * Math.sin(x / 27);
}
export function roadHeading(x) {
  return Math.atan((9 / 65) * Math.cos(x / 65) + (4 / 27) * Math.cos(x / 27));
}
export function trafficPose(car) {
  return { ...car, y: roadCenter(car.x) + (car.lane * laneWidth) / 2, heading: roadHeading(car.x) };
}

// Traffic is deliberately frozen at its observed positions for the whole horizon.
export function planHighway(bank, ego, traffic) {
  const rows = continuousSpeedCoefficients(bank, ego.speed, 256);
  const cos = Math.cos(ego.heading);
  const sin = Math.sin(ego.heading);
  let best;
  const paths = rows.map((row) => {
    const rollout = rolloutCoefficients(bank, row, ego.speed, speedLimit);
    const points = rollout.points.map(([x, y]) => [
      ego.x + x * cos - y * sin,
      ego.y + x * sin + y * cos,
    ]);
    let penalty = 0;
    for (const [i, [x, y]] of points.entries()) {
      const offset = y - roadCenter(x);
      if (Math.abs(offset) > roadHalfWidth - 1) penalty += 100;
      penalty += 0.015 * (offset - laneWidth / 2) ** 2;
      penalty += 0.004 * (rollout.speeds[i] - targetSpeed) ** 2;
      for (const car of traffic) {
        const observed = trafficPose(car);
        if (Math.abs(x - observed.x) < 5 && Math.abs(y - observed.y) < 2.2) penalty += 100;
      }
    }
    const score = points.at(-1)[0] - ego.x - penalty;
    const path = { points, score, rollout };
    if (!best || score > best.score) best = path;
    return path;
  });
  return { paths, best };
}

export function initialHighway() {
  return {
    ego: { x: 0, y: laneWidth / 2, heading: roadHeading(0), speed: 10 },
    traffic: [
      { x: 55, lane: 1, speed: 8 },
      { x: 90, lane: -1, speed: 6 },
      { x: 130, lane: 1, speed: 10 },
      { x: 175, lane: -1, speed: 7 },
      { x: 220, lane: 1, speed: 9 },
    ],
    distance: 0,
    collision: false,
  };
}

export function stepHighway(bank, state) {
  const plan = planHighway(bank, state.ego, state.traffic);
  const { points, rollout } = plan.best;
  const [x, y] = points[1];
  const [localX, localY] = rollout.points[1];
  // Midpoint integration gives half the first interval's heading change.
  const heading = state.ego.heading + 2 * Math.atan2(localY, localX);
  const ego = { x, y, heading, speed: rollout.speeds[1] };
  const dt = 1 / bank.sample_rate_hz;
  const traffic = state.traffic.map((car) => {
    const moved = { ...car, x: car.x + car.speed * Math.cos(roadHeading(car.x)) * dt };
    if (moved.x < ego.x - 25) moved.x += 250;
    return moved;
  });
  const collision = traffic.some((car) => {
    const observed = trafficPose(car);
    return Math.abs(x - observed.x) < 4.5 && Math.abs(y - observed.y) < 1.9;
  });
  return { ego, traffic, distance: Math.max(0, x), collision, plan };
}
