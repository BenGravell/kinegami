import { frenetEndpoint, projectStart, referenceLine } from '../planner/frenetReference.js';
import { axis } from '../planner/quinticAxis.js';
import { learnedTrajectories } from '../planner/quinticPlanner.js';
import { ease, mix } from '../../visualization/trajectoryPose.js';

// Keep the learned terminal states and lateral timing stable as the road bends.
export function makeCandidates() {
  const offsets = [-10.2, -6.8, -3.4, 0, 3.4, 6.8, 10.2];
  return [2, 5, 8, 11, 14, 17, 19].flatMap((speed) =>
    learnedTrajectories(speed, offsets).map(({ terminal, skew }) => ({
      speed,
      terminal,
      lateral: axis(0, 0, 0, terminal.lateral, 0, skew),
    })),
  );
}

function profile(random, shape) {
  const direction = random() < 0.5 ? -1 : 1;
  const curvature = direction * (0.003 + 0.002 * random());
  const frequency = Math.PI / (105 + 25 * random());
  const phase = random() * 2 * Math.PI;
  const wavelength = 90 + 60 * random();
  // The second derivative of the cosine profile changes sign halfway through.
  const center =
    shape === 'straight'
      ? () => 0
      : shape === 'curve'
        ? (q) => (curvature * q * q) / 2
        : (q) => (3 * curvature * (1 - Math.cos(frequency * q))) / frequency ** 2;
  return {
    center,
    halfWidth: (q, time) =>
      13 + 1.4 * Math.sin(phase + (2 * Math.PI * q) / wavelength - time / 9000),
  };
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
    return profile(random, previous);
  }
  let a = nextProfile();
  let b = nextProfile();
  let index = 0;
  return (time) => {
    const phase = time / 14000;
    while (index < Math.floor(phase)) {
      a = b;
      b = nextProfile();
      index++;
    }
    const blend = ease(0, 1, phase - index);
    const from = a;
    const to = b;
    const line = referenceLine(null, {
      roadCenter: (q) => mix(from.center(q), to.center(q), blend),
    });
    const start = projectStart(line, { x: 0, y: 0 });
    const halfWidth = (q) => mix(from.halfWidth(q, time), to.halfWidth(q, time), blend);
    return { line, start, halfWidth };
  };
}

export function planCoverPath({ line, start }, { speed, terminal, lateral }) {
  const { distance, lateral: offset, speed: endSpeed } = terminal;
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
