import useFitTransition from './useFitTransition.js';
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
      terms: 5,
      unit: 'positions',
    },
    xyPolynomial: {
      path: cubic.xyPath,
      key: 'xyPolynomial',
      terms: 8,
      unit: 'free coefficients',
    },
    actionSamples: {
      ...replaySamples(drive, rate, 4),
      key: 'sampled',
      terms: 4,
      unit: 'action pairs',
    },
    maneuver: {
      path: cubic.path,
      actions: cubic.fitted,
      key: 'polynomial',
      terms: 8,
      unit: 'coefficients',
    },
  }[id];
  const controls = model.actions ?? inferControls(model.path, rate);
  const actionPlots = ['Acceleration (m/s²)', 'Curvature (m⁻¹)'].map((title, channel) => {
    const reference = drive.actions.map((pair, t) => [t / rate, pair[channel]]);
    // Two endpoints per interval keep every curve aligned during transitions.
    // Held controls have a vertical jump at a boundary. XY estimates are only
    // defined at interior frames, so repeat the nearest endpoint there.
    const point = (t) => {
      const index = model.actions ? t : Math.max(1, Math.min(t, controls.length)) - 1;
      return [(model.actions ? t : index + 1) / rate, controls[index][channel]];
    };
    const fitted = reference
      .slice(1)
      .flatMap((_, t) => [
        point(t),
        model.key === 'sampled' ? [(t + 1) / rate, controls[t][channel]] : point(t + 1),
      ]);
    return { title, reference, fitted, bounds: plotBounds([reference, fitted], true) };
  });
  return {
    ...model,
    referencePath,
    actionPlots,
    pathBounds: plotBounds([referencePath, model.path]),
  };
}

function Detail({ report, scene, autoplay, onAdvance, onExplore, startPhaseProgress }) {
  const comparison = useMemo(() => trajectory(report, scene.id), [report, scene.id]);
  const end = report.frames - 1;
  const transition = useFitTransition(scene.id, {
    terms: comparison.terms,
    path: comparison.path,
    error: defaultErrors[comparison.key],
    counts: distributions[comparison.key],
  });
  const [selected, setFrame] = useState(null);
  const frame = selected ?? (autoplay ? 0 : Math.round(end / 3));
  useEffect(() => {
    if (!autoplay || !end) return;
    return startPhaseProgress('Representing motion', scene.duration, now(), (progress) => {
      setFrame(Math.round(progress * end));
      if (progress === 1) onAdvance();
    });
  }, [autoplay, end, scene.duration, startPhaseProgress, onAdvance]);

  const { referencePath, path, times, unit, key, actionPlots, pathBounds } = comparison;
  const rate = report.sample_rate;
  const gap = Math.hypot(...transition.path[frame].map((v, i) => v - referencePath[frame][i]));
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
      metricLabel={`${Math.round(transition.terms)} ${unit}`}
      metric="32 bytes"
      progress={transition.progress}
      error={transition.error}
      counts={transition.counts}
      targetCounts={distributions[key]}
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

export default function TrajectoryFigure(props) {
  const { report, error } = useLagomDrive();
  if (error) return <p role="alert">{error}</p>;
  if (!report) return <p role="status">Loading recorded drive…</p>;
  return <Detail report={report} {...props} />;
}
