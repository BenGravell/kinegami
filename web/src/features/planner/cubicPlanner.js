import { vehicleLimits as limits } from './roadGeometry.js';
import { projectRoute, routePose, terminalTargets } from './worldPose.js';

const angle = (x) => Math.atan2(Math.sin(x), Math.cos(x));

export function cubicAxis(p0, v0, p1, v1, T) {
  const mean = (p1 - p0) / T;
  const a = (3 * mean - 2 * v0 - v1) / T;
  const b = (v0 + v1 - 2 * mean) / (T * T);
  return (t) => ({
    p: p0 + t * (v0 + t * (a + t * b)),
    v: v0 + t * (2 * a + 3 * t * b),
    a: 2 * a + 6 * t * b,
  });
}

export function cubicCandidates(bank, ego, road, lanes, geometry) {
  const { frames, sample_rate_hz: hz } = bank;
  const T = (frames - 1) / hz;
  const mapped = !!road?.samples;
  const start = ego;
  const target = terminalTargets(ego, road, geometry);
  const paths = [];
  const low = Math.max(0, ego.speed - limits.braking * T),
    high = ego.speed + limits.acceleration * T;
  const speeds = Array.from({ length: 9 }, (_, i) => low + ((high - low) * i) / 8);
  const limit = Math.min(
    high,
    Math.max(low, road?.limitAt?.(ego.station ?? ego.x) ?? geometry.speedLimit),
  );
  speeds[Math.round((8 * (limit - low)) / (high - low))] = limit;

  function connect(end, speed, lane, emergency = false) {
    const cos = Math.cos(start.heading),
      sin = Math.sin(start.heading);
    const X = cubicAxis(start.x, ego.speed * cos, end.x, speed * Math.cos(end.heading), T);
    const Y = cubicAxis(start.y, ego.speed * sin, end.y, speed * Math.sin(end.heading), T);
    const points = [],
      worldPoints = [],
      headings = [],
      speeds = [];
    let station = ego.station ?? ego.x,
      heading = start.heading;
    for (let i = 0; i < frames; i++) {
      const t = i / hz;
      const x = X(t),
        y = Y(t);
      let v = Math.hypot(x.v, y.v);
      if (emergency) {
        const elapsed = Math.min(t, ego.speed / limits.braking);
        const travel = elapsed * (ego.speed - (limits.braking * elapsed) / 2);
        x.p = start.x + travel * cos;
        y.p = start.y + travel * sin;
        v = Math.max(0, ego.speed - limits.braking * t);
      } else if (v > 1e-6) {
        const longitudinal = (x.v * x.a + y.v * y.a) / v;
        const lateral = (x.v * y.a - y.v * x.a) / v;
        if (
          longitudinal < -limits.braking - 1e-8 ||
          longitudinal > limits.acceleration + 1e-8 ||
          Math.abs(lateral) > Math.min(limits.lateral, limits.curvature * v * v) + 1e-8
        )
          return;
        const next = Math.atan2(y.v, x.v);
        // At rest the velocity vector has no direction. Bound the first
        // heading change by the distance travelled to prevent a pivot in place.
        if (
          i &&
          Math.abs(angle(next - heading)) >
            (limits.curvature * Math.max(v, speeds[i - 1])) / hz + 1e-6
        )
          return;
        heading = next;
      } else if (Math.hypot(x.a, y.a) > (i === 0 ? limits.acceleration : limits.braking) + 1e-8)
        return;
      const [px, py] = mapped
        ? i
          ? projectRoute(road, x.p, y.p, station)
          : [ego.station, ego.lateral]
        : [x.p, y.p];
      const reference = mapped ? routePose(road, px).heading : geometry.roadHeading(px, road);
      if (!emergency && (px < station - 1e-6 || Math.cos(heading - reference) < 0)) return;
      station = px;
      points.push([px, py]);
      worldPoints.push([x.p, y.p]);
      headings.push(angle(heading - start.heading));
      speeds.push(v);
    }
    paths.push({ points, worldPoints, lane, rollout: { headings, speeds }, emergency });
  }

  for (const lane of lanes) {
    const center = (lane * geometry.laneWidth) / 2;
    for (const v of speeds) {
      for (const residual of [-6, -3, 0, 3, 6]) {
        const ds = (T * (ego.speed + v)) / 2 + residual;
        if (ds < 0) continue;
        for (const offset of [-0.35, 0, 0.35]) connect(target(ds, center + offset), v, lane);
        if (mapped && residual === 0 && Math.abs(center - ego.lateral) > 0.5)
          connect(target(ds, (ego.lateral + center) / 2), v, lane);
      }
    }
    if (!speeds.includes(ego.speed)) connect(target(T * ego.speed, center), ego.speed, lane);
    if (low === 0 && !speeds.includes(0)) connect(target((T * ego.speed) / 2, center), 0, lane);
  }
  // From rest the initial acceleration must align with the wheels. A nearby
  // lane target can require an impossible pivot, even on a straight road.
  if (mapped && ego.speed < 1) {
    const speed = 1.5;
    const distance = (T * (ego.speed + speed)) / 2;
    connect(
      {
        x: start.x + distance * Math.cos(start.heading),
        y: start.y + distance * Math.sin(start.heading),
        heading: start.heading,
      },
      speed,
      null,
    );
  }
  // A five-second cubic can miss a short stop. Keep immediate braking available.
  if (mapped || !paths.length) connect(start, 0, null, true);
  return { paths, baselines: [] };
}
