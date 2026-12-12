import { Slider } from '@astryxdesign/core/Slider';
import { useLayoutEffect, useRef, useState } from 'react';
import { cartesianViewport, plotPoint } from './cartesianPlot.js';
import { interpolateCurvature, mengerCurvature } from './mengerCurvature.js';
import { rollout } from './rollout.js';

const duration = 6;
const rate = 120;
const intervals = [0.1, 0.2, 0.5, 1, 2];
const curvatureAt = (time) => 0.32 * (time / duration) * (1 - time / duration);
// Float32: x, y, heading, speed, two acceleration and three curvature coefficients.
const polynomialBytes = 9 * 4;
const width = 280;
const height = 160;
const { points: path } = rollout(
  duration * rate + 1,
  (step) => {
    const time = (step + 0.5) / rate;
    return [-1.6 + 0.5 * time, curvatureAt(time)];
  },
  7,
  rate,
);
const viewport = cartesianViewport({ min: path[0], max: path.at(-1) }, width, height, {
  heightFraction: 0.78,
});

function largestHeadingJump(samples) {
  let index = 1;
  let angle = 0;
  for (let i = 1; i < samples.length - 1; i++) {
    const [[ax, ay], [bx, by], [cx, cy]] = samples.slice(i - 1, i + 2);
    const dx = bx - ax;
    const dy = by - ay;
    const ex = cx - bx;
    const ey = cy - by;
    const turn = Math.abs(Math.atan2(dx * ey - dy * ex, dx * ex + dy * ey));
    if (turn > angle) {
      angle = turn;
      index = i;
    }
  }
  return { index, degrees: Math.round((angle * 180) / Math.PI) };
}

function TurnPlot({ samples, corner }) {
  const canvas = useRef(null);
  useLayoutEffect(() => {
    const element = canvas.current;
    const context = element.getContext('2d');
    if (!context) return;
    const style = getComputedStyle(element);
    const ink = style.getPropertyValue('--color-text-primary').trim();
    const accent = style.getPropertyValue('--color-story-action').trim();
    const paper = style.getPropertyValue('--color-background-surface').trim();
    const guide = style.getPropertyValue('--color-text-secondary').trim();
    const sampled = corner != null;

    function stroke(points, color, lineWidth, dash = []) {
      context.beginPath();
      for (const [x, y] of points) context.lineTo(...plotPoint(x, y, viewport));
      context.strokeStyle = color;
      context.lineWidth = lineWidth;
      context.setLineDash(dash);
      context.stroke();
    }

    context.setTransform(2, 0, 0, 2, 0, 0);
    context.clearRect(0, 0, width, height);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    if (sampled) stroke(path, guide, 1.25, [4, 5]);
    stroke(sampled ? samples : path, sampled ? ink : accent, 3);

    samples.forEach(([x, y], index) => {
      const [px, py] = plotPoint(x, y, viewport);
      context.beginPath();
      context.arc(px, py, 3.5, 0, 2 * Math.PI);
      context.fillStyle = paper;
      context.fill();
      context.strokeStyle = sampled ? ink : accent;
      context.lineWidth = 1.5;
      context.stroke();
      if (index === corner) {
        context.beginPath();
        context.arc(px, py, 10, 0, 2 * Math.PI);
        context.strokeStyle = accent;
        context.stroke();
      }
    });
  }, [samples, corner]);

  return <canvas ref={canvas} width={2 * width} height={2 * height} aria-hidden="true" />;
}

function CurvatureChart({ estimates, maxError }) {
  const left = 44;
  const right = 588;
  const top = 14;
  const bottom = 106;
  const x = (time) => left + (time / duration) * (right - left);
  const plottedEstimates = estimates.length
    ? [
        { time: 0, curvature: interpolateCurvature(estimates, 0) },
        ...estimates,
        { time: duration, curvature: interpolateCurvature(estimates, duration) },
      ]
    : [];
  const minimum = Math.min(0, ...plottedEstimates.map(({ curvature }) => curvature));
  const maximum = Math.max(0.1, ...plottedEstimates.map(({ curvature }) => curvature));
  const y = (curvature) => bottom - ((curvature - minimum) / (maximum - minimum)) * (bottom - top);
  const curve = Array.from({ length: 61 }, (_, i) => {
    const time = (duration * i) / 60;
    return `${i ? 'L' : 'M'} ${x(time)} ${y(curvatureAt(time))}`;
  }).join(' ');
  const estimatedCurve = plottedEstimates
    .map(({ time, curvature }, i) => `${i ? 'L' : 'M'} ${x(time)} ${y(curvature)}`)
    .join(' ');

  return (
    <section className="action-curvature" aria-label="Curvature over time">
      <h3>Curvature over time</h3>
      <svg
        viewBox="0 0 600 135"
        role="img"
        aria-label={`Polynomial curvature and interpolated Menger curvature estimated from triples of sampled positions. Approximate maximum error across the trajectory is ${maxError.toPrecision(2)} inverse metres.`}
      >
        <line x1={left} x2={right} y1={y(0)} y2={y(0)} className="action-chart-axis" />
        <line x1={left} x2={left} y1={top} y2={bottom} className="action-chart-axis" />
        <text x="4" y={top + 4}>
          {maximum.toFixed(2)}
        </text>
        <text x="16" y={y(0) + 4}>
          0
        </text>
        <text x={left} y="127">
          0 s
        </text>
        <text x={right} y="127" textAnchor="end">
          6 s
        </text>
        <text x="4" y="63" transform="rotate(-90 4 63)" textAnchor="middle">
          1/m
        </text>
        <path d={curve} className="action-chart-polynomial" />
        <path d={estimatedCurve} className="action-chart-discrete" />
        {estimates.map(({ time, curvature }) => (
          <circle key={time} cx={x(time)} cy={y(curvature)} r="3" className="action-chart-point" />
        ))}
      </svg>
      <p className="action-chart-legend">
        <span>Polynomial: smooth curvature</span>
        <span>Menger estimate · max error ≈ {maxError.toPrecision(2)} 1/m</span>
      </p>
    </section>
  );
}

function PayloadSquares({ count, variant }) {
  return (
    <span className={`payload-squares payload-squares-${variant}`} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}

export default function ActionRepresentationFigure() {
  const [interval, setInterval] = useState(2);
  const samples = path.filter((_, index) => index % (interval * rate) === 0);
  const { index, degrees } = largestHeadingJump(samples);
  const discreteBytes = samples.length * 2 * 4;
  const estimates = samples
    .slice(1, -1)
    .map((point, i) => ({
      time: (i + 1) * interval,
      curvature: mengerCurvature(samples[i], point, samples[i + 2]),
    }))
    .filter(({ curvature }) => curvature !== null);
  const maxError = Math.max(
    0,
    ...Array.from({ length: duration * rate + 1 }, (_, i) => {
      const time = i / rate;
      const estimate = interpolateCurvature(estimates, time);
      return estimate === null ? 0 : Math.abs(estimate - curvatureAt(time));
    }),
  );

  return (
    <figure className="action-turn" aria-labelledby="action-turn-title">
      <header>
        <h2 id="action-turn-title">One turn, two representations</h2>
        <p>Each dot marks the same place and time in both views.</p>
      </header>
      <section className="action-turn-controls">
        <section className="playback-slider">
          <Slider
            label="Sample every"
            min={0}
            max={intervals.length - 1}
            step={1}
            marks={intervals.map((_, index) => ({ value: index }))}
            value={intervals.indexOf(interval)}
            onChange={(index) => setInterval(intervals[index])}
            valueDisplay="none"
            formatValue={(index) => `${intervals[index]} s`}
          />
        </section>
        <output className="playback-time action-sample-value">{interval} s</output>
      </section>
      <section className="action-turn-plots" aria-label="Comparison">
        <section>
          <h3>Sampled positions</h3>
          <TurnPlot samples={samples} corner={index} />
          <p aria-live="polite">
            <strong>{degrees}° heading jump</strong> at the circled join
          </p>
        </section>
        <section>
          <h3>Polynomial actions</h3>
          <TurnPlot samples={samples} />
          <p>
            <strong>Continuous heading</strong> through the turn
          </p>
        </section>
      </section>
      <CurvatureChart estimates={estimates} maxError={maxError} />
      <figcaption className="action-payload" aria-live="polite">
        <strong>Data payload</strong> <span>Each square = 4 bytes</span>
        <section className="payload-comparison">
          <section>
            <p>
              <strong>Sampled · {discreteBytes} bytes</strong>
            </p>
            <PayloadSquares count={samples.length * 2} variant="sampled" />
          </section>
          <section>
            <p>
              <strong>Polynomial · {polynomialBytes} bytes</strong>
            </p>
            <PayloadSquares count={polynomialBytes / 4} variant="polynomial" />
          </section>
        </section>
        <p>
          32-bit floats, shared timing: x/y samples versus initial state and 5 coefficients. Menger
          estimates use three positions, linearly interpolated and extrapolated at the ends.
        </p>
      </figcaption>
    </figure>
  );
}
