import { readFileSync, writeFileSync } from "node:fs";
import {
  planHighway,
  stepHighway,
  laneWidth,
} from "../web/src/features/planner/roadPlanner.js";
import dict from "../web/src/features/planner/terminalStates.json" with { type: "json" };
const dir = ".tools/station-study/";
const banks = JSON.parse(readFileSync(dir + "banks.json"));
const road = { straight: true };
const car = (x, lane, speed) => ({ x, lane, speed, targetSpeed: speed });
const cases = [];
for (const speed of [6, 10, 14, 18, 20]) {
  const ego = { x: 0, y: laneWidth / 2, speed, heading: 0 };
  cases.push({ ego, road, traffic: [] });
  for (const gap of [14, 25, 42])
    for (const dv of [-3, -7])
      for (const block of [false, true]) {
        const traffic = [car(gap, 1, Math.max(1, speed + dv))];
        if (block) traffic.push(car(0, -1, speed));
        cases.push({ ego, road, traffic });
      }
}
function inspect({ ego, traffic }) {
  const { paths, best } = planHighway(ego, traffic, road);
  const safe = paths.filter((p) => p.safetyFeasible);
  const centered = safe.filter(
    (p) => Math.abs(p.points.at(-1)[1] - ego.y) < 1e-5,
  );
  return {
    score: best.safetyFeasible ? best.score : null,
    centered,
    safe: safe.length,
  };
}
function pack(paths) {
  const kept = [];
  for (const p of paths) {
    if (
      kept.every(
        (q) =>
          Math.abs(p.rollout.speeds.at(-1) - q.rollout.speeds.at(-1)) >= 1 ||
          p.points.some(([x], i) => Math.abs(x - q.points[i][0]) >= 2),
      )
    )
      kept.push(p);
  }
  return kept;
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
dict.longitudinal = [];
const base = cases.map(inspect);
const results = [];
for (const size of [12, 24, 48])
  for (const [name, bank] of Object.entries(banks[size])) {
    if (name === "position") continue;
    dict.longitudinal = bank;
    const rows = cases.map((scene, i) => {
      const b = base[i],
        p = inspect(scene);
      const fixed = pack(b.centered);
      const extra =
        pack([
          ...fixed,
          ...p.centered
            .slice()
            .sort((x, y) => x.points.at(-1)[0] - y.points.at(-1)[0]),
        ]).length - fixed.length;
      return {
        extra,
        safe: p.safe - b.safe,
        win: p.score !== null && (b.score === null || p.score > b.score + 1e-6),
        any: p.score !== null,
      };
    });
    const result = {
      size,
      name,
      extra: mean(rows.map((r) => r.extra)),
      safe: mean(rows.map((r) => r.safe)),
      wins: rows.filter((r) => r.win).length,
      any: rows.filter((r) => r.any).length,
    };
    console.log(
      size,
      name,
      result.extra.toFixed(2),
      result.safe.toFixed(1),
      result.wins,
      result.any,
    );
    results.push(result);
  }
writeFileSync(dir + "planner.json", JSON.stringify(results, null, 2));
