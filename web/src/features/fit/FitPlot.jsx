import { useLayoutEffect, useRef } from 'react';

function mixPoints(from, to, progress) {
  return to.map(([x, y], i) => [
    from[i][0] + (x - from[i][0]) * progress,
    from[i][1] + (y - from[i][1]) * progress,
  ]);
}

export default function FitPlot({
  reference,
  fitted,
  bounds,
  map = false,
  label,
  progress = 1,
  frame = -1,
  samples,
}) {
  const canvas = useRef(null);
  const visible = useRef(null);
  const drawProgress = useRef(null);

  useLayoutEffect(() => {
    const element = canvas.current;
    const context = element.getContext('2d');
    const { color } = getComputedStyle(element);
    const styles = getComputedStyle(element);
    const tickFont = `${styles.fontSize} ${styles.fontFamily}`;
    let [minX, minY, maxX, maxY] = bounds;
    const previous = visible.current;
    const from = previous?.points.length === fitted.length ? previous.points : null;
    let width, height, sx, sy, x0, y0;
    let drawn = from ?? fitted;
    let cursor = -1;

    function paint(points) {
      if (!width || !height) return;
      project();
      context.clearRect(0, 0, width, height);
      context.fillStyle = styles.getPropertyValue('--color-background-muted').trim();
      context.fillRect(x0 + minX * sx, y0 - maxY * sy, (maxX - minX) * sx, (maxY - minY) * sy);
      function line(data, stroke, weight, dash = []) {
        context.beginPath();
        for (const [x, y] of data) context.lineTo(x0 + x * sx, y0 - y * sy);
        context.strokeStyle = stroke;
        context.lineWidth = weight;
        context.setLineDash(dash);
        context.stroke();
      }

      if (map) {
        const tickStep = (range) => {
          const rough = range / 4;
          const magnitude = 10 ** Math.floor(Math.log10(rough));
          return [1, 2, 5, 10].find((n) => n * magnitude >= rough) * magnitude;
        };
        const xStep = tickStep(maxX - minX);
        const yStep = tickStep(maxY - minY);
        context.font = tickFont;
        context.fillStyle = styles.getPropertyValue('--color-text-secondary').trim() || color;
        context.textBaseline = 'middle';
        for (let x = Math.ceil(minX / xStep) * xStep; x <= maxX; x += xStep) {
          line(
            [
              [x, minY],
              [x, maxY],
            ],
            'rgb(65 47 36 / 13%)',
            1,
          );
          context.textAlign = 'center';
          context.fillText(String(Number(x.toPrecision(6))), x0 + x * sx, height - 23);
        }
        for (let y = Math.ceil(minY / yStep) * yStep; y <= maxY; y += yStep) {
          line(
            [
              [minX, y],
              [maxX, y],
            ],
            y === 0 ? 'rgb(65 47 36 / 40%)' : 'rgb(65 47 36 / 13%)',
            1,
          );
          context.textAlign = 'right';
          context.fillText(String(Number(y.toPrecision(6))), x0 + minX * sx - 5, y0 - y * sy);
        }
        context.textAlign = 'center';
        context.fillText('Forward (m)', (40 + width - 7) / 2, height - 6);
        context.save();
        context.translate(9, (height - 35) / 2);
        context.rotate(-Math.PI / 2);
        context.fillText('Left (m)', 0, 0);
        context.restore();
      } else {
        for (let i = 0; i <= 5; i++) {
          const x = minX + ((maxX - minX) * i) / 5;
          line(
            [
              [x, minY],
              [x, maxY],
            ],
            'rgb(65 47 36 / 13%)',
            1,
          );
        }
        context.font = tickFont;
        context.fillStyle = styles.getPropertyValue('--color-text-secondary').trim() || color;
        context.textAlign = 'right';
        context.textBaseline = 'middle';
        const intervals = height - 14 < 5 * parseFloat(styles.fontSize) ? 2 : 4;
        for (let i = 0; i <= intervals; i++) {
          const y = minY + ((maxY - minY) * i) / intervals;
          line(
            [
              [minX, y],
              [maxX, y],
            ],
            'rgb(65 47 36 / 13%)',
            1,
          );
          context.fillText(String(Number(y.toPrecision(4))), 38, y0 - y * sy);
        }
        if (minY <= 0 && maxY >= 0) {
          line(
            [
              [minX, 0],
              [maxX, 0],
            ],
            'rgb(65 47 36 / 55%)',
            1,
          );
        }
        if (minX <= 0 && maxX >= 0) {
          line(
            [
              [0, minY],
              [0, maxY],
            ],
            'rgb(65 47 36 / 55%)',
            1,
          );
        }
      }
      if (map) {
        const accent = styles.getPropertyValue('--color-text-accent').trim() || '#EC4201';
        points.forEach((point, index) => {
          if (reference[index]) line([reference[index], point], accent, 1);
        });
      }
      context.save();
      context.beginPath();
      context.rect(x0 + minX * sx, y0 - maxY * sy, (maxX - minX) * sx, (maxY - minY) * sy);
      context.clip();
      line(points, color, map ? 3 : 2);
      line(reference, 'rgb(38 32 29 / 86%)', map ? 1.3 : 1.4, [4, 4]);
      context.restore();
      if (!map) {
        context.setLineDash([]);
        for (const [data, fill] of [
          [points, color],
          [reference, 'rgb(38 32 29 / 86%)'],
        ]) {
          context.fillStyle = fill;
          for (const [x, y] of data) {
            if (y >= minY && y <= maxY) continue;
            const edge = y > maxY ? y0 - maxY * sy : y0 - minY * sy;
            const direction = y > maxY ? 1 : -1;
            const px = x0 + x * sx;
            context.beginPath();
            context.moveTo(px, edge - direction * 7);
            context.lineTo(px - 4, edge - direction);
            context.lineTo(px + 4, edge - direction);
            context.closePath();
            context.fill();
          }
        }
      }
      if (!map && cursor >= 0) {
        const time = reference[cursor][0];
        line(
          [
            [time, minY],
            [time, maxY],
          ],
          styles.getPropertyValue('--color-text-accent').trim(),
          1,
        );
      }
      if (map) {
        context.setLineDash([]);
        for (const t of samples ?? []) {
          const [x, y] = points[t];
          context.beginPath();
          context.arc(x0 + x * sx, y0 - y * sy, 4, 0, Math.PI * 2);
          context.fillStyle = styles.getPropertyValue('--color-background-surface').trim();
          context.fill();
          context.strokeStyle = color;
          context.lineWidth = 2;
          context.stroke();
        }
        for (const [path, fill] of [
          [reference, 'rgb(38 32 29)'],
          [points, color],
        ]) {
          const [x, y] = path.at(cursor);
          context.beginPath();
          context.arc(x0 + x * sx, y0 - y * sy, cursor < 0 ? 3.2 : 5, 0, Math.PI * 2);
          context.fillStyle = fill;
          context.fill();
          context.setLineDash([]);
          context.strokeStyle = 'white';
          context.lineWidth = 0.9;
          context.stroke();
        }
      }
    }

    function measure() {
      ({ width, height } = element.getBoundingClientRect());
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      paint(drawn);
    }

    function project() {
      const left = map ? 40 : 43;
      const bottom = map ? 35 : 7;
      sx = (width - left - 7) / (maxX - minX);
      sy = (height - bottom - 7) / (maxY - minY);
      x0 = (left + width - 7 - (maxX + minX) * sx) / 2;
      y0 = (7 + height - bottom + (maxY + minY) * sy) / 2;
    }

    function update(points, limits) {
      [minX, minY, maxX, maxY] = limits;
      drawn = points;
      visible.current = { bounds: limits, points };
      paint(points);
    }

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    drawProgress.current = (value, index) => {
      cursor = index;
      if (!from || value === 1) {
        update(fitted, bounds);
        return;
      }
      const limits = bounds.map(
        (limit, i) => previous.bounds[i] + (limit - previous.bounds[i]) * value,
      );
      update(mixPoints(from, fitted, value), limits);
    };
    return () => {
      drawProgress.current = null;
      observer.disconnect();
    };
  }, [bounds, fitted, map, reference, samples]);

  useLayoutEffect(() => {
    drawProgress.current?.(progress, frame);
  }, [bounds, fitted, frame, map, progress, reference, samples]);

  return <canvas className="fit-plot" ref={canvas} role="img" aria-label={label} />;
}
