import { worldPose } from './mission.js';
import { trafficPose, crossingTraffic } from './roadPlanner.js';

// Keep functions, the route graph and the rollout bank in the worker.
export function missionFrame({ road, traffic, ego, plan, time, distance, complete }) {
  const pose = ({ x, y, heading, world }) => world ?? worldPose(road, x, y, heading);
  const actors = [
    ...traffic.map((car) => ({ ...pose(trafficPose(car, road)), id: car.id })),
    ...crossingTraffic(road).map((car) => ({ ...pose(car), id: 'cross-' + car.arrival })),
  ];
  const frame = { ego, car: pose(ego), actors, time, distance, complete };
  if (!plan) return frame;
  const stride = plan.best.points.length * 2;
  const coordinates = new Float64Array(stride * plan.paths.length);
  const paths = plan.paths.map(({ points, score, safetyFeasible, costTerms }, i) => {
    let offset = i * stride;
    for (const [s, d] of points) {
      const { x, y } = worldPose(road, s, d);
      coordinates[offset++] = x;
      coordinates[offset++] = y;
    }
    return { score, safetyFeasible, costTerms, offset: i * stride };
  });
  frame.plan = {
    paths,
    best: paths[plan.paths.indexOf(plan.best)],
    coordinates,
    stride,
    predictions: plan.predictions,
  };
  return frame;
}

export function interpolatePose(a, b, t) {
  const delta = b.heading - a.heading;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    heading: a.heading + Math.atan2(Math.sin(delta), Math.cos(delta)) * t,
  };
}

export function interpolateFrame(from, to, t) {
  if (!to) return from;
  return {
    ...from,
    car: interpolatePose(from.car, to.car, t),
    ego: {
      ...from.ego,
      x: from.ego.x + (to.ego.x - from.ego.x) * t,
      speed: from.ego.speed + (to.ego.speed - from.ego.speed) * t,
    },
    actors: from.actors.map((actor) => {
      const next = to.actors.find((a) => a.id === actor.id);
      return next ? interpolatePose(actor, next, t) : actor;
    }),
  };
}
