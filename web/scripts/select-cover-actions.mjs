// Generate the cover's spatially distributed sample at its illustrated speed.
// Run: node web/scripts/select-cover-actions.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { format } from 'prettier';
import { continuousSpeedCoefficients } from '../src/model/continuousSpeed.js';

const bank = JSON.parse(
  await readFile(new URL('../../data/models/continuous-speed-bank.json', import.meta.url)),
);
const speed = 12;
const cellSize = 5;
const count = 32;
const rows = continuousSpeedCoefficients(bank, speed, 1024);
const cells = new Map();
for (const [index, row] of rows.entries()) {
  let x = 0,
    y = 0,
    yaw = 0,
    velocity = speed;
  for (let t = 0; t < bank.frames - 1; t++) {
    let [accel, curvature] = bank.decoder.offset[t];
    for (let i = 0; i < row.length; i++) {
      accel += row[i] * bank.decoder.modes[i][2 * t];
      curvature += row[i] * bank.decoder.modes[i][2 * t + 1];
    }
    const next = Math.max(0, velocity + accel / bank.sample_rate_hz);
    const distance = (velocity + next) / (2 * bank.sample_rate_hz);
    const turn = distance * curvature;
    x += distance * Math.cos(yaw + turn / 2);
    y += distance * Math.sin(yaw + turn / 2);
    yaw += turn;
    velocity = next;
  }
  const gx = Math.floor(x / cellSize),
    gy = Math.floor(y / cellSize);
  const key = `${gx},${gy}`;
  const centerDistance = (x / cellSize - gx - 0.5) ** 2 + (y / cellSize - gy - 0.5) ** 2;
  if (!cells.has(key) || centerDistance < cells.get(key).centerDistance)
    cells.set(key, { index, x, y, centerDistance });
}
// Greedily spread representatives across occupied cells, starting furthest from the origin.
const candidates = [...cells.values()];
const selected = [];
while (candidates.length && selected.length < count) {
  let best = 0,
    bestDistance = -1;
  for (let i = 0; i < candidates.length; i++) {
    const point = candidates[i];
    const distance = selected.length
      ? Math.min(...selected.map((other) => (point.x - other.x) ** 2 + (point.y - other.y) ** 2))
      : point.x ** 2 + point.y ** 2;
    if (distance > bestDistance) {
      best = i;
      bestDistance = distance;
    }
  }
  selected.push(candidates.splice(best, 1)[0]);
}
await writeFile(
  new URL('../src/features/story/cover-action-indices.json', import.meta.url),
  await format(JSON.stringify(selected.map(({ index }) => index)), {
    parser: 'json',
    printWidth: 100,
  }),
);
console.log(`Selected ${selected.length} actions from ${cells.size} occupied cells.`);
