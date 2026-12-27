export function worldPose(road, s, lateral = 0, yaw = 0, centered = false) {
  const station = Math.max(0, Math.min(s, road.samples.length - 1));
  const i = Math.min(road.samples.length - 2, Math.floor(station));
  const a = road.samples[i],
    b = road.samples[i + 1];
  const t = station - i,
    delta = b.tangent - a.tangent,
    heading = a.tangent + t * Math.atan2(Math.sin(delta), Math.cos(delta));
  const offset = centered ? lateral : lateral + a.offset + (b.offset - a.offset) * t;
  const laneYaw = centered ? 0 : (a.laneYaw ?? 0) * (1 - t) + (b.laneYaw ?? 0) * t;
  return {
    x: a.x + t * (b.x - a.x) - offset * Math.sin(heading),
    y: a.y + t * (b.y - a.y) + offset * Math.cos(heading),
    heading: heading + laneYaw + yaw,
  };
}

// Extend the final tangent for planning only. Playback stops at the finish.
export function routePose(road, s, d = 0) {
  const pose = worldPose(road, s, d);
  const extra = Math.max(0, s - road.samples.length + 1);
  pose.x += extra * Math.cos(pose.heading);
  pose.y += extra * Math.sin(pose.heading);
  return pose;
}

// Convert Frenet terminal states to map positions and tangent directions.
export function terminalTargets(ego, road, { roadCenter, roadHeading }) {
  if (road?.samples) return (distance, d) => routePose(road, ego.station + distance, d);
  // Synthetic highway stations are Cartesian x. Tabulate arc length once per tick.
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

// Keep the projection on the current branch at intersections. The pose is
// already in map metres. Only the road queries need the station and offset.
const tangents = new WeakMap();

export function projectRoute(road, x, y, station, result = [0, 0]) {
  const { samples } = road;
  let directions = tangents.get(samples);
  if (!directions) {
    directions = samples.map(({ tangent }) => [Math.cos(tangent), Math.sin(tangent)]);
    tangents.set(samples, directions);
  }
  for (let iteration = 0; iteration < 6; iteration++) {
    const i = Math.max(0, Math.min(samples.length - 2, Math.floor(station)));
    const a = samples[i],
      b = samples[i + 1];
    const t = station - i;
    const dx = x - a.x - t * (b.x - a.x);
    const dy = y - a.y - t * (b.y - a.y);
    const [ux, uy] = directions[i];
    const du = directions[i + 1][0] - ux;
    const dv = directions[i + 1][1] - uy;
    const cos = ux + t * du;
    const sin = uy + t * dv;
    const along = dx * cos + dy * sin;
    const scale = (b.x - a.x) * cos + (b.y - a.y) * sin - dx * du - dy * dv;
    const step = along / Math.max(0.25, scale);
    if (Math.abs(step) < 1e-6 || iteration === 5) {
      const offset = a.offset + t * (b.offset - a.offset);
      result[0] = station;
      result[1] = (dy * cos - dx * sin) / Math.hypot(cos, sin) - offset;
      return result;
    }
    station += step;
  }
}
