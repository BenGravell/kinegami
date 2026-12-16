import { useEffect, useMemo, useState } from 'react';
import { compareActionModels, samplePairs, meanGap, rolloutActions } from './actionComparison.js';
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
  const maneuver = scene.id === 'maneuver';
  const spline = scene.id === 'splines';
  const [offset, setOffset] = useState(0);
  const [selected, setFrame] = useState(null);
  const frame = selected ?? (autoplay ? 0 : Math.round(end / 4));
  useEffect(() => {
    if (!autoplay || !end) return;
    return startPhaseProgress('Representing motion', scene.duration, now(), (progress) => {
      if (maneuver) setOffset(Math.round(5 * Math.sin(progress * 2 * Math.PI)));
      else setFrame(Math.round(progress * end));
      if (progress === 1) onAdvance();
    });
  }, [autoplay, maneuver, end, scene.duration, startPhaseProgress, onAdvance]);

  if (error) return <p role="alert">{error}</p>;
  if (!comparison) return <p role="status">Loading recorded drive…</p>;
  const {
    referencePath,
    models: [{ fitted }],
  } = comparison;
  const rate = report.sample_rate;
  const { knots, path } = samplePairs(referencePath, 4, spline);
  const estimate = maneuver
    ? rolloutActions(
        fitted.map(([a, k]) => [a, k + offset / 10000]),
        report.drive.speed,
        rate,
      )
    : path;
  const index = maneuver ? end : frame;
  const color = maneuver
    ? 'var(--color-story-action)'
    : spline
      ? 'var(--color-fit-linear)'
      : 'var(--color-text-primary)';
  const project = ([x, y]) => [38 + x * 7, 255 - y * (maneuver ? 74 : 95)];
  const [x, y] = project(referencePath[index]);
  const [cx, cy] = project(estimate[index]);
  const gap = Math.hypot(...estimate[index].map((v, i) => v - referencePath[index][i]));
  const label = maneuver ? 'Cubic actions' : spline ? 'XY splines' : 'XY samples';
  return (
    <figure className="action-turn trajectory-demo">
      <svg
        viewBox="0 0 370 300"
        role="img"
        aria-label={`Five-second drive and ${label} with an enlarged vertical scale`}
      >
        {[0, 10, 20, 30, 40].map((n) => (
          <g key={n}>
            <path stroke="var(--color-border)" d={`M${38 + 7 * n} 30V265`} />
            <text x={38 + 7 * n} y="285" textAnchor="middle">
              {n}
            </text>
          </g>
        ))}
        {(maneuver ? [0, 1, 2, 3] : [0, 0.5, 1, 1.5, 2]).map((n) => (
          <g key={n} transform={`translate(0 ${project([0, n])[1]})`}>
            <path stroke="var(--color-border)" d="M38 0H353" />
            <text x="31" y="6" textAnchor="end">
              {n}
            </text>
          </g>
        ))}
        <text x="38" y="21">
          y (m)
        </text>
        <text x="353" y="21" textAnchor="end">
          x (m)
        </text>
        <polyline
          points={referencePath.map(project).join(' ')}
          stroke="var(--color-border)"
          strokeWidth="6"
          fill="none"
        />
        <polyline
          points={estimate.map(project).join(' ')}
          stroke={color}
          strokeWidth="3"
          strokeDasharray={scene.id === 'representations' ? '6 4' : undefined}
          fill="none"
        />
        {!maneuver &&
          knots.map((pair, i) => {
            const [sx, sy] = project(pair);
            return (
              <circle
                key={i}
                cx={sx}
                cy={sy}
                r="5"
                stroke={color}
                strokeWidth="2"
                fill="var(--color-background-surface)"
              />
            );
          })}
        <path d={`M${x} ${y}L${cx} ${cy}`} stroke="currentColor" />
        <rect x={x - 5} y={y - 5} width="10" height="10" fill="var(--color-text-secondary)" />
        <circle cx={cx} cy={cy} r="6" fill={color} stroke="white" strokeWidth="2" />
      </svg>
      <figcaption>
        <strong>■ Recorded drive</strong>
        <strong style={{ color }}>● {label}</strong>
        <p>
          {maneuver
            ? `Curvature change ${offset > 0 ? '+' : ''}${(offset / 10000).toFixed(4)} m⁻¹`
            : `4 positions · 32 bytes · Mean error ${(meanGap(referencePath, path) * 100).toFixed(2)} cm`}
        </p>
      </figcaption>
      <output>
        {maneuver ? 'After 5 s' : `Time ${(frame / rate).toFixed(1)} s`} · Gap{' '}
        {(gap * 100).toFixed(2)} cm
      </output>
      {maneuver ? (
        <input
          type="range"
          min="-5"
          max="5"
          value={offset}
          aria-label="Curvature change"
          aria-valuetext={`${offset / 10000} per metre`}
          onChange={(event) => {
            onExplore();
            setOffset(event.target.valueAsNumber);
          }}
        />
      ) : (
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
      )}
    </figure>
  );
}
