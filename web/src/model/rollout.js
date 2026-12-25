// Midpoint integration of the rear axle in the initial ego frame. The final action has no interval.
export function rollout(
  frames,
  actionAt,
  initialSpeed,
  rate,
  maxSpeed = Infinity,
  minSpeed = 0,
  output,
) {
  let speed = initialSpeed;
  let heading = 0;
  let x = 0;
  let y = 0;
  let totalDistance = 0;
  // A planner can reuse the previous rollout once its render snapshot is copied.
  const { points, headings, distances, speeds } =
    output?.points.length === frames
      ? output
      : {
          points: [[0, 0]],
          headings: [0],
          distances: [0],
          speeds: [],
        };
  speeds[0] = initialSpeed;
  for (let t = 0; t < frames - 1; t++) {
    const [acceleration, curvature] = actionAt(t);
    const nextSpeed = Math.min(maxSpeed, Math.max(minSpeed, speed + acceleration / rate));
    const distance = (speed + nextSpeed) / (2 * rate);
    const turn = distance * curvature;
    x += distance * Math.cos(heading + turn / 2);
    y += distance * Math.sin(heading + turn / 2);
    heading += turn;
    speed = nextSpeed;
    totalDistance += distance;
    const point = (points[t + 1] ??= [0, 0]);
    point[0] = x;
    point[1] = y;
    headings[t + 1] = heading;
    distances[t + 1] = totalDistance;
    speeds[t + 1] = speed;
  }
  return { points, headings, distances, speeds, totalDistance, heading };
}

export function rolloutActions(actions, initialSpeed, rate) {
  return rollout(actions.length, (t) => actions[t], initialSpeed, rate).points;
}

export function rolloutCoefficients(bank, coefficients, initialSpeed, maxSpeed = Infinity, output) {
  const { offset, modes } = bank.decoder;
  const action = [0, 0];
  return rollout(
    bank.frames,
    (t) => {
      let [acceleration, curvature] = offset[t];
      for (let i = 0; i < coefficients.length; i++) {
        acceleration += coefficients[i] * modes[i][2 * t];
        curvature += coefficients[i] * modes[i][2 * t + 1];
      }
      action[0] = acceleration;
      action[1] = curvature;
      return action;
    },
    initialSpeed,
    bank.sample_rate_hz,
    maxSpeed,
    0,
    output,
  );
}
