import { ease } from '../../visualization/trajectoryPose.js';
import { exemplarColors } from './exemplarPalette.js';
import { opening } from './openingTimeline.js';

const mix = (a, b, t) => a + (b - a) * t;

export function driveWindows({ exampleDrive, positionScale, frames, windowStrideFrames }) {
  const drive = Array.from({ length: exampleDrive.length / 2 }, (_, i) => [
    exampleDrive[2 * i] * positionScale,
    exampleDrive[2 * i + 1] * positionScale,
  ]);
  const windows = [];
  for (let start = 0; start + frames <= drive.length; start += windowStrideFrames) {
    const points = drive.slice(start, start + frames);
    const [x, y] = points[0];
    const [u, v] = points[1];
    const angle = Math.atan2(v - y, u - x);
    const [endX, endY] = points.at(-1);
    const right = (endY - y) * (u - x) < (endX - x) * (v - y);
    windows.push({ points, angle, right });
  }
  return { drive, windows };
}

export function prepareDrive(canvas, catalog, colors, width, height, viewport) {
  const ctx = canvas.getContext('2d');
  const { drive, windows } = driveWindows(catalog);
  const palette = exemplarColors(windows.map((_, i) => i));
  const top = Math.min(height * 0.32, 132);
  const room = height - top;
  const scale = Math.min((width * 0.8) / drive.at(-1)[0], room / 62);
  const left = (width - drive.at(-1)[0] * scale) / 2;
  const baseline = top + room * 0.24;
  const origin = [width / 2, top + room * 0.92];
  const alignedScale = Math.min(room / 50, width / 42);
  const stroke = Math.max(2, Math.min(width, height) / 155);
  const font = '600 ' + Math.min(14, width / 29) + 'px ' + getComputedStyle(canvas).fontFamily;
  const source = drive.map(([x, y]) => [left + x * scale, baseline - y * scale]);

  function trace(points, color, weight) {
    ctx.beginPath();
    for (const point of points) ctx.lineTo(...point);
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = weight;
    ctx.stroke();
    for (const point of [points[0], points.at(-1)]) {
      ctx.beginPath();
      ctx.arc(...point, weight, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return (time) => {
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    const sourceFade = ease(opening.origin - 0.25, opening.origin + 0.2, time);
    const gather = ease(opening.origin + 0.3, opening.heading - 0.15, time);
    const rotate = ease(opening.heading, opening.mirror - 0.3, time);
    const mirror = ease(opening.mirror, opening.cloud - 1.3, time);
    const zoom = ease(opening.cloud - 1, opening.cloud, time);
    const x0 = mix(origin[0], viewport.x0, zoom);
    const y0 = mix(origin[1], viewport.y0, zoom);
    const size = mix(alignedScale, viewport.scale, zoom);
    ctx.globalAlpha = 1 - sourceFade;
    trace(
      source.slice(
        0,
        1 + Math.round((drive.length - 1) * ease(opening.recording, opening.windows, time)),
      ),
      colors.ink,
      stroke,
    );
    ctx.textAlign = 'center';
    ctx.font = font;
    for (let i = 0; i < drive.length; i += catalog.sampleRate) {
      const [x, y] = source[i];
      ctx.fillStyle = colors.secondary;
      if (i % (catalog.sampleRate * 2) === 0)
        ctx.fillText(i / catalog.sampleRate + 's', x, y - stroke * 3);
      ctx.beginPath();
      ctx.arc(x, y, stroke * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = gather * (1 - zoom);
    ctx.strokeStyle = colors.secondary;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(x0, top);
    ctx.lineTo(x0, y0 + 10);
    ctx.stroke();
    ctx.setLineDash([]);
    windows.forEach(({ points, angle, right }, i) => {
      const start = opening.windows + i * 0.4;
      const split = ease(start, start + 0.75, time);
      if (!split) return;
      const [sx, sy] = points[0];
      const x = mix(left + sx * scale, x0, gather);
      const row = baseline + room * (0.17 + i * 0.085);
      const y = mix(mix(baseline - sy * scale, row, split), y0, gather);
      const turn = (gather * Math.PI) / 2 - rotate * angle;
      const length = mix(scale, size, gather);
      const curve = points.map(([u, v]) => {
        const dx = (u - sx) * length;
        const dy = (v - sy) * length;
        const lateral = dx * Math.cos(turn) - dy * Math.sin(turn);
        return [
          x + lateral * (right ? 1 - 2 * mirror : 1),
          y - dx * Math.sin(turn) - dy * Math.cos(turn),
        ];
      });
      ctx.globalAlpha = Math.min(1, split * 4);
      trace(curve, 'rgb(' + palette.get(String(i)).join(' ') + ')', stroke);
      ctx.globalAlpha = split * (1 - gather);
      ctx.fillStyle = colors.secondary;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      ctx.fillText(i + 's', curve[0][0] - 8, curve[0][1]);
      ctx.textAlign = 'left';
      ctx.fillText(i + 5 + 's', curve.at(-1)[0] + 8, curve.at(-1)[1]);
    });
    ctx.restore();
  };
}
