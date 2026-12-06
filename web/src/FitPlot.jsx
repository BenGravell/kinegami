import { useLayoutEffect, useRef } from 'react';

function mixPoints(from, to, elapsed) {
  return to.map(([x, y], i) => {
    const progress = Math.min(1, Math.max(0, (elapsed - (220 * i) / to.length) / 620));
    const eased = 1 - (1 - progress) ** 3;
    return [from[i][0] + (x - from[i][0]) * eased, from[i][1] + (y - from[i][1]) * eased];
  });
}

export default function FitPlot({ reference, fitted, bounds, map = false, label }) {
  const canvas = useRef(null);
  const visible = useRef(null);

  useLayoutEffect(() => {
    const element = canvas.current;
    const context = element.getContext('2d');
    const { color } = getComputedStyle(element);
    const styles = getComputedStyle(element);
    const [minX, minY, maxX, maxY] = bounds;
    const previous = visible.current;
    const from =
      previous?.bounds === bounds && previous.points.length === fitted.length
        ? previous.points
        : null;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame;
    let width, height, sx, sy, x0, y0;
    let drawn = reduced ? fitted : (from ?? fitted.slice(0, 1));

    function paint(points) {
      if (!width || !height) return;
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
        context.font = `${styles.getPropertyValue('--font-size-sm').trim() || '12px'} ${styles.fontFamily}`;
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
          context.fillText(String(Number(y.toPrecision(6))), 35, y0 - y * sy);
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
          const y = minY + ((maxY - minY) * i) / 5;
          line(
            [
              [x, minY],
              [x, maxY],
            ],
            'rgb(65 47 36 / 13%)',
            1,
          );
          line(
            [
              [minX, y],
              [maxX, y],
            ],
            'rgb(65 47 36 / 13%)',
            1,
          );
        }
        const range = maxY - minY;
        const magnitude = 10 ** Math.floor(Math.log10(range / 4));
        const step = [1, 2, 5, 10].find((n) => n * magnitude >= range / 4) * magnitude;
        context.font = `12px ${styles.fontFamily}`;
        context.fillStyle = styles.getPropertyValue('--color-text-secondary').trim() || color;
        context.textAlign = 'right';
        context.textBaseline = 'middle';
        for (let i = Math.ceil(minY / step); i * step <= maxY; i++) {
          const y = i * step;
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
      line(points, color, map ? 3 : 2);
      line(reference, 'rgb(38 32 29 / 86%)', map ? 1.3 : 1.4, [4, 4]);
      if (map) {
        for (const [path, fill] of [
          [reference, 'rgb(38 32 29)'],
          [points, color],
        ]) {
          const [x, y] = path.at(-1);
          context.beginPath();
          context.arc(x0 + x * sx, y0 - y * sy, 3.2, 0, Math.PI * 2);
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
      const left = map ? 40 : 43;
      const bottom = map ? 35 : 7;
      sx = (width - left - 7) / (maxX - minX);
      sy = (height - bottom - 7) / (maxY - minY);
      if (map) {
        sx = Math.min(sx, sy / 8);
        sy = 8 * sx;
      }
      x0 = (left + width - 7 - (maxX + minX) * sx) / 2;
      y0 = (7 + height - bottom + (maxY + minY) * sy) / 2;
      paint(drawn);
    }

    function update(points) {
      drawn = points;
      visible.current = { bounds, points };
      paint(points);
    }

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (reduced || from === fitted) update(fitted);
    else {
      const start = performance.now();
      function tick(now) {
        const elapsed = Math.max(0, now - start);
        if (elapsed >= 840) update(fitted);
        else if (from) update(mixPoints(from, fitted, elapsed));
        else update(fitted.slice(0, 1 + Math.floor((elapsed / 840) * fitted.length)));
        if (elapsed < 840) frame = requestAnimationFrame(tick);
      }
      frame = requestAnimationFrame(tick);
    }
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [bounds, fitted, map, reference]);

  return <canvas className="fit-plot" ref={canvas} role="img" aria-label={label} />;
}
