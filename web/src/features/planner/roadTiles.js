import { cityBounds } from './cityMap.js';
import { blend } from './mapDetail.js';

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

function visibleTiles({ x, y, radius }, level, get) {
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
      tiles.push({ ...tile, ...get(tile.name) });
    }
  }
  return tiles;
}

function paint(ctx, tiles) {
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

export function createRoadTiles(get) {
  let buffer;
  return function drawRoadTiles(ctx, camera) {
    // Interpolate on the logarithmic zoom axis, so each doubling of scale
    // takes the same fraction of a zoom gesture to blend.
    const zoom = Math.max(0, Math.log2(camera.scale / roadLevels[0].scale));
    const level = Math.min(Math.floor(zoom), roadLevels.length - 1);
    const next = level + 1;
    const mix = next < roadLevels.length ? blend(zoom - level, 0.2, 0.8) : 0;
    let low = visibleTiles(camera, level, get);
    let high = mix ? visibleTiles(camera, next, get) : [];
    const opacity = (tiles) => Math.min(1, ...tiles.map((tile) => tile.opacity ?? 0));
    let fine = mix * opacity(high);
    const coarse = opacity(low);
    if (level && coarse < 1) {
      // A direct jump to a new scale can skip the previous resolution.
      const fallback = visibleTiles(camera, 0, get);
      if (opacity(fallback) && !fine) {
        high = low;
        low = fallback;
        fine = coarse;
      } else if (!coarse) {
        low = fallback;
      }
    }
    if (!fine || fine === 1) {
      paint(ctx, fine ? high : low);
      return;
    }
    // Add the weighted masks on a transparent surface. Drawing each mask at
    // half opacity over the map would dim even identical roads at the midpoint.
    buffer ??= document.createElement('canvas').getContext('2d');
    const { width, height } = ctx.canvas;
    if (buffer.canvas.width !== width) buffer.canvas.width = width;
    if (buffer.canvas.height !== height) buffer.canvas.height = height;
    buffer.resetTransform();
    buffer.clearRect(0, 0, width, height);
    buffer.setTransform(ctx.getTransform());
    buffer.globalCompositeOperation = 'source-over';
    buffer.globalAlpha = 1 - fine;
    paint(buffer, low);
    buffer.globalCompositeOperation = 'lighter';
    buffer.globalAlpha = fine;
    paint(buffer, high);
    ctx.save();
    ctx.resetTransform();
    ctx.drawImage(buffer.canvas, 0, 0);
    ctx.restore();
  };
}
