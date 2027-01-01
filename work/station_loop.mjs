import { readFileSync, writeFileSync } from "node:fs";
import {
  stepHighway,
  laneWidth,
} from "../web/src/features/planner/roadPlanner.js";
import dict from "../web/src/features/planner/terminalStates.json" with { type: "json" };
const dir = ".tools/station-study/";
const banks = JSON.parse(readFileSync(dir + "banks.json"));
const car = (x, lane, speed) => ({ x, lane, speed, targetSpeed: speed });
const results = [];
for (const [size, name] of [
  [12, "published"],
  [12, "pv4"],
  [12, "blend"],
  [24, "pv2"],
  [24, "published"],
  [24, "blend"],
  [12, "standard"],
  [12, "cover"],
  [12, "joint"],
]) {
  dict.longitudinal = banks[size][name];
  let collisions = 0,
    rejected = 0,
    dist = 0,
    jerk = 0,
    brake = 0,
    passes = 0;
  for (const speed of [10, 14, 18])
    for (const gap of [16, 32])
      for (const block of [false, true]) {
        let state = {
          ego: { x: 0, y: laneWidth / 2, speed, heading: 0 },
          road: { straight: true },
          traffic: [car(gap, 1, speed - 6)],
        };
        if (block) state.traffic.push(car(0, -1, speed));
        let hit = false;
        for (let i = 0; i < 50; i++) {
          const a = state.ego.longitudinalAcceleration ?? 0;
          state = stepHighway(state);
          hit ||= state.collision;
          rejected += Number(!state.plan.best.safetyFeasible);
          jerk += ((state.ego.longitudinalAcceleration - a) * 10) ** 2;
          brake = Math.max(brake, -state.ego.longitudinalAcceleration);
        }
        collisions += Number(hit);
        dist += state.ego.x;
        passes += Number(state.ego.x > state.traffic[0].x);
      }
  const row = {
    size,
    name,
    collisions,
    rejected,
    meters: dist / 12,
    jerk: Math.sqrt(jerk / 600),
    brake,
    passes,
  };
  results.push(row);
  console.log(JSON.stringify(row));
  writeFileSync(dir + "loop.json", JSON.stringify(results, null, 2));
}
