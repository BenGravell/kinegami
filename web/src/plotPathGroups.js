function distanceSquared(path, reference) {
  let distance = 0;
  for (let i = 0; i < path.length; i++) {
    distance += (path[i] - reference[i]) ** 2;
  }
  return distance;
}

export function plotPathGroups(paths, limit) {
  if (!paths.length) return [];

  const center = new Float64Array(paths[0].length);
  for (const path of paths) {
    path.forEach((value, i) => (center[i] += value / paths.length));
  }
  // Start at the edge, then fill the largest gaps in time-aligned path space.
  const nearest = paths.map((path) => distanceSquared(path, center));
  const assignments = new Int32Array(paths.length);
  const groups = [];
  for (let group = 0; group < limit; group++) {
    let farthest = 0;
    for (let i = 1; i < paths.length; i++) {
      if (nearest[i] > nearest[farthest]) farthest = i;
    }
    if (group > 0 && nearest[farthest] === 0) break;
    const representative = paths[farthest];
    groups.push({ representative, members: [] });
    paths.forEach((path, i) => {
      const distance = distanceSquared(path, representative);
      if (group === 0 || distance < nearest[i]) {
        nearest[i] = distance;
        assignments[i] = group;
      }
    });
  }
  paths.forEach((path, i) => groups[assignments[i]].members.push(path));
  return groups;
}
