import { useEffect, useMemo, useState } from 'react';
import { compareActionModels } from './actionComparison.js';
import useLagomDrive from './useLagomDrive.js';
import { now } from './storyClock.js';

export default function TrajectoryFigure({
  scene,
  autoplay,
  onAdvance,
  onExplore,
  startPhaseProgress,
}) {
  const { report, error } = useLagomDrive();
  const comparison = useMemo(
    () => report && compareActionModels(report.drive, report.bank, report.sample_rate, [3]),
    [report],
  );
  const end = report ? report.frames - 1 : 0;
  const [selected, setFrame] = useState(null);
  const frame = selected ?? (autoplay ? 0 : Math.round(end / 4));
  useEffect(() => {
    if (!autoplay || !end) return;
    return startPhaseProgress('Representing motion', scene.duration, now(), (progress) => {
      setFrame(Math.round(progress * end));
      if (progress === 1) onAdvance();
    });
  }, [autoplay, end, scene.duration, startPhaseProgress, onAdvance]);

  if (error) return <p role="alert">{error}</p>;
  if (!comparison) return <p role="status">Loading recorded drive…</p>;
  const {
    referencePath,
    models: [{ path: points, fitted }],
  } = comparison;
  const rate = report.sample_rate;
  const interval = end / 2;
  const samples = [referencePath[0], referencePath[interval], referencePath[end]];
  const [acceleration, curvature] = fitted[frame];
  const project = ([x, y]) => [38 + x * 7, 255 - y * 95];
  const curve = points.map(project).join(' ');
  const chords = samples.map(project).join(' ');
  const segment = frame < interval ? 0 : 1;
  const fraction = frame / interval - segment;
  const position = samples[segment].map((v, i) => v + fraction * (samples[segment + 1][i] - v));
  const [x, y] = project(position);
  const [cx, cy] = project(points[frame]);
  const gap = Math.hypot(position[0] - points[frame][0], position[1] - points[frame][1]);
  return (
    <figure className="action-turn trajectory-demo">
      <svg
        viewBox="0 0 370 320"
        role="img"
        aria-label="Finding Lagom drive with independently scaled axes. Dashed lines connect three XY samples. The solid line follows the fitted cubic actions."
      >
        {[0, 10, 20, 30, 40].map((n) => (
          <path key={n} stroke="var(--color-border)" d={`M${38 + 7 * n} 30V265`} />
        ))}
        {[0, 0.5, 1, 1.5, 2].map((n) => (
          <g key={n}>
            <path stroke="var(--color-border)" d={`M38 ${255 - 95 * n}H353`} />
            <text x="31" y={261 - 95 * n} textAnchor="end">
              {n}
            </text>
          </g>
        ))}
        <text x="38" y="21">
          y (m)
        </text>
        <text x="353" y="286" textAnchor="end">
          x (m)
        </text>
        <polyline
          points={chords}
          stroke="currentColor"
          strokeDasharray="6 5"
          strokeWidth="2.5"
          fill="none"
        />
        <polyline points={curve} stroke="var(--color-story-action)" strokeWidth="4" fill="none" />
        {samples.map((pair, i) => {
          const [sx, sy] = project(pair);
          return (
            <g key={i}>
              <circle
                cx={sx}
                cy={sy}
                r="5"
                stroke="currentColor"
                strokeWidth="2"
                fill="var(--color-background-surface)"
              />
              <text
                x={i === 0 ? sx : sx - 10}
                y={i === 0 ? sy + 31 : sy - 21}
                textAnchor={i === 0 ? 'start' : 'end'}
              >
                ({pair.map((v) => v.toFixed(1)).join(', ')})
              </text>
            </g>
          );
        })}
        <rect x={x - 6} y={y - 6} width="12" height="12" />
        <circle
          cx={cx}
          cy={cy}
          r="7"
          fill="var(--color-story-action)"
          stroke="var(--color-background-surface)"
          strokeWidth="2"
        />
      </svg>
      <figcaption>
        <strong>■ XY positions (m)</strong>
        <strong>● Cubic actions</strong>
        <p>Acceleration a(t) = {acceleration.toFixed(3)} m/s²</p>
        <p>Curvature κ(t) = {curvature.toFixed(4)} m⁻¹</p>
      </figcaption>
      <output>
        Time {(frame / rate).toFixed(2)} s · Gap {gap.toFixed(2)} m
      </output>
      <input
        type="range"
        min="0"
        max={end / rate}
        step={1 / rate}
        value={frame / rate}
        aria-label="Time in seconds"
        onChange={(event) => {
          onExplore();
          setFrame(Math.round(event.target.valueAsNumber * rate));
        }}
      />
    </figure>
  );
}
