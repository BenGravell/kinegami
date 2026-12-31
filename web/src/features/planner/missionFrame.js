import { stopAtDestination, worldPose } from './mission.js';
import { trafficPose } from './roadPlanner.js';
import { pedestrianPose } from './destinationActors.js';

// Keep functions, the route graph and candidate paths in the worker.
export function missionFrame({
  road,
  traffic,
  pedestrians = [],
  ego,
  plan,
  time,
  distance,
  complete,
}) {
  const pose = ({ x, y, heading, world }) => world ?? worldPose(road, x, y, heading);
  const actors = [...traffic.map((car) => ({ ...pose(trafficPose(car, road)), id: car.id }))];
  const frame = { ego, car: ego, actors, time, distance, complete };
  for (const [i, p] of pedestrians.entries()) {
    const prediction = plan?.pedestrianPredictions[i].map(({ x, y }) => [x, y]);
    actors.push({ ...pedestrianPose(p, time), id: p.id, radius: p.radius, prediction });
  }
  if (!plan) return frame;
  // Project once per tick and keep the forecast with its actor, even when
  // another vehicle leaves the scene and the array indices shift.
  plan.predictions.forEach((points, index) => {
    actors[index].prediction = points.map(([s, d, world]) => {
      const { x, y } = world ?? worldPose(road, s, d);
      return [x, y];
    });
  });
  const stride = plan.best.points.length * 2;
  const candidates = plan.paths;
  const coordinates = new Float64Array(stride * candidates.length);
  const paths = candidates.map(({ points, worldPoints, score, safetyFeasible, costTerms }, i) => {
    let offset = i * stride;
    // Keep the fixed stride for playback, holding the first finish crossing
    // for the rest of the rollout instead of drawing beyond the destination.
    let finish;
    for (const [index, [s]] of points.entries()) {
      if (!finish && s >= road.length) {
        const prevS = points[index - 1]?.[0] ?? s;
        const t = s > prevS ? (road.length - prevS) / (s - prevS) : 0;
        const [x, y] = worldPoints[index - 1] ?? worldPoints[index];
        const [u, v] = worldPoints[index];
        finish = [x + t * (u - x), y + t * (v - y)];
      }
      const [x, y] = finish ?? worldPoints[index];
      coordinates[offset++] = x;
      coordinates[offset++] = y;
    }
    return { score, safetyFeasible, costTerms, offset: i * stride };
  });
  frame.plan = {
    paths,
    best: paths[candidates.indexOf(plan.best)],
    coordinates,
    stride,
  };
  return frame;
}

// A tap on the committed approach can shorten the route inside the playback
// buffer. Its old forecasts are invalid, even for frames before the new finish.
export function shortenFrame(frame, previous, road) {
  if (!frame) return frame;
  const updated = { ...frame, road, plan: undefined, complete: frame.ego.station >= road.length };
  if (updated.complete) {
    const ego = stopAtDestination(previous.ego, frame.ego, road.length);
    updated.ego = ego;
    updated.distance = road.length;
    updated.car = ego;
  }
  return updated;
}

export function interpolatePose(a, b, t) {
  const delta = b.heading - a.heading;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    heading: a.heading + Math.atan2(Math.sin(delta), Math.cos(delta)) * t,
  };
}

function interpolatePath(from, to, t) {
  if (!from?.length || !to?.length || !t) return from;
  if (t === 1) return to;
  // A forecast may end early at the map boundary. Hold its final point
  // rather than stretching earlier samples across the remaining horizon.
  return Array.from({ length: Math.max(from.length, to.length) }, (_, i) => {
    const [x, y] = from[Math.min(i, from.length - 1)];
    const [u, v] = to[Math.min(i, to.length - 1)];
    return [x + (u - x) * t, y + (v - y) * t];
  });
}

export function selectedTrajectory({ plan, nextFuture, fraction }) {
  return plan ? interpolatePath(plan.future, nextFuture, fraction) : [];
}

export function interpolateFrame(from, to, t) {
  if (!to) return from;
  const ego = {
    ...from.ego,
    ...interpolatePose(from.ego, to.ego, t),
    station: from.ego.station + (to.ego.station - from.ego.station) * t,
    lateral: from.ego.lateral + (to.ego.lateral - from.ego.lateral) * t,
    speed: from.ego.speed + (to.ego.speed - from.ego.speed) * t,
  };
  return {
    ...from,
    nextFuture: to.plan?.future,
    fraction: t,
    car: ego,
    ego,
    actors: from.actors.map((actor) => {
      const next = to.actors.find((a) => a.id === actor.id);
      if (!next) return actor;
      return {
        ...actor,
        ...interpolatePose(actor, next, t),
        prediction: interpolatePath(actor.prediction, next.prediction, t),
      };
    }),
  };
}
