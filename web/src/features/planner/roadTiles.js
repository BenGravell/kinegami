import { cityBounds } from './cityMap.js';

// Each level doubles the resolution. The coarsest sheet covers the whole
// city, and the finer levels are split so only visible tiles need decoding.
export const roadLevels = [
  { scale: 1 / 16, count: 1 },
  { scale: 1 / 8, count: 1 },
  { scale: 1 / 4, count: 2 },
  { scale: 1 / 2, count: 4 },
];
const roadSize = 2 * (cityBounds.radius + 10);
const roadLeft = cityBounds.x - roadSize / 2;
const roadTop = cityBounds.y - roadSize / 2;
export const roadGutter = 2;

export function roadTile(level, i, j) {
  const { count, scale } = roadLevels[level];
  const size = roadSize / count;
  return {
    name: `roads/${level}-${i}-${j}`,
    x: roadLeft + i * size,
    y: roadTop + j * size,
    size,
    scale,
  };
}
