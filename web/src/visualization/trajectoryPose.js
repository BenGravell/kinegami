export function mix(from, to, amount) {
  return from + (to - from) * amount;
}

export function ease(start, end, value) {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

export function trajectoryHeadings(path, fallback = 0) {
  let heading;
  const headings = path.map((_, i) => {
    const from = path[Math.max(0, i - 3)];
    const to = path[Math.min(path.length - 1, i + 3)];
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    if (Math.hypot(dx, dy) >= 0.1) {
      const direction = Math.atan2(dy, dx);
      if (heading === undefined) heading = direction;
      const turn = direction - heading;
      heading += Math.atan2(Math.sin(turn), Math.cos(turn));
    }
    return heading;
  });
  const initial = headings.find((angle) => angle !== undefined) ?? fallback;
  return headings.map((angle) => angle ?? initial);
}

export function trajectoryPose(path, headings, frame) {
  const time = Math.max(0, Math.min(frame, path.length - 1));
  const i = Math.floor(time);
  const next = Math.min(i + 1, path.length - 1);
  const t = time - i;
  return [
    mix(path[i][0], path[next][0], t),
    mix(path[i][1], path[next][1], t),
    mix(headings[i], headings[next], t),
  ];
}
