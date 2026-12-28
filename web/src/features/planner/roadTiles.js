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

export function drawRoadTiles(ctx, camera, get) {
  const { x, y, scale, radius } = camera;
  // Choose the closest resolution on a logarithmic scale. A finer level
  // would also make the minimum-width streets too faint when scaled down.
  const level = Math.min(
    roadLevels.length - 1,
    Math.max(0, Math.round(Math.log2(scale / roadLevels[0].scale))),
  );
  const { count } = roadLevels[level];
  const size = roadSize / count;
  const tiles = [];
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < count; j++) {
      const tile = roadTile(level, i, j);
      if (
        tile.x > x + radius ||
        tile.y > y + radius ||
        tile.x + size < x - radius ||
        tile.y + size < y - radius
      )
        continue;
      tiles.push({ ...tile, image: get(tile.name) });
    }
  }
  // Keep the entire network visible while the next resolution loads.
  if (level && tiles.some((tile) => !tile.image)) {
    const tile = roadTile(0, 0, 0);
    tiles.length = 0;
    tiles.push({ ...tile, image: get(tile.name) });
  }
  for (const tile of tiles) {
    if (!tile.image) continue;
    // Sample the gutters for filtering, with only a half-pixel overlap
    // to avoid bright seams where translucent road edges meet.
    const bleed = 0.5 / tile.scale;
    const inset = roadGutter - 0.5;
    const pixels = tile.image.width - 2 * inset;
    const size = tile.size + 2 * bleed;
    ctx.drawImage(
      tile.image,
      inset,
      inset,
      pixels,
      pixels,
      tile.x - bleed,
      tile.y - bleed,
      size,
      size,
    );
  }
}
