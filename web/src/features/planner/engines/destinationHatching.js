import { CanvasSource, FillPattern, Graphics, Matrix, Sprite, Texture } from 'pixi.js';
import { disallowedStretches } from '../city.js';
import { cityBounds } from '../cityMap.js';

const fill = '#b3b3b3';

function hatchPattern() {
  const canvas = document.createElement('canvas');
  const size = 128;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#454442';
  ctx.lineWidth = 8;
  for (const offset of [-size, 0, size]) {
    ctx.moveTo(0, offset);
    ctx.lineTo(size, offset + size);
    ctx.moveTo(0, offset + size);
    ctx.lineTo(size, offset);
  }
  ctx.stroke();
  const source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true });
  const pattern = new FillPattern(new Texture({ source }), 'repeat');
  // Keep the pattern aligned across streets and tiles, even as the map rotates.
  pattern.setTransform(new Matrix().scale(3 / size, 3 / size));
  return pattern;
}

// At overview scales the hatch lines are subpixel. Cache the same strokes
// in one transparent texture so a pan never submits thousands of paths.
function overview(stretches) {
  const { x, y, radius } = cityBounds;
  const scale = 0.25;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = radius * 2 * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.translate(radius - x, radius - y);
  ctx.strokeStyle = fill;
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const { points, width } of stretches) {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
    ctx.lineWidth = width;
    ctx.stroke();
  }
  const sprite = new Sprite(Texture.from(canvas, true));
  sprite.position.set(x - radius, y - radius);
  sprite.scale.set(1 / scale);
  return sprite;
}

function buildRegions(stretches, pattern, layer) {
  const tiles = new Map();
  for (const { points, width } of stretches) {
    const [x, y] = points[0];
    const key = Math.floor(x / 1024) + ',' + Math.floor(y / 1024);
    if (!tiles.has(key)) tiles.set(key, layer.addChild(new Graphics()));
    tiles.get(key).poly(points.flat(), false).stroke({
      fill: pattern,
      width,
      cap: 'round',
      join: 'round',
    });
  }
  return Array.from(tiles.values(), (graphic) => ({
    graphic,
    bounds: graphic.getLocalBounds(),
  }));
}

export function createDestinationHatching(layer) {
  const stretches = [...disallowedStretches()];
  let pattern, regions, wide;
  return {
    draw({ center: [x, y], radius, scale }) {
      if (scale < 0.4) {
        wide ??= layer.addChild(overview(stretches));
        wide.visible = true;
        if (regions) for (const { graphic } of regions) graphic.visible = false;
        return;
      }
      if (wide) wide.visible = false;
      pattern ??= hatchPattern();
      regions ??= buildRegions(stretches, pattern, layer);
      for (const { graphic, bounds } of regions) {
        graphic.visible =
          bounds.minX <= x + radius &&
          bounds.maxX >= x - radius &&
          bounds.minY <= y + radius &&
          bounds.maxY >= y - radius;
      }
    },
    dispose() {
      pattern?.destroy();
      wide?.texture.destroy(true);
    },
  };
}
