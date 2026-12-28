import { carCenterOffset, carSprite, carWidth, sceneGridSpacing } from './carSprite.js';
import { guppyColorChannels } from '../colormaps/guppy.js';
// The selected cover trajectories' 10th–90th percentile terminal changes are
// approximately -2.3 to +4.4 m/s. Keep a symmetric, fixed scale across frames.
const speedDeltaRange = 4.5;

export function speedColorChannels(value, initialSpeed) {
  return guppyColorChannels(0.5 + (value - initialSpeed) / (2 * speedDeltaRange));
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
    plannedTrajectory: color('planned-trajectory'),
    smoothedReference: color('smoothed-reference'),
  };
}

export function drawBackdrop(ctx, colors, width, height, scale, originX, originY) {
  ctx.save();
  ctx.fillStyle = colors.panel;
  ctx.fillRect(0, 0, width, height);
  if (scale > 0) {
    ctx.translate(originX, originY);
    drawGrid(ctx, colors, sceneGridSpacing * scale, 1, {
      left: -originX,
      top: -originY,
      right: width - originX,
      bottom: height - originY,
    });
  }
  ctx.restore();
}

export function drawWorldGrid(ctx, colors, center, radius, scale) {
  drawGrid(ctx, colors, sceneGridSpacing, 1 / scale, {
    left: center.x - radius,
    top: center.y - radius,
    right: center.x + radius,
    bottom: center.y + radius,
  });
}

function drawGrid(ctx, colors, spacing, lineWidth, { left, top, right, bottom }) {
  ctx.save();
  ctx.strokeStyle = colors.secondary;
  ctx.globalAlpha = 0.13;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  for (let x = Math.ceil(left / spacing) * spacing; x < right; x += spacing) {
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
  }
  for (let y = Math.ceil(top / spacing) * spacing; y < bottom; y += spacing) {
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
  }
  ctx.stroke();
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
