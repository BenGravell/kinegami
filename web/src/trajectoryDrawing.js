import { carLength, carWidth } from './carSprite.js';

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

// Use the blue and red portions of guppy for pedal inputs, excluding the
// turquoise and orange ends. Positive speed changes move toward blue.
export function pedalColor(delta) {
  const strength = Math.min(1, Math.abs(delta) / speedDeltaRange);
  const channels = speedColorChannels(delta > 0 ? -2 - strength : 2 + strength, 0);
  const mix = Math.min(1, strength * 6);
  return `rgb(${channels.map((c) => Math.round(180 + (c - 180) * mix)).join(', ')})`;
}

export function drawFocusCar(context, x, y, angle, scale, opacity = 1) {
  context.save();
  context.globalAlpha = opacity;
  context.translate(x, y);
  context.rotate(angle);
  context.fillStyle = '#fff';
  context.beginPath();
  context.roundRect(
    -carLength * scale,
    (-carWidth * scale) / 2,
    carLength * scale,
    carWidth * scale,
    4,
  );
  context.fill();
  context.strokeStyle = '#000';
  context.lineWidth = 1;
  context.stroke();
  context.fillStyle = '#aaa';
  context.fillRect(
    -carLength * scale * 0.62,
    -carWidth * scale * 0.3,
    carLength * scale * 0.32,
    carWidth * scale * 0.6,
  );
  context.restore();
}
