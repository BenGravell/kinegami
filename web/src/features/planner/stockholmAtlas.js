import { createScenery } from './stockholmScenery.js';
import { createRoadTiles } from './roadTiles.js';
import { blend } from './mapDetail.js';
import roofs from './atlas/roofs.json' with { type: 'json' };
import { cityCrossings as crossings } from './city.js';
import { worldPose } from './mission.js';
import { referenceLine } from './frenetReference.js';
import { vehicleLimits } from './roadGeometry.js';

const assets = import.meta.glob('./atlas/**/*.webp', { eager: true, import: 'default' });
const tileSize = 384;
const sheetSize = 6 * tileSize;
const fadeWidth = 16;
const left = 1536,
  top = -640;
const cityLeft = -3840;
const cityTop = -8960;
const cityTileSize = 768;
const citySize = 17 * cityTileSize;
const middleSize = 2 * cityTileSize;
const maxCityTiles = 12;
const cacheLimit = maxCityTiles + 12;
const sheetEdges = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const districts = [
  [2180, -2770, 'Gamla stan'],
  [2040, -1610, 'Södermalm'],
  [-340, -3610, 'Kungsholmen'],
  [1910, -3900, 'Norrmalm'],
  [3460, -4200, 'Östermalm'],
  [1150, -4890, 'Vasastan'],
  [4970, -2830, 'Djurgården'],
  [4230, -4850, 'Gärdet'],
  [-1810, -1550, 'Essingeöarna'],
  [170, 460, 'Årsta'],
  [3910, -370, 'Hammarby sjöstad'],
  [-1650, -930, 'Liljeholmen'],
  [5550, -650, 'Sickla'],
  [2970, 1030, 'Globen'],
  [3350, -5760, 'Hjorthagen'],
];
const landmarks = [
  [2210, -305, 'Årstaviken'],
  [2810, -395, 'Hammarbyslussen'],
  [2920, 55, 'Johanneshovsbron'],
  [3022, 714, 'Globen'],
  [3095, 981, '3Arena'],
  [2790, 1040, 'Slakthusområdet'],
  [2200, 260, 'Årsta'],
  [3430, 1210, 'Sofielund'],
  [3260, 320, 'Gullmarsplan'],
];

// The outermost detail tiles have two pixels of black padding outside the
// mapped area. Fade only the sheet perimeter, keeping the shared gutters
// between neighboring tiles opaque so rotation cannot open gaps.
function featherEdges(image, size, edges) {
  const canvas = document.createElement('canvas');
  const pixels = image.width;
  canvas.width = canvas.height = pixels;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  const padding = size === tileSize ? 2 : 0;
  const width = (fadeWidth * (pixels - 2 * padding)) / size;
  for (const [dx, dy] of edges) {
    const x = dx < 0 ? pixels - padding : padding;
    const y = dy < 0 ? pixels - padding : padding;
    const mask = ctx.createLinearGradient(x, y, x + dx * width, y + dy * width);
    mask.addColorStop(0, 'transparent');
    mask.addColorStop(1, 'black');
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, pixels, pixels);
  }
  return canvas;
}

// Bound the rotated viewport, including the offset of the car during playback.
// A radius around the car would request many offscreen tiles at medium zoom.
function viewBounds({ x, y, width, height, anchor, scale, angle }) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const offset = (height / 2 - anchor) / scale;
  const cx = x + offset * sin;
  const cy = y + offset * cos;
  const dx = (width * Math.abs(cos) + height * Math.abs(sin)) / (2 * scale);
  const dy = (width * Math.abs(sin) + height * Math.abs(cos)) / (2 * scale);
  return { left: cx - dx, right: cx + dx, top: cy - dy, bottom: cy + dy };
}

function cityTiles(bounds, size) {
  const visible = [];
  const prefix = size === cityTileSize ? 'city/' : 'city/middle/';
  const firstX = Math.floor((bounds.left - cityLeft) / size);
  const firstY = Math.floor((bounds.top - cityTop) / size);
  const lastX = Math.floor((bounds.right - cityLeft) / size);
  const lastY = Math.floor((bounds.bottom - cityTop) / size);
  for (let j = firstY; j <= lastY; j++) {
    for (let i = firstX; i <= lastX; i++) {
      const name = prefix + i + '-' + j;
      if (assets['./atlas/' + name + '.webp']) {
        visible.push([name, cityLeft + i * size, cityTop + j * size]);
      }
    }
  }
  return visible;
}

// Keep a low-resolution sheet behind the visible tiles while they decode.
export function createAtlas(repaint) {
  const scenery = createScenery(repaint);
  const tiles = new Map();
  const feathered = new WeakMap();
  const outlines = new Map();
  let pendingPaint;
  function schedulePaint() {
    if (pendingPaint) return;
    pendingPaint = requestAnimationFrame(() => {
      pendingPaint = null;
      repaint();
    });
  }
  function release(tile) {
    tile.controller?.abort();
    tile.image?.close?.();
    if (tile.image instanceof Image) tile.image.onload = null;
  }
  function load(name, url) {
    const tile = { controller: new AbortController() };
    const { signal } = tile.controller;
    function ready(image) {
      tile.image = image;
      tile.loadedAt = performance.now();
      schedulePaint();
    }
    if (
      typeof createImageBitmap === 'function' &&
      (name.startsWith('roads/') || name.startsWith('city/') || name === 'middle')
    ) {
      // Decode the blob off the main thread and retain the decoded pixels.
      // Creating a bitmap from an Image can force a synchronous decode.
      fetch(url, { signal })
        .then((response) => response.blob())
        .then((blob) => createImageBitmap(blob))
        .then((bitmap) => {
          if (signal.aborted) return bitmap.close();
          ready(bitmap);
        })
        .catch(() => {
          if (!signal.aborted) loadImage();
        });
    } else loadImage();
    function loadImage() {
      const image = new Image();
      image.onload = () => {
        if (signal.aborted) return;
        ready(image);
      };
      image.src = url;
    }
    return tile;
  }
  function get(name, edges) {
    const url = assets['./atlas/' + name + '.webp'];
    if (!url) return null;
    const tile = tiles.get(name) ?? load(name, url);
    tiles.delete(name);
    tiles.set(name, tile);
    if (tiles.size > cacheLimit) {
      const oldest = tiles.keys().next().value;
      release(tiles.get(oldest));
      tiles.delete(oldest);
    }
    const { image } = tile;
    if (!image) return null;
    const opacity = blend(performance.now() - tile.loadedAt, 0, 180);
    if (opacity < 1) schedulePaint();
    if (!edges?.length) return { image, opacity };
    if (!feathered.has(image)) {
      feathered.set(image, featherEdges(image, edges === sheetEdges ? sheetSize : tileSize, edges));
    }
    return { image: feathered.get(image), opacity };
  }
  function drawSheet(ctx, name, fallback, mix, x, y, size, edges) {
    const tile = mix && get(name, edges);
    const opacity = tile ? mix * tile.opacity : 0;
    if (opacity < 1) {
      const base = get(fallback, edges);
      if (base) ctx.drawImage(base.image, x, y, size, size);
    }
    if (opacity) {
      ctx.globalAlpha = opacity;
      ctx.drawImage(tile.image, x, y, size, size);
      ctx.globalAlpha = 1;
    }
  }
  function drawCityTiles(ctx, visible, size, mix) {
    for (const [name, u, v] of visible) {
      const tile = get(name);
      if (!tile) continue;
      ctx.globalAlpha = mix * tile.opacity;
      ctx.drawImage(tile.image, u - 2, v - 2, size + 4, size + 4);
    }
    ctx.globalAlpha = 1;
  }
  function drawCity(ctx, camera, bounds) {
    const { scale } = camera;
    drawSheet(
      ctx,
      'city/overview',
      'city/wide',
      blend(scale, 0.095, 0.16),
      cityLeft,
      cityTop,
      citySize,
    );
    const middle = blend(scale, 0.19, 0.29);
    if (!middle) return;
    const detail = blend(scale, 0.58, 0.85);
    const visible = detail ? cityTiles(bounds, cityTileSize) : [];
    const full = visible.length <= maxCityTiles;
    // Keep the intermediate tiles under the high-resolution ones until
    // the whole viewport has decoded, even during a fast zoom.
    if (!full || detail < 1 || visible.some(([name]) => get(name)?.opacity !== 1)) {
      const tiles = cityTiles(bounds, middleSize);
      if (tiles.length <= maxCityTiles) drawCityTiles(ctx, tiles, middleSize, middle);
    }
    if (full && detail) {
      drawCityTiles(ctx, visible, cityTileSize, detail);
      scenery.draw(ctx, camera, visible, cityTileSize);
    }
  }
  return {
    roads: createRoadTiles(get),
    draw(ctx, camera) {
      const { x, y, radius, scale } = camera;

      const bounds = viewBounds(camera);
      const local =
        bounds.left >= left + fadeWidth &&
        bounds.top >= top + fadeWidth &&
        bounds.right <= left + sheetSize - fadeWidth &&
        bounds.bottom <= top + sheetSize - fadeWidth;
      if (!local) drawCity(ctx, camera, bounds);
      if (
        bounds.right < left ||
        bounds.bottom < top ||
        bounds.left > left + sheetSize ||
        bounds.top > top + sheetSize
      )
        return;
      const detail = blend(scale, 0.7, 1) * blend(radius, 460, 310);
      drawSheet(
        ctx,
        'middle',
        'overview',
        blend(scale, 0.24, 0.37) * (1 - detail),
        left,
        top,
        sheetSize,
        sheetEdges,
      );
      if (!detail) return;
      const visible = [];
      for (let j = 0; j < 6; j++)
        for (let i = 0; i < 6; i++) {
          const u = left + i * tileSize,
            v = top + j * tileSize;
          if (
            u > bounds.right ||
            v > bounds.bottom ||
            u + tileSize < bounds.left ||
            v + tileSize < bounds.top
          )
            continue;
          const edges = [];
          if (i === 0) edges.push([1, 0]);
          if (i === 5) edges.push([-1, 0]);
          if (j === 0) edges.push([0, 1]);
          if (j === 5) edges.push([0, -1]);
          const name = i + '-' + j;
          const tile = get(name, edges);
          // Two pixels of bleed on each side avoid seams during rotation.
          if (tile) {
            ctx.globalAlpha = detail * tile.opacity;
            ctx.drawImage(tile.image, u - 2 / 3, v - 2 / 3, tileSize + 4 / 3, tileSize + 4 / 3);
          }
          visible.push([name, u, v]);
        }
      ctx.globalAlpha = 1;
      scenery.draw(ctx, camera, visible, tileSize);
      if (scale > 2) {
        ctx.save();
        ctx.lineJoin = 'round';
        for (const [a, b, c, d, angle, path] of roofs) {
          if (a > x + radius || b > y + radius || c < x - radius || d < y - radius) continue;
          if (!outlines.has(path)) outlines.set(path, new Path2D(path));
          const outline = outlines.get(path);
          ctx.strokeStyle = '#929292';
          ctx.lineWidth = 0.25;
          ctx.stroke(outline);
          ctx.save();
          ctx.clip(outline);
          ctx.translate((a + c) / 2, (b + d) / 2);
          ctx.rotate(angle);
          const r = Math.hypot(c - a, d - b) / 2 + 1;
          ctx.beginPath();
          for (let offset = 0; offset < r; offset += 2.4) {
            ctx.moveTo(-r, offset);
            ctx.lineTo(r, offset);
            if (offset) {
              ctx.moveTo(-r, -offset);
              ctx.lineTo(r, -offset);
            }
          }
          ctx.strokeStyle = 'rgba(101,101,101,.2)';
          ctx.lineWidth = 0.11;
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }
    },
    dispose() {
      cancelAnimationFrame(pendingPaint);
      scenery.dispose();
      for (const tile of tiles.values()) release(tile);
      tiles.clear();
    },
  };
}

export function mapCamera({ road, ego, car }, width, height, progress) {
  // A chord across the upcoming curve absorbs small steering corrections.
  const span = 5 + ego.speed * 0.45;
  const rear = worldPose(road, ego.station - span, 0, 0, true);
  const ahead = worldPose(road, ego.station + span * 1.65, 0, 0, true);
  const bearing = Math.atan2(ahead.y - rear.y, ahead.x - rear.x);
  const angle = -Math.PI / 2 - bearing;
  const travel = Math.max(0, (progress - 0.22) / 0.78);
  const t = travel * travel * (3 - 2 * travel);
  const close = height / (72 + ego.speed * 2.7);
  const wide = Math.min(width / 2020, height / 1930);
  const scale = wide * (close / wide) ** t;
  const anchor = height * (0.5 + 0.23 * t);
  // Move toward the start before zooming past the city scale.
  const mix = 1 - (1 - t) ** 4;
  return {
    x: 2688 + (car.x - 2688) * mix,
    y: 461 + (car.y - 461) * mix,
    scale,
    anchor,
    angle: Math.atan2(Math.sin(angle), Math.cos(angle)) * t,
    radius: Math.hypot(width / 2, anchor) / scale,
  };
}

export function drawCrossings(ctx, { x, y, radius }) {
  ctx.save();
  ctx.fillStyle = '#a7a7a7';
  for (const [u, v, angle] of crossings) {
    if (Math.abs(x - u) > radius + 4 || Math.abs(y - v) > radius + 4) continue;
    ctx.save();
    ctx.translate(u, v);
    ctx.rotate(angle);
    for (let i = -3; i <= 3; i++) ctx.fillRect(-1.5, i * 0.82 - 0.2, 3, 0.4);
    ctx.restore();
  }
  ctx.restore();
}

export function drawSmoothedReference(ctx, road, ego, horizon, scale, colors) {
  const line = referenceLine(road);
  const start = road.trip?.start ?? 0;
  const station = Math.max(start, Math.min(road.length, ego.station ?? ego.x));
  const center = line(station);
  const ahead =
    10 + Math.max(0, ego.speed) * horizon + (vehicleLimits.acceleration * horizon ** 2) / 2;
  function trace(direction, distance) {
    let s = station;
    let previous = center;
    while (distance > 0) {
      const next = Math.max(start, Math.min(road.length, s + direction));
      if (next === s) break;
      const point = line(next);
      const length = Math.hypot(point.x - previous.x, point.y - previous.y);
      const fraction = length > 0 ? Math.min(1, distance / length) : 1;
      ctx.lineTo(
        previous.x + (point.x - previous.x) * fraction,
        previous.y + (point.y - previous.y) * fraction,
      );
      distance -= length;
      previous = point;
      s = next;
    }
  }
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = colors.smoothedReference;
  ctx.lineWidth = 2 / scale;
  ctx.beginPath();
  ctx.moveTo(center.x, center.y);
  trace(-1, 10);
  ctx.moveTo(center.x, center.y);
  trace(1, ahead);
  ctx.stroke();
  ctx.restore();
}

const guides = new WeakMap();
export function drawRouteGuide(ctx, road, station, camera, colors) {
  const { scale, radius } = camera;
  const start = Math.min(road.length, Math.max(station, road.trip?.start ?? 0));
  // Cache the lane centre at each metre, including the exact finish of a reroute.
  if (!guides.has(road)) {
    const points = [];
    for (let s = road.trip?.start ?? 0; s <= road.length; s++) {
      points[s] = worldPose(road, s);
    }
    guides.set(road, points);
  }
  const points = guides.get(road);
  const origin = worldPose(road, start);
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(origin.x, origin.y);
  for (let s = Math.floor(start) + 1; s <= road.length; s++) {
    ctx.lineTo(points[s].x, points[s].y);
  }
  ctx.strokeStyle = colors.secondary;
  ctx.lineWidth = Math.max(0.7, 1.5 / scale);
  ctx.globalAlpha = 0.35;
  ctx.stroke();

  // Keep markers legible when the whole city fits on screen.
  const steps = Math.max(1, 1.6 / scale);
  const size = Math.max(0.4, 2.5 / scale);
  ctx.fillStyle = colors.surface;
  ctx.strokeStyle = colors.ink;
  ctx.lineWidth = Math.max(0.16, 1 / scale);
  function markers(spacing, opacity) {
    if (!opacity) return;
    ctx.beginPath();
    for (let s = Math.ceil(start / spacing) * spacing; s < road.length; s += spacing) {
      const { x, y } = points[s];
      if (Math.hypot(x - camera.x, y - camera.y) > radius + size) continue;
      ctx.moveTo(x + size, y);
      ctx.arc(x, y, size, 0, Math.PI * 2);
    }
    ctx.globalAlpha = 0.75 * opacity;
    ctx.fill();
    ctx.stroke();
  }
  const mix = blend(steps - Math.floor(steps), 0.25, 0.75);
  markers(10 * Math.floor(steps), 1 - mix);
  markers(10 * Math.ceil(steps), mix);

  const end = points[road.length];
  ctx.beginPath();
  ctx.arc(end.x, end.y, 6 / scale, 0, Math.PI * 2);
  ctx.globalAlpha = 1;
  ctx.fillStyle = colors.secondary;
  ctx.strokeStyle = colors.surface;
  ctx.lineWidth = 2 / scale;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function drawLabels(ctx, camera, width, height, road, ego, colors) {
  const { x, y, scale, angle, anchor } = camera;
  ctx.save();
  ctx.font = '600 12px "Atkinson Hyperlegible Next", sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,.94)';
  ctx.fillStyle = colors.ink;
  const labels = [];
  function label(name, u, v, opacity, fixed = false) {
    const half = ctx.measureText(name).width / 2 + 8;
    const margin = Math.min(u - half, width - half - u, v - 18, height - 12 - v);
    if (margin < 0 || !opacity) return;
    if (!fixed) opacity *= blend(margin, 0, 18);
    for (const [a, b, w, strength] of labels) {
      const gap = Math.max(Math.abs(u - a) - w - half, Math.abs(v - b) - 22);
      opacity *= 1 - strength * (1 - blend(gap, 0, 12));
    }
    if (!opacity) return;
    labels.push([u, v, half, opacity]);
    ctx.globalAlpha = opacity;
    ctx.strokeText(name, u, v);
    ctx.fillText(name, u, v);
  }
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  function place(points, opacity) {
    if (!opacity) return;
    for (const [a, b, name] of points) {
      const u = ((a - x) * cos - (b - y) * sin) * scale;
      const v = ((a - x) * sin + (b - y) * cos) * scale;
      const clearance = 1 - blend(scale, 0.9, 1.1) * (1 - blend(Math.abs(u), 60, 84));
      label(name, width / 2 + u, anchor + v, opacity * clearance);
    }
  }
  place(landmarks, blend(scale, 0.21, 0.29));
  place(districts, 1);
  if (scale > 1 && !camera.manual) {
    const leg = road.legs.findLast((l) => l.s <= ego.station);
    const street = road.trip
      ? leg.name
      : ego.station < road.exit
        ? 'Hammarbytunneln'
        : ego.station > road.length - 650
          ? 'Johanneshovsbron'
          : leg.name.split(' · ')[0];
    const w = ctx.measureText(street).width;
    label(street, width - 62 - w / 2, height - (width < 560 ? 64 : 15), blend(scale, 1, 1.2), true);
  }
  ctx.restore();
}
