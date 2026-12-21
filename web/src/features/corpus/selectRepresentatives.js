function segmentDistanceSquared(x, y, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
}

// Work in the same integer coordinates as the recorded windows. A hull vertex
// can occur midway through a drive, so look up every sample, not just endpoints.
export function selectRepresentatives(paths, { hull, positionScale }, limit = 32) {
  const key = (x, y) => (x << 16) | (y & 0xffff);
  const border = new Map();
  for (const [u, v] of hull) {
    const x = Math.round(u / positionScale);
    const y = Math.round(v / positionScale);
    border.set(key(x, y), { x, y, gap: x * x + y * y });
  }
  const endpoints = new Map();
  for (const path of paths) {
    let touchesBorder = false;
    let lateral = 0;
    for (let i = 0; i < path.length; i += 2) {
      lateral = Math.max(lateral, Math.abs(path[i + 1]));
      const point = border.get(key(path[i], path[i + 1]));
      if (point && point.gap) {
        touchesBorder = true;
        if (!point.path) point.path = path;
      }
    }
    const x = path.at(-2),
      y = path.at(-1);
    const id = key(x, y);
    if (touchesBorder || !id) continue;
    const straight = x * positionScale >= 15 && lateral * positionScale <= 2 && lateral <= x * 0.05;
    // Keep the straighter example when two records finish at the same point.
    if (!endpoints.has(id) || (straight && !endpoints.get(id).straight)) {
      endpoints.set(id, { x, y, path, straight, gap: Infinity });
    }
  }

  const selected = [];
  const edge = [...border.values()];
  const borderCount = Math.floor(limit / 2);
  // Anchor the extremes, including the long, nearly straight edge between
  // the forward tip and the rightmost turn.
  for (const [dx, dy] of [
    [1, 0],
    [1, -2],
    [0, -1],
    [0, 1],
    [-1, 0],
  ]) {
    if (selected.length >= borderCount) break;
    let best;
    for (const point of edge) {
      if (!point.path || !point.gap) continue;
      if (!best || point.x * dx + point.y * dy > best.x * dx + best.y * dy) best = point;
    }
    if (best && !selected.includes(best.path)) selected.push(best.path);
  }
  // Cover remaining boundary gaps using distance to the entire selected curve.
  while (selected.length < borderCount) {
    let best;
    for (const point of edge) {
      if (!point.path || selected.includes(point.path)) continue;
      for (const line of selected) {
        for (let j = 2; j < line.length; j += 2) {
          point.gap = Math.min(
            point.gap,
            segmentDistanceSquared(
              point.x,
              point.y,
              line[j - 2],
              line[j - 1],
              line[j],
              line[j + 1],
            ),
          );
        }
      }
      if (!best || point.gap > best.gap) best = point;
    }
    if (!best) break;
    selected.push(best.path);
  }

  // Spread final car positions, even when their routes overlap. Keep the
  // endpoints a little way inside the hull, away from its long straight edges.
  const interior = [...endpoints.values()].filter(({ x, y }) => {
    for (let i = 0; i < edge.length; i++) {
      const a = edge[i],
        b = edge[(i + 1) % edge.length];
      if (segmentDistanceSquared(x, y, a.x, a.y, b.x, b.y) < (0.5 / positionScale) ** 2)
        return false;
    }
    return true;
  });
  function fill(candidates, count) {
    let covered = 0;
    const target = Math.min(limit, selected.length + count);
    while (selected.length < target) {
      let best;
      for (const point of candidates) {
        for (let i = covered; i < selected.length; i++) {
          const line = selected[i];
          point.gap = Math.min(
            point.gap,
            (point.x - line.at(-2)) ** 2 + (point.y - line.at(-1)) ** 2,
          );
        }
        if (point.gap > (best?.gap ?? 0)) best = point;
      }
      if (!best) break;
      covered = selected.length;
      selected.push(best.path);
      best.gap = 0;
    }
  }
  const near = interior.filter(({ x, y }) => Math.hypot(x, y) * positionScale <= 12);
  const farther = interior.filter(({ x, y }) => Math.hypot(x, y) * positionScale > 12);
  fill(near, 2);
  fill(
    farther.filter((p) => p.straight),
    4,
  );
  fill(farther, limit);
  if (selected.length < limit) fill(near, limit);
  // Degenerate hulls may have no interior at all.
  if (selected.length < limit) {
    const seen = new Set(selected);
    for (const path of paths) {
      if (!seen.has(path)) selected.push(path);
      if (selected.length === limit) break;
    }
  }
  return selected;
}
