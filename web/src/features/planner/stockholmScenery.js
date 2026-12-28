import cityGround from './atlas/detail/ground.webp';
import localGround from './atlas/detail/local.webp';

const urls = import.meta.glob('./atlas/detail/**/*.vec', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
});

// The atlas builders record drawing commands in pixels at three pixels per metre.
// City commands use tile coordinates (including a six-pixel gutter), while
// the detailed southern sheet shares one origin across its 36 tiles.
function paint(ctx, rows, { x, y, radius }, ox, oy) {
  const u = (x - ox) * 3;
  const v = (y - oy) * 3;
  const r = radius * 3 + 10;
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(1 / 3, 1 / 3);
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const row of rows) {
    const [a, b, c, d] = row;
    if (a > u + r || b > v + r || c < u - r || d < v - r) continue;
    const [, , , , fill, stroke, width, path] = row;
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
  ctx.restore();
}

// Each city tree ends the tile's drawing list with a shadow, crown and highlight.
// Only the tile containing its centre owns it. Draw all three together after
// the clipped geometry so a neighbouring tile cannot crop the crown.
function separateTrees(rows) {
  const first = rows.findIndex((row) => row.length === 7);
  if (first < 0) return [];
  const trees = [];
  for (let i = first; i < rows.length; i += 3) {
    const [a, b, c, d] = rows[i + 1];
    const x = (a + c) / 2,
      y = (b + d) / 2;
    if (x >= 6 && y >= 6 && x < 2310 && y < 2310) trees.push(rows[i], rows[i + 1], rows[i + 2]);
  }
  rows.length = first;
  return trees;
}

export function createScenery(repaint) {
  let buffer;
  const cache = new Map();
  const backgrounds = new Map();

  function load(name, url) {
    const controller = new AbortController();
    const tile = { controller };
    fetch(url, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(response.statusText);
        return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
      })
      .then((rows) => {
        if (controller.signal.aborted) return;
        if (name.startsWith('city/')) tile.trees = separateTrees(rows);
        tile.rows = rows;
        repaint();
      })
      .catch(() => {
        // Keep the raster fallback on failed requests or unsupported browsers.
      });
    if (cache.size >= 12) {
      const oldest = cache.keys().next().value;
      cache.get(oldest).controller.abort();
      cache.delete(oldest);
    }
    cache.set(name, tile);
    return tile;
  }

  return {
    draw(ctx, camera, visible, size) {
      if (
        !visible.length ||
        camera.scale < 2 ||
        camera.radius > 300 ||
        typeof DecompressionStream === 'undefined'
      )
        return;
      const city = visible[0][0].startsWith('city/');
      const src = city ? cityGround : localGround;
      if (!backgrounds.has(src)) {
        const image = new Image();
        image.onload = repaint;
        image.src = src;
        backgrounds.set(src, image);
      }
      const ground = backgrounds.get(src);
      const ready = [];
      for (const [name, x, y] of visible) {
        const url = urls['./atlas/detail/' + name + '.vec'];
        if (!url) continue;
        const tile = cache.get(name) ?? load(name, url);
        cache.delete(name);
        cache.set(name, tile);
        if (tile.rows) ready.push({ tile, x, y, ox: city ? x - 2 : 1536, oy: city ? y - 2 : -640 });
      }
      if (!ready.length || !ground.complete || !ground.naturalWidth) return;
      ctx.save();
      ctx.beginPath();
      for (const { x, y } of ready) ctx.rect(x, y, size, size);
      ctx.clip();
      const bleed = 1 / camera.scale;
      for (const [index, { tile, x, y, ox, oy }] of ready.entries()) {
        // Composite overlapping tiles as complete images. Clipping every stroke
        // separately leaves hairlines where a rotated clip crosses layered fills.
        let target = ctx;
        if (index) {
          buffer ??= document.createElement('canvas').getContext('2d');
          const { width, height } = ctx.canvas;
          if (buffer.canvas.width !== width) buffer.canvas.width = width;
          if (buffer.canvas.height !== height) buffer.canvas.height = height;
          buffer.setTransform(ctx.getTransform());
          target = buffer;
        }
        target.save();
        target.beginPath();
        target.rect(x - 2 * bleed, y - 2 * bleed, size + 4 * bleed, size + 4 * bleed);
        target.clip();
        if (city) target.drawImage(ground, -3840, -8960, 13056, 13056);
        else target.drawImage(ground, 1536, -640, 2304, 2304);
        paint(target, tile.rows, camera, ox, oy);
        target.restore();
        if (index) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(x - bleed, y - bleed, size + 2 * bleed, size + 2 * bleed);
          ctx.clip();
          ctx.resetTransform();
          ctx.drawImage(buffer.canvas, 0, 0);
          ctx.restore();
        }
      }
      if (city) for (const { tile, ox, oy } of ready) paint(ctx, tile.trees, camera, ox, oy);
      ctx.restore();
    },
    dispose() {
      for (const tile of cache.values()) tile.controller.abort();
      for (const image of backgrounds.values()) image.onload = null;
      cache.clear();
      backgrounds.clear();
    },
  };
}
