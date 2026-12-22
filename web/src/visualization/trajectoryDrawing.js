import { carCenterOffset, carSprite, carWidth, sceneGridSpacing } from './carSprite.js';

// Reversed CMasher guppy (Ellert van der Velden, BSD-3-Clause), sampled from
// https://cmap-docs.readthedocs.io/en/stable/catalog/diverging/cmasher:guppy/
const guppy =
  '1ECCBF 27C0C2 2AB4C5 28A9C8 259ECC 2293D1 2387D8 2C79E1 3A69EA 4A56F1 5941EF 622EE0 6422C9 631AAF 5F1396 5A0C7E 5E0F70 6B176D 791C6A 871F67 972062 A71E5C B81B55 C9154B D90A40 EA0131 F7131F FD3613 FE521B FE692B FC7E3D FA914F'
    .split(' ')
    .map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)));
// The selected cover trajectories' 10th–90th percentile terminal changes are
// approximately -2.3 to +4.4 m/s. Keep a symmetric, fixed scale across frames.
const speedDeltaRange = 4.5;

export function speedColorChannels(value, initialSpeed) {
  const position =
    Math.max(0, Math.min(1, 0.5 + (value - initialSpeed) / (2 * speedDeltaRange))) *
    (guppy.length - 1);
  const index = Math.floor(position);
  const fraction = position - index;
  const next = guppy[Math.min(index + 1, guppy.length - 1)];
  return guppy[index].map((channel, i) => channel + (next[i] - channel) * fraction);
}

export function speedColor(value, initialSpeed) {
  return `rgb(${speedColorChannels(value, initialSpeed).map(Math.round).join(', ')})`;
}

// Interpolate from neutral to the actuator color as velocity changes.
export function pedalColor(delta, orange = 'var(--color-text-accent)') {
  const mix = Math.min(100, (Math.abs(delta) / speedDeltaRange) * 600);
  const target = delta > 0 ? '#397af1' : orange;
  return `color-mix(in srgb, ${target} ${mix}%, #b4b4b4)`;
}

// The grid uses screen coordinates. All other primitives draw in metres under
// the scene's camera transform, with vehicle poses anchored at the rear axle.
export function sceneColors(canvas) {
  const style = getComputedStyle(canvas);
  const color = (token) => style.getPropertyValue('--color-' + token).trim();
  return {
    panel: color('background-muted'),
    surface: color('background-surface'),
    ink: color('text-primary'),
    secondary: color('text-secondary'),
    border: color('border'),
    accent: color('text-accent'),
    collision: color('story-collision'),
  };
}

export function drawBackdrop(ctx, colors, width, height, scale, originX, originY, grid = true) {
  ctx.save();
  ctx.fillStyle = colors.panel;
  ctx.fillRect(0, 0, width, height);
  if (grid && scale > 0) {
    const spacing = sceneGridSpacing * scale;
    const first = (origin) => ((origin % spacing) + spacing) % spacing;
    ctx.strokeStyle = colors.secondary;
    ctx.globalAlpha = 0.13;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = first(originX); x < width; x += spacing) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = first(originY); y < height; y += spacing) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

let carPaths;

export function drawVehicle(
  ctx,
  x,
  y,
  angle,
  colors,
  { actor = false, body, opacity = 1, details = true } = {},
) {
  carPaths ??= { body: new Path2D(carSprite.body), details: new Path2D(carSprite.details) };
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.translate(carCenterOffset, 0);
  ctx.globalAlpha *= opacity;
  ctx.fillStyle = body ?? (actor ? colors.secondary : colors.surface);
  ctx.fill(carPaths.body);
  if (!actor) {
    ctx.strokeStyle = colors.ink;
    ctx.lineWidth = 0.16;
    ctx.stroke(carPaths.body);
  }
  if (details) {
    ctx.fillStyle = actor || body ? colors.surface : colors.ink;
    ctx.fill(carPaths.details);
    if (body && !actor) {
      ctx.lineWidth = 0.08;
      ctx.stroke(carPaths.details);
    }
  }
  ctx.restore();
}

export function strokePath(ctx, points, paint, width, opacity = 1) {
  if (points.length < 2) return;
  ctx.save();
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.globalAlpha *= opacity;
  if (typeof paint === 'function') {
    // Each segment interpolates its endpoint colors in the same world frame.
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i - 1];
      const [u, v] = points[i];
      if (x === u && y === v) continue;
      const gradient = ctx.createLinearGradient(x, y, u, v);
      gradient.addColorStop(0, paint(i - 1));
      gradient.addColorStop(1, paint(i));
      ctx.strokeStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(u, v);
      ctx.stroke();
    }
  } else {
    ctx.strokeStyle = paint;
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawTrails(ctx, colors, { past = [], future = [], paint, opacity = 1 }) {
  const width = carWidth * 1.4;
  strokePath(ctx, past, colors.secondary, width, 0.26);
  strokePath(ctx, future, paint, width, opacity);
}
