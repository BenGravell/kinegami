import FitPlot from './FitPlot.jsx';
import plotBounds from './plotBounds.js';
import { useEffect, useMemo, useState } from 'react';
import { Slider } from '@astryxdesign/core/Slider';
import { compareActionModels, replaySamples, samplePairs, meanGap } from './actionComparison.js';
import useLagomDrive from './useLagomDrive.js';
import { now } from './storyClock.js';

function trajectory(report, id) {
  const {
    referencePath,
    models: [{ path: actionPath, xyPath }],
  } = compareActionModels(report.drive, report.bank, report.sample_rate, [3]);
  const rate = report.sample_rate;
  const {
    path: estimate,
    times,
    label,
    payload,
  } = {
    representations: {
      ...samplePairs(referencePath, 4),
      label: 'XY samples',
      payload: '4 positions · 32 bytes',
    },
    xyPolynomial: {
      path: xyPath,
      label: 'XY polynomials',
      payload: '8 coefficients · 32 bytes',
    },
    actionSamples: {
      ...replaySamples(report.drive, rate, 4),
      label: 'Action samples',
      payload: '4 action pairs · 48 bytes',
    },
    maneuver: {
      path: actionPath,
      label: 'Cubic actions',
      payload: '8 coefficients · 48 bytes',
    },
  }[id];
  return {
    referencePath,
    estimate,
    times,
    label,
    payload,
    bounds: plotBounds([referencePath, estimate]),
  };
}

export default function TrajectoryFigure({
  scene,
  autoplay,
  onAdvance,
  onExplore,
  startPhaseProgress,
}) {
  const { report, error } = useLagomDrive();
  const comparison = useMemo(() => report && trajectory(report, scene.id), [report, scene.id]);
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
  const { referencePath, estimate, times, label, payload, bounds } = comparison;
  const rate = report.sample_rate;
  const gap = Math.hypot(...estimate[frame].map((v, i) => v - referencePath[frame][i]));
  return (
    <figure className="action-turn trajectory-demo">
      <FitPlot
        map
        reference={referencePath}
        fitted={estimate}
        bounds={bounds}
        frame={frame}
        samples={times}
        label={`Five-second drive with independently scaled axes. Dashed is the recorded drive, solid is the path from ${label}. Orange lines show the gap at each frame.`}
      />
      <figcaption>
        <ul className="fit-legend" aria-label="Plot legend">
          <li>
            <i className="fit-key fit-key-reference" />
            Recorded drive
          </li>
          <li>
            <i className="fit-key fit-key-model" />
            {label}
          </li>
        </ul>
        <p>
          {payload} · Mean error {(meanGap(referencePath, estimate) * 100).toFixed(2)} cm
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
