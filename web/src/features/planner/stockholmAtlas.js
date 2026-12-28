import { createScenery } from './stockholmScenery.js';
import { surfacePath } from './streetProfiles.js';
import { streetWidth } from './cityMap.js';
import roofs from './atlas/roofs.json' with { type: 'json' };
import { city, cityCorners, cityCrossings as crossings } from './city.js';
import { worldPose } from './mission.js';
import { referenceLine } from './frenetReference.js';

const assets = import.meta.glob('./atlas/**/*.webp', { eager: true, import: 'default' });
const tileSize = 384;
const sheetSize = 6 * tileSize;
const fadeWidth = 16;
const left = 1536,
  top = -640;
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
  const pixels = image.naturalWidth;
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

// One low-resolution sheet covers the flight in and fills in while detail decodes.
export function createAtlas(repaint) {
  const scenery = createScenery(repaint);
  const tiles = new Map();
  const feathered = new WeakMap();
  const outlines = new Map();
  let streets;
  function get(name, edges) {
    if (!assets['./atlas/' + name + '.webp']) return null;
    if (tiles.has(name)) {
      const image = tiles.get(name);
      tiles.delete(name);
      tiles.set(name, image);
    }
    if (!tiles.has(name)) {
      const image = new Image();
      image.onload = repaint;
      image.src = assets['./atlas/' + name + '.webp'];
      tiles.set(name, image);
      if (tiles.size > 18) {
        const oldest = tiles.keys().next().value;
        tiles.get(oldest).onload = null;
        tiles.delete(oldest);
      }
    }
    const image = tiles.get(name);
    if (!image.naturalWidth || !image.complete) return null;
    if (!edges?.length) return image;
    if (!feathered.has(image)) {
      feathered.set(image, featherEdges(image, name === 'overview' ? sheetSize : tileSize, edges));
    }
    return feathered.get(image);
  }
  return {
    roads(ctx, { scale, x, y, radius }) {
      if (!streets) {
        streets = new Map();
        for (const street of [...city.streets, ...cityCorners]) {
          const { points } = street;
          const width = streetWidth(street);
          if (!streets.has(width)) streets.set(width, new Path2D());
          const path = streets.get(width);
          path.moveTo(...points[0]);
          for (let i = 1; i < points.length; i++) path.lineTo(...points[i]);
        }
      }
      ctx.lineJoin = ctx.lineCap = 'round';
      for (const [width, path] of streets) {
        ctx.strokeStyle = 'white';
        ctx.lineWidth = Math.max(width, 0.68 / scale);
        ctx.stroke(path);
      }
      ctx.fillStyle = 'white';
      for (const street of city.streets) {
        if (!street.surface) continue;
        const b = street.bounds;
        if (
          b.left <= x + radius &&
          b.right >= x - radius &&
          b.top <= y + radius &&
          b.bottom >= y - radius
        )
          ctx.fill(surfacePath(street));
      }
    },
    draw(ctx, camera) {
      const { x, y, radius, scale } = camera;

      const local =
        x - radius >= left + fadeWidth &&
        y - radius >= top + fadeWidth &&
        x + radius <= left + sheetSize - fadeWidth &&
        y + radius <= top + sheetSize - fadeWidth;
      const citySheet = !local && get('city/overview');
      if (citySheet) ctx.drawImage(citySheet, -3840, -8960, 13056, 13056);
      if (!local && scale >= 0.7 && radius < 700) {
        const visible = [];
        for (
          let j = Math.floor((y - radius + 8960) / 768);
          j <= Math.floor((y + radius + 8960) / 768);
          j++
        ) {
          for (
            let i = Math.floor((x - radius + 3840) / 768);
            i <= Math.floor((x + radius + 3840) / 768);
            i++
          ) {
            const name = 'city/' + i + '-' + j;
            const tile = get(name);
            if (tile) ctx.drawImage(tile, i * 768 - 3842, j * 768 - 8962, 772, 772);
            visible.push([name, i * 768 - 3840, j * 768 - 8960]);
          }
        }
        // Finish the raster pass first so tile gutters never cover crisp paths.
        scenery.draw(ctx, camera, visible, 768);
      }
      if (
        x + radius < left ||
        y + radius < top ||
        x - radius > left + sheetSize ||
        y - radius > top + sheetSize
      )
        return;
      const sheet = get('overview', [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]);
      if (sheet) ctx.drawImage(sheet, left, top, sheetSize, sheetSize);
      if (scale < 0.7 || radius > 375) return;
      const visible = [];
      for (let j = 0; j < 6; j++)
        for (let i = 0; i < 6; i++) {
          const u = left + i * tileSize,
            v = top + j * tileSize;
          if (
            u > x + radius ||
            v > y + radius ||
            u + tileSize < x - radius ||
            v + tileSize < y - radius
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
          if (tile) ctx.drawImage(tile, u - 2 / 3, v - 2 / 3, tileSize + 4 / 3, tileSize + 4 / 3);
          visible.push([name, u, v]);
        }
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
      scenery.dispose();
      for (const image of tiles.values()) image.onload = null;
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

const referencePaths = new WeakMap();
export function drawSmoothedReference(ctx, road, scale, colors) {
  let path = referencePaths.get(road);
  if (!path) {
    const line = referenceLine(road);
    path = new Path2D();
    for (let s = road.trip?.start ?? 0; s <= road.length; s++) {
      const { x, y } = line(s);
      path.lineTo(x, y);
    }
    referencePaths.set(road, path);
  }
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = colors.smoothedReference;
  ctx.lineWidth = 2 / scale;
  ctx.stroke(path);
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
  const spacing = 10 * Math.max(1, Math.ceil(1.6 / scale));
  const size = Math.max(0.4, 2.5 / scale);
  ctx.beginPath();
  for (let s = Math.ceil(start / spacing) * spacing; s < road.length; s += spacing) {
    const { x, y } = points[s];
    if (Math.hypot(x - camera.x, y - camera.y) > radius + size) continue;
    ctx.moveTo(x + size, y);
    ctx.arc(x, y, size, 0, Math.PI * 2);
  }
  ctx.globalAlpha = 0.75;
  ctx.fillStyle = colors.surface;
  ctx.strokeStyle = colors.ink;
  ctx.lineWidth = Math.max(0.16, 1 / scale);
  ctx.fill();
  ctx.stroke();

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
  function label(name, u, v) {
    const half = ctx.measureText(name).width / 2 + 8;
    if (
      u < half ||
      u > width - half ||
      v < 18 ||
      v > height - 12 ||
      labels.some(([a, b, w]) => Math.abs(u - a) < w + half && Math.abs(v - b) < 22)
    )
      return;
    labels.push([u, v, half]);
    ctx.strokeText(name, u, v);
    ctx.fillText(name, u, v);
  }
  for (const [a, b, name] of scale < 0.25 ? districts : [...landmarks, ...districts]) {
    const u = ((a - x) * Math.cos(angle) - (b - y) * Math.sin(angle)) * scale;
    const v = ((a - x) * Math.sin(angle) + (b - y) * Math.cos(angle)) * scale;
    if (scale > 1 && Math.abs(u) < 72) continue;
    label(name, width / 2 + u, anchor + v);
  }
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
    label(street, width - 62 - w / 2, height - (width < 560 ? 64 : 15));
  }
  ctx.restore();
}
