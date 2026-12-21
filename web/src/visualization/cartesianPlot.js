import { drawBackdrop } from './trajectoryDrawing.js';

export const hullColor = [37, 34, 32];
export const hullFillOpacity = 0.05;
export const hullOutlineOpacity = 0.3;

// The raster is 1600 pixels wide with a three-pixel trajectory stroke.
export const trajectoryWidth = (frame, scale) => ((frame.max[0] - frame.min[0]) * scale * 3) / 1600;

export function cartesianFrame(bounds, scale) {
  const spans = bounds[0].map((low, axis) => (bounds[1][axis] - low) * scale);
  const longest = Math.max(...spans, 1);
  const padding = longest * 0.035;
  const min = bounds[0].map((value) => Math.min(0, value * scale) - padding);
  const max = bounds[1].map((value) => Math.max(0, value * scale) + padding);
  const interval = longest / 12;
  const magnitude = 10 ** Math.floor(Math.log10(interval));
  const step = [1, 2, 2.5, 5, 10].find((factor) => factor * magnitude >= interval) * magnitude;
  const grid = [];
  const axes = [];
  for (let axis = 0; axis < 2; axis++) {
    for (let k = Math.ceil(min[axis] / step); k <= Math.floor(max[axis] / step); k++) {
      const from = [...min];
      const to = [...max];
      from[axis] = to[axis] = k * step;
      (k === 0 ? axes : grid).push({ from, to });
    }
  }
  return { min, max, grid, axes, step };
}

export function cartesianViewport(
  { min, max },
  width,
  height,
  { widthFraction = 1, heightFraction = 1 } = {},
) {
  const scale = Math.min(
    (width * widthFraction) / (max[0] - min[0]),
    (height * heightFraction) / (max[1] - min[1]),
  );
  return {
    scale,
    x0: (width - (max[0] + min[0]) * scale) / 2,
    y0: (height + (max[1] + min[1]) * scale) / 2,
  };
}

export function upwardViewport({ min, max }, width, height, fraction = 1) {
  const scale = Math.min(
    (width * fraction) / (max[1] - min[1]),
    (height * fraction) / (max[0] - min[0]),
  );
  return {
    scale,
    x0: (width + (max[1] + min[1]) * scale) / 2,
    y0: (height + (max[0] + min[0]) * scale) / 2,
    upward: true,
  };
}

export function plotPoint(x, y, { x0, y0, scale, upward }) {
  return upward ? [x0 - y * scale, y0 - x * scale] : [x0 + x * scale, y0 - y * scale];
}

export function drawCartesianGrid(context, { grid, axes }, viewport) {
  function stroke(lines, color, width) {
    context.beginPath();
    for (const { from, to } of lines) {
      context.moveTo(...plotPoint(...from, viewport));
      context.lineTo(...plotPoint(...to, viewport));
    }
    context.strokeStyle = color;
    context.lineWidth = width;
    context.stroke();
  }

  stroke(grid, 'rgb(105 105 105 / 25%)', 0.5);
  stroke(axes, 'rgb(45 45 45 / 65%)', 1);
}

export function drawPathBackdrop(context, colors, catalog, viewport, width, height, hullAlpha = 1) {
  const { scale, x0, y0 } = viewport;
  drawBackdrop(context, colors, width, height, scale, x0, y0);
  context.save();
  context.strokeStyle = colors.secondary;
  context.globalAlpha = 0.65;
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(x0, 0);
  context.lineTo(x0, height);
  context.moveTo(0, y0);
  context.lineTo(width, y0);
  context.stroke();
  context.globalAlpha = hullAlpha;
  const hull = catalog.hull?.length >= 3 ? [catalog.hull] : [];
  for (const polygon of hull) {
    context.beginPath();
    for (const [x, y] of polygon) context.lineTo(...plotPoint(x, y, viewport));
    context.closePath();
    context.fillStyle = `rgb(${hullColor.join(' ')} / ${hullFillOpacity})`;
    context.strokeStyle = `rgb(${hullColor.join(' ')} / ${hullOutlineOpacity})`;
    context.setLineDash([4, 5]);
    context.fill();
    context.stroke();
  }
  context.restore();
}
