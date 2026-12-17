import { useEffect, useMemo, useState } from 'react';
import { Slider } from '@astryxdesign/core/Slider';
import { compareActionModels, samplePairs, meanGap } from './actionComparison.js';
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
  const xyPolynomial = scene.id === 'xyPolynomial';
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
    models: [{ path: actionPath, xyPath }],
  } = comparison;
  const rate = report.sample_rate;
  const { knots, path } = samplePairs(referencePath, 4);
  const estimate = maneuver ? actionPath : xyPolynomial ? xyPath : path;
  const color = maneuver
    ? 'var(--color-story-action)'
    : xyPolynomial
      ? 'var(--color-fit-linear)'
      : 'var(--color-text-primary)';
  const project = ([x, y]) => [38 + x * 7, 255 - y * 95];
  const [x, y] = project(referencePath[frame]);
  const [cx, cy] = project(estimate[frame]);
  const gap = Math.hypot(...estimate[frame].map((v, i) => v - referencePath[frame][i]));
  const label = maneuver ? 'Cubic actions' : xyPolynomial ? 'XY polynomials' : 'XY samples';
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
        {[0, 0.5, 1, 1.5, 2].map((n) => (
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
          !xyPolynomial &&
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
          {maneuver || xyPolynomial ? '8 coefficients' : '4 positions'} · {maneuver ? 48 : 32} bytes
          · Mean error {(meanGap(referencePath, estimate) * 100).toFixed(2)} cm
        </p>
      </figcaption>
      <output>
        Time {(frame / rate).toFixed(1)} s · Gap {(gap * 100).toFixed(2)} cm
      </output>
      <Slider
        label="Time in seconds"
        min={0}
        max={end}
        step={1}
        value={frame}
        valueDisplay="none"
        formatValue={(value) => `${(value / rate).toFixed(1)} s`}
        onChange={(value) => {
          onExplore();
          setFrame(value);
        }}
      />
    </figure>
  );
}
