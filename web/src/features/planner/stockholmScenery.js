import cityGround from './atlas/detail/ground.webp';
import localGround from './atlas/detail/local.webp';
import { Container, Sprite, Texture } from 'pixi.js';
import roofs from './atlas/roofs.json' with { type: 'json' };

const urls = import.meta.glob('./atlas/detail/**/*.vec', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
});

function paintRow(ctx, row) {
  const [a, b, c, d, fill, stroke, width, path] = row;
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
}

// The atlas builders record drawing commands in pixels at three pixels per metre.
// City commands use tile coordinates (including a six-pixel gutter), while
// the detailed southern sheet shares one origin across its 36 tiles.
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
// The ground and the drawing commands have different origins on the two sheets.
function bake({ tile, x, y, span, density, rows, ground }) {
  const city = tile.name.startsWith('city/');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = span * density;
  const ctx = canvas.getContext('2d');
  ctx.scale(density, density);
  ctx.translate(-x, -y);
  if (city) ctx.drawImage(ground, -3840, -8960, 13056, 13056);
  else ctx.drawImage(ground, 1536, -640, 2304, 2304);
  const bounds = { left: x, top: y, right: x + span, bottom: y + span };
  paint(ctx, rows, bounds, city ? tile.x - 2 : 1536, city ? tile.y - 2 : -640);
  if (!city) {
    ctx.lineJoin = 'round';
    for (const [a, b, c, d, angle, path] of roofs) {
      if (a > bounds.right || b > bounds.bottom || c < x || d < y) continue;
      const outline = new Path2D(path);
      ctx.strokeStyle = '#929292';
      ctx.lineWidth = 0.25;
      ctx.stroke(outline);
      ctx.save();
      ctx.clip(outline);
      ctx.translate((a + c) / 2, (b + d) / 2);
      ctx.rotate(angle);
      const r = Math.hypot(c - a, d - b) / 2 + 1;
      ctx.beginPath();
      for (let offset = -Math.floor(r / 2.4) * 2.4; offset <= r; offset += 2.4) {
        ctx.moveTo(-r, offset);
        ctx.lineTo(r, offset);
      }
      ctx.strokeStyle = 'rgba(101,101,101,.2)';
      ctx.lineWidth = 0.11;
      ctx.stroke();
      ctx.restore();
    }
  }
  const sprite = new Sprite(Texture.from(canvas, true));
  sprite.position.set(x, y);
  sprite.width = sprite.height = span;
  return sprite;
}

async function load(url, ground, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error(response.statusText);
  const image = new Image();
  image.src = ground;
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

  function next() {
    frame = null;
    const job = pending.values().next().value;
    if (!job) return;
    pending.delete(job.key);
    const sprite = bake(job);
    sprites.set(job.key, sprite);
    layer.addChild(sprite);
    render();
    if (pending.size) frame = requestAnimationFrame(next);
  }

  function update() {
    pending.clear();
    const {
      center: [cx, cy],
      scale,
      width,
      height,
      angle,
      radius,
    } = view;
    layer.visible = view.city;
    if (!view.city) return;
    const density = scale * devicePixelRatio > 16 ? 32 : scale * devicePixelRatio > 8 ? 16 : 8;
    const span = 768 / density;
    const c = Math.abs(Math.cos(angle));
    const s = Math.abs(Math.sin(angle));
    const halfWidth = (width * c + height * s) / (2 * scale);
    const halfHeight = (height * c + width * s) / (2 * scale);
    const active = new Set();
    if (scale > 3 && radius <= 300 && typeof DecompressionStream !== 'undefined') {
      for (const tile of visible) {
        const url = urls['./atlas/detail/' + tile.name + '.vec'];
        if (!url || tile.pixels / tile.size !== 3) continue;
        if (!sources.has(url)) {
          const controller = new AbortController();
          const source = { controller };
          sources.set(url, source);
          const ground = tile.name.startsWith('city/') ? cityGround : localGround;
          load(url, ground, controller.signal)
            .then((data) => {
              if (controller.signal.aborted) return;
              Object.assign(source, data);
              update();
            })
            .catch(() => {
              // The underlying WebP remains available during offline visits.
            });
        }
        const source = sources.get(url);
        sources.delete(url);
        sources.set(url, source);
        if (!source.rows) continue;
        for (let x = tile.x; x < tile.x + tile.size; x += span) {
          if (x + span < cx - halfWidth || x > cx + halfWidth) continue;
          for (let y = tile.y; y < tile.y + tile.size; y += span) {
            if (y + span < cy - halfHeight || y > cy + halfHeight) continue;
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
    for (const [key, sprite] of sprites) {
      if (!active.has(key)) {
        sprite.destroy({ texture: true, textureSource: true });
        sprites.delete(key);
      }
    }
    if (pending.size && !frame) frame = requestAnimationFrame(next);
  }

  let view, visible;
  return {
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
