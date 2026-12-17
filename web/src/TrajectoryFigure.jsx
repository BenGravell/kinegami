import FitScene from './FitScene.jsx';
import plotBounds from './plotBounds.js';
import { useEffect, useMemo, useState } from 'react';
import { Slider } from '@astryxdesign/core/Slider';
import {
  compareActionModels,
  inferControls,
  replaySamples,
  samplePairs,
} from './actionComparison.js';
import { defaultErrors, distributions } from './trajectoryErrors.js';
import useLagomDrive from './useLagomDrive.js';
import { now } from './storyClock.js';

function trajectory({ drive, bank, sample_rate: rate }, id) {
  const {
    referencePath,
    models: [cubic],
  } = compareActionModels(drive, bank, rate, [3]);
  const model = {
    representations: {
      ...samplePairs(referencePath, 5),
      key: 'positions',
      payload: '5 positions',
    },
    xyPolynomial: {
      path: cubic.xyPath,
      key: 'xyPolynomial',
      payload: '8 free coefficients',
    },
    actionSamples: {
      ...replaySamples(drive, rate, 4),
      key: 'sampled',
      payload: '4 action pairs',
    },
    maneuver: {
      path: cubic.path,
      actions: cubic.fitted,
      key: 'polynomial',
      payload: '8 coefficients',
    },
  }[id];
  const controls = model.actions ?? inferControls(model.path, rate);
  const actionPlots = ['Acceleration (m/s²)', 'Curvature (m⁻¹)'].map((title, channel) => {
    const reference = drive.actions.map((pair, t) => [t / rate, pair[channel]]);
    // Repeat the value on both ends of a held interval to draw a step.
    const fitted =
      model.key === 'sampled'
        ? controls.flatMap((pair, t) => [
            [t / rate, pair[channel]],
            [(t + 1) / rate, pair[channel]],
          ])
        : controls.map((pair, t) => [(t + (model.actions ? 0 : 1)) / rate, pair[channel]]);
    return { title, reference, fitted, bounds: plotBounds([reference, fitted], true) };
  });
  return {
    ...model,
    referencePath,
    actionPlots,
    pathBounds: plotBounds([referencePath, model.path]),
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
  const frame = selected ?? (autoplay ? 0 : Math.round(end / 3));
  useEffect(() => {
    if (!autoplay || !end) return;
    return startPhaseProgress('Representing motion', scene.duration, now(), (progress) => {
      setFrame(Math.round(progress * end));
      if (progress === 1) onAdvance();
    });
  }, [autoplay, end, scene.duration, startPhaseProgress, onAdvance]);

  if (error) return <p role="alert">{error}</p>;
  if (!comparison) return <p role="status">Loading recorded drive…</p>;
  const { referencePath, path, times, payload, key, actionPlots, pathBounds } = comparison;
  const rate = report.sample_rate;
  const gap = Math.hypot(...path[frame].map((v, i) => v - referencePath[frame][i]));
  return (
    <FitScene
      id={scene.id}
      label={scene.model}
      referenceLabel="Example drive"
      actionPlots={actionPlots}
      referencePath={referencePath}
      path={path}
      pathBounds={pathBounds}
      seconds={end / rate}
      frame={frame}
      samples={times}
      metricLabel={payload}
      metric="32 bytes"
      error={defaultErrors[key]}
      counts={distributions[key]}
      histogramMax={Math.max(...Object.values(distributions).flat())}
      readout={
        <output>
          Time {(frame / rate).toFixed(1)} s · Example gap {(gap * 100).toFixed(2)} cm
        </output>
      }
    >
      <Slider
        label="Time in seconds"
        isLabelHidden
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
    </FitScene>
  );
}
