import { vehicleCurvatureLimit } from './roadGeometry.js';
import { worldPose } from './worldPose.js';

const angle = (x) => Math.atan2(Math.sin(x), Math.cos(x));

const limits = { braking: 6, acceleration: 3, lateral: 4, curvature: vehicleCurvatureLimit };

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

// Extend the final tangent for planning only. Playback stops at the finish.
function routePose(road, s, d = 0, yaw = 0) {
  const pose = worldPose(road, s, d, yaw);
  const extra = Math.max(0, s - road.samples.length + 1);
  pose.x += extra * Math.cos(pose.heading - yaw);
  pose.y += extra * Math.sin(pose.heading - yaw);
  return pose;
}

// Follow the local branch through intersections, starting from the previous station.
function project(road, x, y, s) {
  for (let i = 0; i < 8; i++) {
    const base = routePose(road, s);
    const normal = worldPose(road, s, 0, 0, true).heading;
    const dx = x - base.x,
      dy = y - base.y;
    const along = dx * Math.cos(normal) + dy * Math.sin(normal);
    if (Math.abs(along) < 1e-5)
      return { x: s, y: dy * Math.cos(normal) - dx * Math.sin(normal), heading: base.heading };
    // A metre of station can cover much less than a metre on an inside bend.
    const ahead = routePose(road, s + 0.01);
    const nextNormal = worldPose(road, s + 0.01, 0, 0, true).heading;
    const nextAlong = (x - ahead.x) * Math.cos(nextNormal) + (y - ahead.y) * Math.sin(nextNormal);
    s += along / Math.max(0.25, (along - nextAlong) / 0.01);
  }
  return null;
}

// Synthetic highway stations are Cartesian x. Tabulate arc length once per tick.
function highwayTargets(ego, road, { roadCenter, roadHeading }) {
  let start = ego.x;
  for (let i = 0; i < 4; i++) {
    const h = roadHeading(start, road);
    start +=
      ((ego.x - start) * Math.cos(h) + (ego.y - roadCenter(start, road)) * Math.sin(h)) *
      Math.cos(h);
  }
  const xs = [start];
  return (distance, d) => {
    while (xs.length <= Math.ceil(distance)) {
      const x = xs.at(-1);
      xs.push(x + Math.cos(roadHeading(x + 0.5, road)));
    }
    const i = Math.floor(distance);
    const x = xs[i] + (distance - i) * ((xs[i + 1] ?? xs[i]) - xs[i]);
    const heading = roadHeading(x, road);
    return {
      x: x - d * Math.sin(heading),
      y: roadCenter(x, road) + d * Math.cos(heading),
      heading,
    };
  };
}

export function cubicCandidates(bank, ego, road, lanes, geometry) {
  const { frames, sample_rate_hz: hz } = bank;
  const T = (frames - 1) / hz;
  const mapped = !!road?.samples;
  const start = mapped ? routePose(road, ego.x, ego.y, ego.heading) : ego;
  const target = mapped
    ? (ds, d) => routePose(road, ego.x + ds, d)
    : highwayTargets(ego, road, geometry);
  const paths = [];
  const low = Math.max(0, ego.speed - limits.braking * T),
    high = ego.speed + limits.acceleration * T;
  const speeds = Array.from({ length: 9 }, (_, i) => low + ((high - low) * i) / 8);
  const limit = Math.min(high, Math.max(low, road?.limitAt?.(ego.x) ?? geometry.speedLimit));
  speeds[Math.round((8 * (limit - low)) / (high - low))] = limit;

  function connect(end, speed, lane, emergency = false) {
    const cos = Math.cos(start.heading),
      sin = Math.sin(start.heading);
    const X = cubicAxis(start.x, ego.speed * cos, end.x, speed * Math.cos(end.heading), T);
    const Y = cubicAxis(start.y, ego.speed * sin, end.y, speed * Math.sin(end.heading), T);
    const points = [],
      headings = [],
      speeds = [];
    let station = ego.x,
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
      const pose = mapped && i ? project(road, x.p, y.p, station) : null;
      if (mapped && i && !pose && !emergency) return;
      const px = mapped ? (pose?.x ?? station) : x.p;
      const py = mapped ? (pose?.y ?? points.at(-1)?.[1] ?? ego.y) : y.p;
      const yaw = angle(heading - (pose?.heading ?? (mapped ? start.heading - ego.heading : 0)));
      if (
        !emergency &&
        (px < station - 1e-6 ||
          Math.cos(mapped ? yaw : heading - geometry.roadHeading(px, road)) < 0)
      )
        return;
      station = px;
      points.push([px, py]);
      headings.push(angle(yaw - ego.heading));
      speeds.push(v);
    }
    paths.push({ points, lane, rollout: { headings, speeds }, emergency });
  }

  for (const lane of lanes) {
    const center = (lane * geometry.laneWidth) / 2;
    for (const v of speeds) {
      for (const residual of [-6, -3, 0, 3, 6]) {
        const ds = (T * (ego.speed + v)) / 2 + residual;
        if (ds < 0) continue;
        for (const offset of [-0.35, 0, 0.35]) connect(target(ds, center + offset), v, lane);
        if (mapped && residual === 0 && Math.abs(center - ego.y) > 0.5)
          connect(target(ds, (ego.y + center) / 2), v, lane);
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
