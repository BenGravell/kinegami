import { Slider } from '@astryxdesign/core/Slider';
import { useEffect, useState } from 'react';
import { interpolateCurvature, mengerCurvature } from './mengerCurvature.js';
import { rollout } from './rollout.js';
import { now, requestFrame, cancelFrame } from './storyClock.js';

const duration = 6;
const rate = 120;
const last = duration * rate;
const intervals = [2, 1, 0.5, 0.2, 0.1];
const accelerationAt = (t) => -1.6 + 0.5 * t;
const curvatureAt = (t) => 0.32 * (t / duration) * (1 - t / duration);

const path = rollout(
  last + 1,
  (step) => {
    const t = (step + 0.5) / rate;
    return [accelerationAt(t), curvatureAt(t)];
  },
  7,
  rate,
).points;

function Payload({ title, count, children }) {
  return (
    <section>
      <h3>
        {title} · {count * 4} bytes
      </h3>
      <p>{children}</p>
      <section className="payload-squares" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <i key={i} />
        ))}
      </section>
    </section>
  );
}

const scale = Math.min(
  280 / Math.max(...path.map(([x]) => x)),
  164 / Math.max(...path.map(([, y]) => y)),
);
const project = ([x, y]) => [16 + x * scale, 180 - y * scale];
const curve = path.map((p) => project(p).join(',')).join(' ');

function Comparison({ interval }) {
  const stride = Math.round(interval * rate);
  const samples = path.filter((_, i) => i % stride === 0);
  const gap = Math.max(
    ...path.map(([x, y], i) => {
      const j = Math.min(Math.floor(i / stride), samples.length - 2);
      const f = i / stride - j;
      const [ax, ay] = samples[j];
      const [bx, by] = samples[j + 1];
      return Math.hypot(x - ax - f * (bx - ax), y - ay - f * (by - ay));
    }),
  );
  const estimates = samples.slice(1, -1).map((point, i) => ({
    time: (i + 1) * interval,
    curvature: mengerCurvature(samples[i], point, samples[i + 2]),
  }));
  const maxError = Math.max(
    ...path.map((_, i) =>
      Math.abs(interpolateCurvature(estimates, i / rate) - curvatureAt(i / rate)),
    ),
  );
  return (
    <>
      <section className="payload-comparison">
        <Payload title="Positions" count={samples.length * 2}>
          {samples.length} pairs of x and y
        </Payload>
        <Payload title="Polynomials" count={9}>
          4 state values + 5 coefficients
        </Payload>
      </section>
      <p>Each square stores one 32-bit number (4 bytes). Both use the same clock.</p>
      <section className="sample-plots">
        <section>
          <h3>Path over six seconds</h3>
          <svg
            viewBox="0 0 312 196"
            role="img"
            aria-label="The smooth turn and straight segments joining the sampled positions"
          >
            <polyline points={curve} className="action-chart-polynomial" />
            <polyline
              points={samples.map((p) => project(p).join(',')).join(' ')}
              className="action-chart-discrete"
            />
            {samples.map((p, i) => (
              <circle
                key={i}
                cx={project(p)[0]}
                cy={project(p)[1]}
                r={interval < 0.5 ? 1.7 : 3}
                className="action-chart-point"
              />
            ))}
          </svg>
          <p>
            Joining the dots with straight lines misses the car’s position by up to{' '}
            <strong>{gap >= 1 ? gap.toFixed(2) + ' m' : (gap * 100).toPrecision(2) + ' cm'}</strong>
            .
          </p>
        </section>
        <CurvatureChart estimates={estimates} maxError={maxError} />
      </section>
      <details>
        <summary>How are the errors measured?</summary>
        <p>
          We use the polynomial drive as the reference and compare at 120 Hz. Between positions we
          assume constant velocity. For curvature we fit a circle through each triple of positions,
          interpolate the estimates linearly and extrapolate at both ends.
        </p>
      </details>
    </>
  );
}

function CurvatureChart({ estimates, maxError }) {
  const left = 44;
  const right = 304;
  const top = 14;
  const bottom = 169;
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
        viewBox="0 0 312 196"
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
        <text x={left} y="190">
          0 s
        </text>
        <text x={right} y="190" textAnchor="end">
          6 s
        </text>
        <text x="14" y="85" transform="rotate(-90 14 85)" textAnchor="middle">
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
        <span>From positions · max error ≈ {maxError.toPrecision(2)} 1/m</span>
      </p>
    </section>
  );
}

export default function SamplingFigure({
  scene,
  autoplay,
  onAdvance,
  onExplore,
  startPhaseProgress,
}) {
  const [sampleIndex, setSampleIndex] = useState(0);
  useEffect(() => {
    if (!autoplay) return;
    const start = now();
    const stop = startPhaseProgress('Representing motion', scene.duration, start);
    let frame = requestFrame(tick);
    function tick(stamp) {
      const age = stamp - start;
      setSampleIndex(Math.min(intervals.length - 1, Math.floor(age / 1500)));
      if (age < scene.duration) frame = requestFrame(tick);
      else onAdvance();
    }
    return () => {
      cancelFrame(frame);
      stop();
    };
  }, [autoplay, onAdvance, scene, startPhaseProgress]);
  return (
    <figure className="action-turn turn-panel sampling-figure">
      <Slider
        label="Sample every"
        min={0}
        max={intervals.length - 1}
        step={1}
        value={sampleIndex}
        formatValue={(v) => intervals[v] + ' s'}
        onChange={(v) => {
          onExplore();
          setSampleIndex(v);
        }}
      />
      <Comparison interval={intervals[sampleIndex]} />
    </figure>
  );
}
