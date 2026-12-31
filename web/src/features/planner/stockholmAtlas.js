import { cityCrossings as crossings, crosswalk } from './cityMap.js';
import { blend } from './mapDetail.js';
import { worldPose } from './mission.js';
import { referenceLine } from './frenetReference.js';
import { vehicleLimits } from './roadGeometry.js';
import { carBodyCenter } from '../../visualization/carGeometry.js';

// Atlas metres from the Stockholm OSM extract (scripts/stockholm_city.py).
// Use familiar area names at city scale and Stockholm's stadsdelar closer in.
const areas = [
  [2150, -1640, 'Södermalm'],
  [-330, -3650, 'Kungsholmen'],
  [1970, -3930, 'Norrmalm'],
  [3170, -4080, 'Östermalm'],
  [1080, -4590, 'Vasastan'],
  [4840, -2960, 'Djurgården'],
  [1200, 480, 'Årsta'],
  [-410, -1120, 'Liljeholmen'],
  [3070, 590, 'Johanneshov'],
  [3900, -460, 'Hammarby sjöstad'],
  [5300, -580, 'Sickla'],
  [2310, -2770, 'Gamla stan'],
  [3850, -4990, 'Gärdet'],
  [2670, -7040, 'Norra Djurgården'],
];
const districts = [
  [-2560, -2450, 'Stora Essingen'],
  [-1350, -2720, 'Lilla Essingen'],
  [-1080, -1730, 'Gröndal'],
  [-1840, -200, 'Midsommarkransen'],
  [-1380, 450, 'Västberga'],
  [390, 1530, 'Östberga'],
  [-2280, -730, 'Aspudden'],
  [-280, 1700, 'Liseberg'],
  [-50, 2110, 'Örby slott'],
  [1210, 2410, 'Stureby'],
  [1720, 1730, 'Enskedefältet'],
  [2260, 1340, 'Enskede gård'],
  [2370, 2780, 'Svedmyra'],
  [3340, 2220, 'Gamla Enskede'],
  [4290, 2020, 'Enskededalen'],
  [3860, 680, 'Hammarbyhöjden'],
  [5000, 1120, 'Björkhagen'],
  [4850, 1590, 'Kärrtorp'],
  [-1530, -3310, 'Fredhäll'],
  [-1730, -3880, 'Kristineberg'],
  [-890, -3060, 'Marieberg'],
  [-760, -3920, 'Stadshagen'],
  [-2950, -3440, 'Alvik'],
  [-2760, -4300, 'Traneberg'],
  [-3340, -2910, 'Äppelviken'],
  [-520, -2020, 'Reimersholme'],
  [-140, -2420, 'Långholmen'],
  [3120, -2820, 'Skeppsholmen'],
  [3960, -6110, 'Hjorthagen'],
  [-1690, -5180, 'Västra skogen'],
  [-500, -5890, 'Solna kyrkby'],
  [5500, -6690, 'Herserud'],
  [6050, -5840, 'Bodal'],
  [6570, -5400, 'Larsberg'],
  [4610, -1270, 'Henriksdal'],
  [6170, -1750, 'Kvarnholmen'],
  [6170, -1010, 'Finntorp'],
  [7290, -1840, 'Nacka strand'],
];
const neighborhoods = [
  [-100, 50, 'Årstaberg'],
  [1050, -4770, 'Odenplan'],
  [360, -5400, 'Hagastaden'],
  [380, -1820, 'Hornstull'],
  [2610, -900, 'Skanstull'],
  [2400, -2140, 'Slussen'],
  [1730, -1900, 'Mariatorget'],
  [2450, -1680, 'Medborgarplatsen'],
  [60, -3660, 'Fridhemsplan'],
  [1960, -3760, 'Sergels torg'],
  [2490, -3900, 'Stureplan'],
  [3540, -4410, 'Karlaplan'],
  [220, -4620, 'Birkastan'],
  [-1240, -4390, 'Hornsberg'],
  [1510, -6140, 'Albano'],
  [1480, -7030, 'Frescati'],
  [1340, -7980, 'Ekhagen'],
  [1830, -5670, 'Ruddammen'],
  [3560, -6440, 'Gasverket'],
  [5950, -3990, 'Kaknäs'],
  [3940, -2570, 'Djurgårdsstaden'],
  [-1810, 180, 'Telefonplan'],
  [-790, -960, 'Nybohov'],
  [3470, 1050, 'Blåsut'],
  [4050, -1520, 'Danvikstull'],
  [5130, -1650, 'Finnboda'],
];
const landmarks = [
  [2210, -305, 'Årstaviken'],
  [2810, -395, 'Hammarbyslussen'],
  [2770, -250, 'Johanneshovsbron'],
  [3022, 714, 'Globen'],
  [3095, 981, '3Arena'],
  [2790, 1040, 'Slakthusområdet'],
  [3430, 1210, 'Sofielund'],
  [2880, 90, 'Gullmarsplan'],
];

export function egoCamera(ego, height, scale = height / (72 + ego.speed * 2.7)) {
  const [x, y] = carBodyCenter(ego.x, ego.y, ego.heading);
  // Place the car at 70% of the canvas height, leaving more road ahead.
  const lookAhead = (height * 0.2) / scale;
  return {
    x: x + Math.cos(ego.heading) * lookAhead,
    y: y + Math.sin(ego.heading) * lookAhead,
    angle: -Math.PI / 2 - ego.heading,
    scale,
  };
}

export function mapCamera(ego, width, height, progress) {
  if (progress === 1) return ego;
  const travel = Math.max(0, (progress - 0.22) / 0.78);
  const t = travel * travel * (3 - 2 * travel);
  const wide = Math.min(width / 2020, height / 1930);
  // Move toward the start before zooming past the city scale.
  const mix = 1 - (1 - t) ** 4;
  return {
    x: 2688 + (ego.x - 2688) * mix,
    y: 461 + (ego.y - 461) * mix,
    scale: wide * (ego.scale / wide) ** t,
    angle: Math.atan2(Math.sin(ego.angle), Math.cos(ego.angle)) * t,
  };
}

export function drawCrossings(ctx, { x, y, radius }) {
  const { width, spacing, stripeWidth } = crosswalk;
  ctx.save();
  ctx.fillStyle = '#a7a7a7';
  for (const [u, v, angle, halfLength] of crossings) {
    const reach = radius + halfLength + width / 2;
    if (Math.abs(x - u) > reach || Math.abs(y - v) > reach) continue;
    ctx.save();
    ctx.translate(u, v);
    ctx.rotate(angle);
    const span = 2 * halfLength - stripeWidth;
    const intervals = Math.max(1, Math.round(span / spacing));
    for (let i = 0; i <= intervals; i++) {
      ctx.fillRect(-width / 2, -halfLength + (i * span) / intervals, width, stripeWidth);
    }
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
  place(areas, 1);
  place(districts, blend(scale, 0.05, 0.1));
  place(neighborhoods, blend(scale, 0.12, 0.2));
  place(landmarks, blend(scale, 0.21, 0.29));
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
