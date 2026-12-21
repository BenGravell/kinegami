import { plotPoint } from '../../visualization/cartesianPlot.js';
import { exemplarColors } from './exemplarPalette.js';

export function prepareGroupMorph(ctx, clusters, positionScale, viewport, lineWidth) {
  const colors = exemplarColors(clusters.map((_, index) => index));
  const groups = clusters.map(({ members, path }, group) => {
    const representative = path.map(([x, y]) => plotPoint(x, y, viewport));
    const last = path.length - 1;
    const indices = [];
    for (let i = 0; i < last; i += 4) indices.push(i);
    indices.push(last);

    // Keep every packaged member. Limit sampling only for full-corpus builds.
    const count = Math.min(100, members.length);
    const curves = Array.from({ length: count }, (_, i) => {
      const member = members[Math.floor(((i + 0.5) * members.length) / count)];
      const points = new Float32Array(indices.length * 4);
      indices.forEach((frame, j) => {
        const [x, y] = plotPoint(
          member[2 * frame] * positionScale,
          member[2 * frame + 1] * positionScale,
          viewport,
        );
        const [tx, ty] = representative[frame];
        points.set([x, y, tx - x, ty - y], j * 4);
      });
      return points;
    });
    return { curves, representative, color: 'rgb(' + colors.get(String(group)).join(' ') + ')' };
  });

  let previous;
  return (amount) => {
    if (amount === previous) return;
    previous = amount;
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.lineWidth = lineWidth;
    for (const { curves, representative, color } of groups) {
      ctx.strokeStyle = color;
      if (amount < 1) {
        ctx.globalAlpha = 0.35 * (1 - amount);
        for (const points of curves) {
          ctx.beginPath();
          for (let i = 0; i < points.length; i += 4) {
            ctx.lineTo(points[i] + points[i + 2] * amount, points[i + 1] + points[i + 3] * amount);
          }
          ctx.stroke();
        }
      }
      if (amount > 0) {
        ctx.globalAlpha = amount;
        ctx.beginPath();
        for (const [x, y] of representative) ctx.lineTo(x, y);
        ctx.stroke();
      }
    }
  };
}
