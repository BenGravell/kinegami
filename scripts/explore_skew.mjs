import dictionary from '../web/src/features/planner/terminalStates.json' with { type: 'json' };
import { stepHighway } from '../web/src/features/planner/roadPlanner.js';
import { startMission, stepMission } from '../web/src/features/planner/mission.js';

const model = { frames: 51, sample_rate_hz: 10 };
if (process.argv.includes('--mission')) {
  let state = startMission(),
    emergencyStops = 0,
    collisions = 0,
    steps = 0;
  const start = performance.now();
  while (!state.complete && steps < 9000) {
    state = stepMission(model, state, [], 'quintic');
    if (state.plan.best.emergency) emergencyStops++;
    if (state.collision) collisions++;
    steps++;
  }
  console.log({
    complete: state.complete,
    steps,
    passes: state.passes,
    emergencyStops,
    collisions,
    msPerStep: (performance.now() - start) / steps,
  });
  if (!state.complete || collisions) process.exitCode = 1;
} else {
  const learned = dictionary.skew;
  console.log('skews gap firstSkew cross pass peakLat infeasible emergency collision');
  for (const options of [[0], [-0.5, 0, 0.5], learned]) {
    // Swap only the timing menu in this isolated benchmark process.
    dictionary.skew = options;
    for (const gap of [20, 25, 30, 35, 40, 45]) {
      let state = {
        ego: { x: 0, y: 1.7, speed: 18, heading: 0 },
        road: { straight: true },
        traffic: [{ x: gap, lane: 1, speed: 11, targetSpeed: 11 }],
      };
      if (process.argv.includes('--blocked'))
        state.traffic.push({ x: 0, lane: -1, speed: 18, targetSpeed: 18 });
      let cross,
        pass,
        first,
        peak = 0,
        unsafe = 0,
        emergency = 0;
      for (let i = 1; i <= 80; i++) {
        state = stepHighway(model, state, [], 'quintic');
        const {
          ego,
          plan: { best },
        } = state;
        if (i === 1) first = best.skew;
        if (best.emergency) emergency++;

        if (!best.safetyFeasible) unsafe++;
        if (ego.y < 0) cross ??= i / 10;
        peak = Math.max(peak, Math.abs(ego.lateralAcceleration));
        if (ego.x > state.traffic[0].x + 5 && ego.y < 0) pass ??= i / 10;
        if (state.collision) break;
      }
      console.log(
        options.join(','),
        gap,
        first,
        cross,
        pass,
        peak.toFixed(2),
        unsafe,
        emergency,
        state.collision,
      );
    }
  }

  dictionary.skew = learned;
}
