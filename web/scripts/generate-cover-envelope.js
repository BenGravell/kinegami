import { readFile, writeFile } from 'node:fs/promises';
import { concaveHull, HULL_RADIUS_METRES } from '../src/math/concaveHull.js';
import { continuousSpeedCoefficients } from '../src/model/continuousSpeed.js';
import { rolloutCoefficients } from '../src/model/rollout.js';

// Regenerate when the continuous-speed bank changes.
const bank = JSON.parse(
  await readFile(new URL('../../data/models/continuous-speed-bank.json', import.meta.url), 'utf8'),
);
const points = [];
for (let speed = 0; speed <= 20; speed++) {
  for (const coefficients of continuousSpeedCoefficients(bank, speed, 1024)) {
    points.push(...rolloutCoefficients(bank, coefficients, speed).points);
  }
}
const hull = concaveHull(points, HULL_RADIUS_METRES);
await writeFile(
  new URL('../src/features/story/cover-speed-envelope.json', import.meta.url),
  `[\n${hull.map((point) => `  [${point.join(', ')}]`).join(',\n')}\n]\n`,
);
console.log(`Wrote ${hull.length} hull points from ${points.length} sampled positions.`);
