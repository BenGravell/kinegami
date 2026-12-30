import { carCenterOffset, carLength, carWidth } from '../../visualization/carSprite.js';
import { sirenHalfAngle, sirenRange } from './siren.js';

// Swedish ambulance livery, in metres in the planner's existing vehicle footprint.
const yellow = 'rgb(236 255 45)';
const green = 'rgb(0 112 74)';
const blue = 'rgb(0 80 222)';
const outline = 'rgb(16 38 54)';

export function drawSirenSector(ctx, { x, y, heading }, scale, colors) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, sirenRange, heading - sirenHalfAngle, heading + sirenHalfAngle);
  ctx.closePath();
  ctx.setLineDash([8 / scale, 6 / scale]);
  ctx.strokeStyle = colors.surface;
  ctx.lineWidth = 3.5 / scale;
  ctx.stroke();
  ctx.strokeStyle = colors.smoothedReference;
  ctx.lineWidth = 1.8 / scale;
  ctx.stroke();
  ctx.restore();
}

export function drawAmbulance(ctx, { x, y, heading }, time) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.translate(carCenterOffset, 0);
  ctx.beginPath();
  ctx.roundRect(-carLength / 2, -carWidth / 2, carLength, carWidth, [0.14, 0.4, 0.4, 0.14]);
  ctx.fillStyle = yellow;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = outline;
  ctx.lineWidth = 0.13;
  ctx.stroke();

  // Reflective checks along both roof edges and a swept cab windshield.
  ctx.fillStyle = green;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(-2.16 + i * 0.96, side * 0.85, 0.48, -side * 0.32);
      ctx.fillRect(-1.68 + i * 0.96, side * 0.85, 0.48, -side * 0.08);
    }
  }
  ctx.fillStyle = outline;
  ctx.beginPath();
  ctx.moveTo(0.94, -0.75);
  ctx.lineTo(1.47, -0.69);
  ctx.quadraticCurveTo(1.82, 0, 1.47, 0.69);
  ctx.lineTo(0.94, 0.75);
  ctx.fill();
  ctx.strokeStyle = green;
  ctx.lineWidth = 0.15;
  ctx.beginPath();
  ctx.moveTo(1.81, -0.65);
  ctx.lineTo(2.02, 0);
  ctx.lineTo(1.81, 0.65);
  ctx.stroke();

  // Roof-mounted Star of Life, upright in the follow camera.
  ctx.save();
  ctx.translate(-0.58, 0);
  ctx.fillStyle = blue;
  for (let i = 0; i < 3; i++) {
    ctx.fillRect(-0.65, -0.17, 1.3, 0.34);
    ctx.rotate(Math.PI / 3);
  }
  ctx.strokeStyle = 'white';
  ctx.lineWidth = 0.06;
  ctx.beginPath();
  ctx.moveTo(-0.51, 0);
  ctx.lineTo(0.51, 0);
  ctx.moveTo(-0.36, 0.11);
  ctx.bezierCurveTo(-0.37, -0.37, 0.32, 0.33, 0.32, -0.09);
  ctx.stroke();
  ctx.restore();

  // Drive the alternating blue lights from simulation time so pause freezes them.
  const lit = Math.floor(time * 4) % 2 ? 1 : -1;
  for (const side of [-1, 1]) {
    ctx.fillStyle = blue;
    ctx.fillRect(0.54, 0, 0.34, side * 0.83);
    ctx.fillRect(-2.2, side * 0.78, 0.24, -side * 0.42);
    if (side !== lit) continue;
    for (const [u, v] of [
      [0.71, side * 0.56],
      [-2.08, side * 0.57],
    ]) {
      const radius = 1.05;
      const glow = ctx.createRadialGradient(u, v, 0, u, v, radius);
      glow.addColorStop(0, 'white');
      glow.addColorStop(0.18, 'rgb(63 185 255)');
      glow.addColorStop(0.38, 'rgb(0 99 255 / 75%)');
      glow.addColorStop(1, 'rgb(0 99 255 / 0%)');
      ctx.fillStyle = glow;
      ctx.fillRect(u - radius, v - radius, 2 * radius, 2 * radius);
    }
  }
  ctx.restore();
}
