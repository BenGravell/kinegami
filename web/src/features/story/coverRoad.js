import { frenetEndpoint, projectStart, referenceLine } from '../planner/frenetReference.js';
import { axis } from '../planner/quinticAxis.js';
import { learnedTrajectories } from '../planner/quinticPlanner.js';
import { mix } from '../../visualization/trajectoryPose.js';

// Keep the learned terminal states and lateral timing stable as the road bends.
export function makeCandidates() {
  const offsets = [-10.2, -6.8, -3.4, 0, 3.4, 6.8, 10.2];
  return [2, 5, 8, 11, 14, 17, 19].flatMap((speed) =>
    learnedTrajectories(speed, offsets).map(({ terminal, skew }) =>
      candidate(speed, terminal.distance, terminal.lateral, terminal.speed, skew),
    ),
  );
}

function candidate(speed, distance, offset, endSpeed, skew) {
  const lateral = axis(0, 0, 0, offset, 0, skew);
  return { speed, distance, offset, endSpeed, skew, lateral };
}

// Interpolate the boundary conditions before planning in the moving road frame.
export function blendCandidates(from, to, blend) {
  if (blend === 0) return from;
  if (blend === 1) return to;
  return candidate(
    mix(from.speed, to.speed, blend),
    mix(from.distance, to.distance, blend),
    mix(from.offset, to.offset, blend),
    mix(from.endSpeed, to.endSpeed, blend),
    mix(from.skew, to.skew, blend),
  );
}

function profile(random, shape) {
  if (shape === 'straight') return () => 0;
  const direction = random() < 0.5 ? -1 : 1;
  const curvature = direction * (0.003 + 0.002 * random());
  if (shape === 'curve') return (q) => (curvature * q * q) / 2;
  // The second derivative of the cosine profile changes sign halfway through.
  const frequency = Math.PI / (105 + 25 * random());
  return (q) => (3 * curvature * (1 - Math.cos(frequency * q))) / frequency ** 2;
}

function roadFrame(roadCenter) {
  const line = referenceLine(null, { roadCenter });
  const start = projectStart(line, { x: 0, y: 0 });
  return { line, start };
}

export function makeCoverRoad(random = Math.random) {
  // Shuffle each group so all three shapes recur, starting with a bend.
  const shapes = ['curve', 's', 'straight'];
  let order = [];
  let previous = 'straight';
  function nextProfile() {
    if (!order.length) {
      const choices = shapes.filter((shape) => shape !== previous);
      const first = choices[Math.floor(random() * choices.length)];
      const rest = shapes.filter((shape) => shape !== first);
      order = [first, ...(random() < 0.5 ? rest : rest.reverse())];
    }
    previous = order.shift();
    const center = profile(random, previous);
    return { center, road: roadFrame(center) };
  }
  let from = nextProfile();
  let to = nextProfile();
  let index = 0;
  return (cycle, blend) => {
    while (index < cycle) {
      from = to;
      to = nextProfile();
      index++;
    }
    if (blend === 0) return from.road;
    if (blend === 1) return to.road;
    const a = from.center;
    const b = to.center;
    return roadFrame((q) => mix(a(q), b(q), blend));
  };
}

export function planCoverPath({ line, start }, { speed, distance, offset, endSpeed, lateral }) {
  const end = frenetEndpoint(line, start, distance, offset, endSpeed);
  const station = axis(start.q, speed / start.h, 0, end.terminal.q, end.rate);
  return (time) => {
    const s = station(time);
    const d = lateral(time);
    const frame = line(s.p);
    const along = (frame.length - d.p * frame.turn) * s.v;
    // At a stop, rounding errors in the two zero velocities mustn't flip the car.
    const yaw = Math.hypot(along, d.v) < 1e-6 ? 0 : Math.atan2(d.v, along);
    const heading = Math.atan2(frame.sin, frame.cos) + yaw;
    return [frame.x - d.p * frame.sin, frame.y + d.p * frame.cos, heading];
  };
}
