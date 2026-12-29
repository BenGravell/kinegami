import cityGround from './atlas/detail/ground.webp';
import { CanvasSource, Container, Rectangle, Sprite, Texture } from 'pixi.js';

const urls = import.meta.glob('./atlas/detail/city/*.vec', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
});

function paintRow(ctx, row) {
  const [a, b, c, d, fill, stroke, width, path, roofAngle] = row;
  if (typeof path === 'string') row[7] = new Path2D(path);
  else if (!path) {
    row[7] = new Path2D();
    row[7].ellipse((a + c) / 2, (b + d) / 2, (c - a) / 2, (d - b) / 2, 0, 0, Math.PI * 2);
  }
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill(row[7]);
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke(row[7]);
  }
  if (roofAngle !== undefined) {
    ctx.save();
    ctx.clip(row[7]);
    ctx.translate((a + c) / 2, (b + d) / 2);
    ctx.rotate(roofAngle);
    const r = Math.hypot(c - a, d - b) / 2 + 3;
    ctx.beginPath();
    for (let offset = -Math.floor(r / 7.2) * 7.2; offset <= r; offset += 7.2) {
      ctx.moveTo(-r, offset);
      ctx.lineTo(r, offset);
    }
    ctx.strokeStyle = 'rgba(101,101,101,.2)';
    ctx.lineWidth = 0.33;
    ctx.stroke();
    ctx.restore();
  }
}

// The atlas records tile coordinates at three pixels per metre, including a
// six-pixel gutter.
function paint(ctx, rows, bounds, ox, oy) {
  const left = (bounds.left - ox) * 3 - 10;
  const top = (bounds.top - oy) * 3 - 10;
  const right = (bounds.right - ox) * 3 + 10;
  const bottom = (bounds.bottom - oy) * 3 + 10;
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(1 / 3, 1 / 3);
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const row of rows) {
    const [a, b, c, d] = row;
    if (a > right || b > bottom || c < left || d < top) continue;
    paintRow(ctx, row);
  }
  ctx.restore();
}

// Render a small section of the original vector artwork into a reusable texture.
function bake({ tile, x, y, span, density, rows, ground }) {
  const canvas = document.createElement('canvas');
  const pixels = span * density;
  const gutter = 2;
  canvas.width = canvas.height = pixels + 2 * gutter;
  const ctx = canvas.getContext('2d');
  ctx.translate(gutter, gutter);
  ctx.scale(density, density);
  ctx.translate(-x, -y);
  ctx.drawImage(ground, -3840, -8960, 13056, 13056);
  const pad = gutter / density;
  const bounds = { left: x - pad, top: y - pad, right: x + span + pad, bottom: y + span + pad };
  paint(ctx, rows, bounds, tile.x - 2, tile.y - 2);
  const sprite = new Sprite(
    new Texture({
      source: new CanvasSource({ resource: canvas }),
      frame: new Rectangle(gutter, gutter, pixels, pixels),
    }),
  );
  sprite.position.set(x, y);
  sprite.width = sprite.height = span;
  return sprite;
}

async function load(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error(response.statusText);
  const image = new Image();
  image.src = cityGround;
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  const [rows] = await Promise.all([new Response(stream).json(), image.decode()]);
  return { rows, ground: image };
}

export function createScenery(world, render) {
  const layer = world.addChild(new Container());
  const sources = new Map();
  const sprites = new Map();
  const pending = new Map();
  let frame;
  let loading = false;
  let complete = false;

  function next() {
    frame = null;
    const job = pending.values().next().value;
    if (!job) return;
    pending.delete(job.key);
    const sprite = bake(job);
    sprites.set(job.key, sprite);
    layer.addChild(sprite);
    if (pending.size) frame = requestAnimationFrame(next);
    // Reveal the viewport together on a resolution change. During a pan,
    // keep the existing detail visible as new sections arrive.
    if (!loading && !pending.size) layer.visible = true;
    if (layer.visible) render();
  }

  function update() {
    pending.clear();
    complete = false;
    const { bounds, scale, radius } = view;
    if (!view.city) {
      layer.visible = false;
      return;
    }
    const density = scale * devicePixelRatio > 16 ? 32 : scale * devicePixelRatio > 8 ? 16 : 8;
    const span = 768 / density;
    const active = new Set();
    loading = false;
    if (scale > 3 && radius <= 300 && typeof DecompressionStream !== 'undefined') {
      complete = true;
      for (const tile of visible) {
        if (tile.pixels / tile.size !== 3) continue;
        const url = urls['./atlas/detail/' + tile.name + '.vec'];
        if (!url) {
          complete = false;
          continue;
        }
        if (!sources.has(url)) {
          const controller = new AbortController();
          const source = { controller };
          sources.set(url, source);
          load(url, controller.signal)
            .then((data) => {
              if (controller.signal.aborted) return;
              Object.assign(source, data);
              update();
            })
            .catch(() => {
              // The underlying WebP remains available during offline visits.
              if (controller.signal.aborted) return;
              source.failed = true;
              update();
              render();
            });
        }
        const source = sources.get(url);
        sources.delete(url);
        sources.set(url, source);
        if (!source.rows) {
          complete = false;
          if (!source.failed) loading = true;
          continue;
        }
        for (let x = tile.x; x < tile.x + tile.size; x += span) {
          if (x + span < bounds.left || x > bounds.right) continue;
          for (let y = tile.y; y < tile.y + tile.size; y += span) {
            if (y + span < bounds.top || y > bounds.bottom) continue;
            const key = tile.name + ':' + x + ':' + y + ':' + density;
            active.add(key);
            if (!sprites.has(key)) pending.set(key, { key, tile, x, y, span, density, ...source });
          }
        }
      }
    }
    while (sources.size > 12) {
      const oldest = sources.keys().next().value;
      sources.get(oldest).controller.abort();
      sources.delete(oldest);
    }
    let retained = false;
    for (const [key, sprite] of sprites) {
      if (!active.has(key)) {
        sprite.destroy({ texture: true, textureSource: true });
        sprites.delete(key);
      } else retained = true;
    }
    layer.visible = (retained && layer.visible) || (!loading && !pending.size);
    if (pending.size && !frame) frame = requestAnimationFrame(next);
  }

  let view, visible;
  return {
    covered() {
      return complete && !pending.size && sprites.size > 0;
    },
    draw(current, tiles) {
      view = current;
      visible = tiles;
      update();
    },
    dispose() {
      cancelAnimationFrame(frame);
      for (const { controller } of sources.values()) controller.abort();
      for (const sprite of sprites.values()) sprite.destroy({ texture: true, textureSource: true });
    },
  };
}
