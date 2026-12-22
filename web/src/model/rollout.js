// Midpoint integration of the rear axle in the initial ego frame. The final action has no interval.
export function rollout(frames, actionAt, initialSpeed, rate, maxSpeed = Infinity, minSpeed = 0) {
  let speed = initialSpeed;
  let heading = 0;
  let x = 0;
  let y = 0;
  let totalDistance = 0;
  const points = [[0, 0]];
  const headings = [0];
  const distances = [0];
  const speeds = [initialSpeed];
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
    points.push([x, y]);
    headings.push(heading);
    distances.push(totalDistance);
    speeds.push(speed);
  }
  return { points, headings, distances, speeds, totalDistance, heading };
}

export function rolloutActions(actions, initialSpeed, rate) {
  return rollout(actions.length, (t) => actions[t], initialSpeed, rate).points;
}

export function rolloutCoefficients(bank, coefficients, initialSpeed, maxSpeed = Infinity) {
  const { offset, modes } = bank.decoder;
  return rollout(
    bank.frames,
    (t) => {
      let [acceleration, curvature] = offset[t];
      for (let i = 0; i < coefficients.length; i++) {
        acceleration += coefficients[i] * modes[i][2 * t];
        curvature += coefficients[i] * modes[i][2 * t + 1];
      }
      return [acceleration, curvature];
    },
    initialSpeed,
    bank.sample_rate_hz,
    maxSpeed,
  );
}
