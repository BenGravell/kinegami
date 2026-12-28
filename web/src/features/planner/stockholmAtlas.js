import { cityCrossings as crossings } from './city.js';
import { blend } from './mapDetail.js';
import { worldPose } from './mission.js';
import { referenceLine } from './frenetReference.js';
import { vehicleLimits } from './roadGeometry.js';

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
