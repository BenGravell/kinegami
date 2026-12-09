import { continuousSpeedCoefficients } from './continuousSpeed.js';
import { rolloutCoefficients } from './rollout.js';
import { minimizeLBFGS } from './lbfgs.js';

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
export function roadCurvature(x) {
  const slope = (9 / 65) * Math.cos(x / 65) + (4 / 27) * Math.cos(x / 27);
  const second = (-9 / 65 ** 2) * Math.sin(x / 65) - (4 / 27 ** 2) * Math.sin(x / 27);
  return second / (1 + slope ** 2) ** 1.5;
}
export function trafficPose(car) {
  return {
    ...car,
    y: roadCenter(car.x) + (car.lane * laneWidth) / 2,
    heading: roadHeading(car.x),
    curvature: roadCurvature(car.x),
    acceleration: car.acceleration ?? 0,
  };
}

// Kinematic bicycle propagation with constant acceleration and curvature over the horizon.
export function predictTraffic(car, frames, rate) {
  let { x, y, heading, speed } = car;
  const points = [[x, y]];
  for (let i = 1; i < frames; i++) {
    const nextSpeed = Math.min(speedLimit, Math.max(0, speed + car.acceleration / rate));
    const distance = (speed + nextSpeed) / (2 * rate);
    const turn = distance * car.curvature;
    x += distance * Math.cos(heading + turn / 2);
    y += distance * Math.sin(heading + turn / 2);
    heading += turn;
    speed = nextSpeed;
    points.push([x, y]);
  }
  return points;
}

export function planHighway(bank, ego, traffic) {
  const rows = continuousSpeedCoefficients(bank, ego.speed, 256);
  const predictions = traffic.map((car) =>
    predictTraffic(trafficPose(car), bank.frames, bank.sample_rate_hz),
  );
  const cos = Math.cos(ego.heading);
  const sin = Math.sin(ego.heading);
  const makePath = (coefficients) => {
    const rollout = rolloutCoefficients(bank, coefficients, ego.speed, speedLimit);
    const points = rollout.points.map(([x, y]) => [
      ego.x + x * cos - y * sin,
      ego.y + x * sin + y * cos,
    ]);
    return { points, rollout, coefficients };
  };
  const candidates = rows.flatMap((row) => {
    return [makePath(row), makePath(row.map((value, i) => (i < 4 ? value : -value)))];
  });
  const feasible = ({ points }) =>
    points.every(
      ([x, y], i) =>
        Math.abs(y - roadCenter(x)) <= roadHalfWidth - 1 &&
        predictions.every((prediction) => {
          const [actorX, actorY] = prediction[i];
          return Math.abs(actorX - x) >= 5 || Math.abs(y - actorY) >= 2.2;
        }),
    );
  const paths = candidates;
  const scorePath = (path) => {
    const { points, rollout } = path;
    let penalty = 0;
    for (const [i, [x, y]] of points.entries()) {
      const offset = y - roadCenter(x);
      penalty += 100 * Math.max(0, Math.abs(offset) - (roadHalfWidth - 1.5)) ** 2;
      penalty += 1000 * Math.max(0, Math.abs(offset) - (roadHalfWidth - 1)) ** 2;
      penalty += 0.015 * (offset - laneWidth / 2) ** 2;
      penalty += 0.1 * (rollout.speeds[i] - targetSpeed) ** 2;
      for (const prediction of predictions) {
        const [actorX, actorY] = prediction[i];
        const longitudinalGap = actorX - x;
        const longitudinalOverlap = Math.max(0, 5 - Math.abs(longitudinalGap));
        const lateralOverlap = Math.max(0, 2.2 - Math.abs(y - actorY));
        penalty += 100 * longitudinalOverlap ** 2 * lateralOverlap ** 2;
        // Prefer an early slowdown to reaching the next replan with no braking room.
        const desiredGap = 6 + rollout.speeds[i] * 1.5;
        if (longitudinalGap > 0 && longitudinalGap < desiredGap) {
          const lateralWeight = Math.max(0, 1 - Math.abs(y - actorY) / 5);
          penalty += 10 * (desiredGap - longitudinalGap) * lateralWeight;
        }
      }
    }
    const score = points.at(-1)[0] - ego.x - penalty;
    return score;
  };
  for (const path of paths) {
    path.score = scorePath(path);
    path.feasible = feasible(path);
  }
  const sampledBest = paths.reduce((best, path) => (path.score > best.score ? path : best));
  // Subtract the best score before exponentiation for numerical stability.
  const temperature = 10;
  const weights = paths.map((path) => Math.exp((path.score - sampledBest.score) / temperature));
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const nominal = sampledBest.coefficients.map(
    (_, i) =>
      paths.reduce((sum, path, j) => sum + weights[j] * path.coefficients[i], 0) / weightSum,
  );
  const evaluate = (coefficients) => -scorePath(makePath(coefficients));
  const refined = makePath(minimizeLBFGS(nominal, evaluate));
  refined.score = scorePath(refined);
  refined.feasible = feasible(refined);
  const best = refined.score >= sampledBest.score ? refined : sampledBest;
  return { paths, best, predictions, nominal };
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
  const vehicleCollision = traffic.some((car) => {
    const observed = trafficPose(car);
    return Math.abs(x - observed.x) < 4.5 && Math.abs(y - observed.y) < 1.9;
  });
  const roadCollision = Math.abs(y - roadCenter(x)) > roadHalfWidth - 1;
  const collisionReason = roadCollision ? 'road boundary' : vehicleCollision ? 'traffic' : null;
  return {
    ego,
    traffic,
    distance: Math.max(0, x),
    collision: Boolean(collisionReason),
    collisionReason,
    plan,
  };
}
