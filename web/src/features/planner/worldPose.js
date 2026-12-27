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
