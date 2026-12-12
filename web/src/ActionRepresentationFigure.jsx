import { Button } from '@astryxdesign/core/Button';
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

function drive(factor) {
  return rollout(
    last + 1,
    (step) => {
      const t = (step + 0.5) / rate;
      return [accelerationAt(t), factor * curvatureAt(t)];
    },
    7,
    rate,
  );
}
const original = drive(1);
const gentle = drive(0.5);
const path = original.points;
// A smooth lateral excursion vanishes, with zero slope, at both recorded endpoints.
const alternative = path.map(([x, y], i) => {
  const t = i / rate;
  const offset = t > 2 && t < 4 ? (2 + t - 3) * Math.sin((Math.PI * (t - 2)) / 2) ** 2 : 0;
  return [x - offset, y + offset];
});
const all = [...path, ...gentle.points, ...alternative];
const xmax = Math.max(...all.map(([x]) => x));
const ymax = Math.max(...all.map(([, y]) => y));
const scale = Math.min(524 / xmax, 224 / ymax);
const project = ([x, y]) => [48 + x * scale, 260 - y * scale];
function line(points) {
  return points.map((point, i) => (i ? 'L' : 'M') + point.join(' ')).join(' ');
}
const routes = new Map(
  [path, gentle.points, alternative].map((points) => [
    points,
    line(points.filter((_, i) => i % 6 === 0).map(project)),
  ]),
);

function Car({ points, index, ghost }) {
  const [x, y] = project(points[index]);
  const a = points[Math.max(0, index - 1)];
  const b = points[Math.min(last, index + 1)];
  const angle = (Math.atan2(a[1] - b[1], b[0] - a[0]) * 180) / Math.PI;
  return (
    <g
      transform={`translate(${x} ${y}) rotate(${angle})`}
      className={ghost ? 'turn-car ghost' : 'turn-car'}
    >
      <rect x="-11" y="-6" width="22" height="12" rx="4" />
      <path d="M3 -4 L6 -3 L6 3 L3 4 Z" />
    </g>
  );
}

function Road({ samplesOnly, revealed, edited, time, interval, showCar }) {
  const points = edited ? gentle.points : path;
  const index = Math.round(time * rate);
  const ahead = [];
  if (showCar && !samplesOnly) {
    const p = points[index];
    const a = points[Math.max(0, index - 1)],
      b = points[Math.min(last, index + 1)];
    const heading = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const k = curvatureAt(time) * (edited ? 0.5 : 1);
    for (let i = 0; i <= 12; i++) {
      const d = i * 0.25;
      const dx = k ? Math.sin(k * d) / k : d;
      const dy = k ? (1 - Math.cos(k * d)) / k : 0;
      ahead.push(
        project([
          p[0] + dx * Math.cos(heading) - dy * Math.sin(heading),
          p[1] + dx * Math.sin(heading) + dy * Math.cos(heading),
        ]),
      );
    }
  }
  return (
    <svg
      className="turn-road"
      viewBox="0 0 640 300"
      role="img"
      aria-label={
        samplesOnly
          ? revealed
            ? 'Two smooth paths through four timed positions, with different car poses at three seconds.'
            : 'Four recorded positions at zero, two, four and six seconds.'
          : edited
            ? 'Gentler turn overlaid on the original turn. Dots mark equal time intervals.'
            : 'The original six-second turn with dots at equal time intervals.'
      }
    >
      {(!samplesOnly || revealed) && (
        <>
          {edited && <path className="turn-reference" d={routes.get(path)} />}
          <path className="turn-line" d={routes.get(points)} />
          {samplesOnly && <path className="turn-reference" d={routes.get(alternative)} />}
        </>
      )}
      {points.map((point, i) => {
        if (i % Math.round(rate * interval)) return null;
        const [x, y] = project(point);
        return (
          <g key={i}>
            <circle cx={x} cy={y} r={interval < 0.5 ? 2.4 : 4} />
            {i % (rate * 2) === 0 && (
              <text x={x} y={y + 23} textAnchor="middle">
                {i / rate} s
              </text>
            )}
          </g>
        );
      })}
      {showCar && (
        <>
          <path className="turn-lookahead" d={line(ahead)} />
          <Car points={points} index={index} />
        </>
      )}
      {samplesOnly && revealed && <Car points={alternative} index={index} ghost />}
    </svg>
  );
}

function Profile({ label, unit, valueAt, min, max, time, factor = 1 }) {
  const xy = (t) => [6 + t * 38, 42 - (36 * (factor * valueAt(t) - min)) / (max - min)];
  const cursor = xy(time);
  return (
    <section className="turn-profile">
      <p>
        <strong>{label}</strong> · {(factor * valueAt(time)).toFixed(2)} {unit}
      </p>
      <svg
        viewBox="0 0 240 52"
        role="img"
        aria-label={`${label} over six seconds, cursor at ${time.toFixed(1)} seconds`}
      >
        <path
          className="action-chart-axis"
          d={`M6 ${xy(0)[1] + (factor * valueAt(0) * 36) / (max - min)} h228`}
        />
        <path className="turn-line" d={line(Array.from({ length: 61 }, (_, i) => xy(i / 10)))} />
        <path className="turn-reference" d={`M${cursor[0]} 3 v44`} />
        <circle cx={cursor[0]} cy={cursor[1]} r="3.5" />
      </svg>
    </section>
  );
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

function EstimateDetail({ interval }) {
  const samples = path.filter((_, i) => i % Math.round(interval * rate) === 0);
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
    <details>
      <summary>How do we estimate curvature from samples?</summary>
      <CurvatureChart estimates={estimates} maxError={maxError} />
      <p>
        Each estimate uses three consecutive positions. We interpolate between estimates and
        extrapolate at the ends.
      </p>
    </details>
  );
}

export default function ActionRepresentationFigure({
  scene,
  autoplay,
  onAdvance,
  onExplore,
  startPhaseProgress,
}) {
  const samplesOnly = scene.id === 'samples';
  const actions = scene.id === 'actions';
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [elapsed, setElapsed] = useState(0);
  const [manualReveal, setManualReveal] = useState(false);
  const [manualEdit, setManualEdit] = useState(false);
  const [manualTime, setManualTime] = useState(3);
  const [sampleIndex, setSampleIndex] = useState(0);
  const [replayStart, setReplayStart] = useState(null);
  useEffect(() => {
    if (replayStart === null || autoplay) return;
    let frame = requestFrame(tick);
    function tick(stamp) {
      const t = Math.min(duration, (stamp - replayStart) / 1000);
      setManualTime(t);
      if (t < duration) frame = requestFrame(tick);
    }
    return () => cancelFrame(frame);
  }, [replayStart, autoplay]);
  useEffect(() => {
    if (!autoplay) return;
    const start = now();
    const stop = startPhaseProgress('Representing motion', scene.duration, start);
    let frame = requestFrame(tick);
    function tick(stamp) {
      const age = Math.min(scene.duration, stamp - start);
      setElapsed(scene.id === 'actions' ? age : Math.floor(age / 100) * 100);
      if (age < scene.duration) frame = requestFrame(tick);
      else onAdvance();
    }
    return () => {
      cancelFrame(frame);
      stop();
    };
  }, [autoplay, onAdvance, scene, startPhaseProgress]);
  const running = autoplay;
  const revealed = running ? elapsed >= 1800 : manualReveal;
  const edited = running ? actions && elapsed >= 7200 : manualEdit;
  const time = actions
    ? running
      ? Math.min(6, (edited ? elapsed - 7200 : elapsed) / 1000)
      : manualTime
    : 3;
  const step = running ? Math.min(4, Math.floor(elapsed / 1500)) : sampleIndex;
  const interval = samplesOnly ? 2 : actions ? 0.5 : intervals[step];
  const count = 1 + Math.round(duration / interval);
  return (
    <figure className="action-turn">
      <Road
        samplesOnly={samplesOnly}
        revealed={revealed}
        edited={edited}
        time={time}
        interval={interval}
        showCar={actions || (samplesOnly && revealed)}
      />
      <section className="turn-panel">
        {samplesOnly ? (
          <>
            <Button
              label={revealed ? 'Show only recorded positions' : 'Reveal two possible paths'}
              onClick={() => {
                onExplore();
                setManualReveal(!revealed);
              }}
            />
            <p>
              {revealed
                ? 'Both motions agree with every recorded position. The cars show two possible poses at 3 s.'
                : 'Each dot gives the car’s x and y at the marked time.'}
            </p>
          </>
        ) : actions ? (
          <>
            <section className="turn-profiles">
              <Profile
                label="Acceleration"
                unit="m/s²"
                valueAt={accelerationAt}
                min={-1.6}
                max={1.6}
                time={time}
              />
              <Profile
                label="Curvature"
                unit="1/m"
                valueAt={curvatureAt}
                min={0}
                max={0.08}
                time={time}
                factor={edited ? 0.5 : 1}
              />
            </section>
            <section className="action-turn-controls">
              <Slider
                label="Time"
                min={0}
                max={6}
                step={0.05}
                value={time}
                formatValue={(v) => v.toFixed(1) + ' s'}
                onChange={(v) => {
                  onExplore();
                  setManualEdit(edited);
                  setReplayStart(null);
                  setManualTime(v);
                }}
              />
              <Button
                label={edited ? 'Restore original turn' : 'Make the turn gentler'}
                onClick={() => {
                  onExplore();
                  setManualTime(reduced ? time : 0);
                  setReplayStart(reduced ? null : now());
                  setManualEdit(!edited);
                }}
              />
            </section>
            <p>
              {edited
                ? 'Half the curvature. Same speed at every instant, same distance in six seconds. The dashed trace shows the original turn.'
                : 'Dots mark half-seconds. They bunch up as the car slows. The short arc ahead of the car shows how tightly it turns.'}
            </p>
          </>
        ) : (
          <>
            <Slider
              label="Sample every"
              min={0}
              max={4}
              step={1}
              value={step}
              formatValue={(v) => intervals[v] + ' s'}
              onChange={(v) => {
                onExplore();
                setSampleIndex(v);
              }}
            />
            <section className="turn-counts" aria-live="polite">
              <p>
                Sampled positions<strong>{count * 2} numbers</strong>
                {count} positions × 2 coordinates
              </p>
              <p>
                Polynomial actions<strong>9 numbers</strong>4 starting values + 5 coefficients
              </p>
            </section>
            <p>
              At {interval} s spacing, the same five coefficients generate every dot. Both
              representations use a shared clock.
            </p>
            <EstimateDetail interval={interval} />
          </>
        )}
      </section>
    </figure>
  );
}
