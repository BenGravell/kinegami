import useFitTransition from './useFitTransition.js';
import FitScene from './FitScene.jsx';
import plotBounds from '../../visualization/plotBounds.js';
import { useMemo } from 'react';
import {
  compareActionModels,
  inferControls,
  replaySamples,
  samplePairs,
} from '../../model/actionComparison.js';
import { defaultErrors, distributions, jerkDistributions } from '../../model/trajectoryErrors.js';
import useLagomDrive from './useLagomDrive.js';
import useFitAutoplay from './useFitAutoplay.js';

function trajectory({ drive, bank, sample_rate: rate }, id) {
  const {
    referencePath,
    models: [cubic],
  } = compareActionModels(drive, bank, rate, [3]);
  const positions = samplePairs(referencePath, 5);
  const samples = replaySamples(drive, rate, 4);
  const models = {
    representations: {
      ...positions,
      payload: positions.knots.slice(1).flat(),
      key: 'positions',
      terms: 5,
      unit: 'positions',
    },
    xyPolynomial: {
      path: cubic.xyPath,
      payload: cubic.xyCoefficients,
      key: 'xyPolynomial',
      terms: 8,
      unit: 'free coefficients',
    },
    actionSamples: {
      ...samples,
      payload: samples.times.flatMap((time) => samples.actions[time]),
      key: 'sampled',
      terms: 4,
      unit: 'action pairs',
    },
    maneuver: {
      path: cubic.path,
      actions: cubic.fitted,
      payload: cubic.coefficients,
      key: 'polynomial',
      terms: 8,
      unit: 'coefficients',
    },
  };
  const model = models[id];
  const actionPlots = ['Acceleration (m/s²)', 'Curvature (m⁻¹)'].map((title, channel) => {
    const reference = drive.actions.map((pair, t) => [t / rate, pair[channel]]);
    // Two endpoints per interval keep every curve aligned during transitions.
    // Held controls have a vertical jump at a boundary. XY estimates are only
    // defined at interior frames, so repeat the nearest endpoint there.
    const curve = (candidate) => {
      const controls = candidate.actions ?? inferControls(candidate.path, rate);
      const point = (t) => {
        const index = candidate.actions ? t : Math.max(1, Math.min(t, controls.length)) - 1;
        return [(candidate.actions ? t : index + 1) / rate, controls[index][channel]];
      };
      return reference
        .slice(1)
        .flatMap((_, t) => [
          point(t),
          candidate.key === 'sampled' ? [(t + 1) / rate, controls[t][channel]] : point(t + 1),
        ]);
    };
    const fitted = curve(model);
    const bounds = plotBounds(
      [
        reference,
        ...Object.values(models)
          .filter(({ key }) => key !== 'positions')
          .map(curve),
      ],
      true,
    );
    return { title, reference, fitted, bounds };
  });
  return {
    ...model,
    referencePath,
    actionPlots,
    pathBounds: plotBounds([referencePath, model.path]),
  };
}

function Detail({ report, scene, autoplay, onAdvance, startPhaseProgress }) {
  const comparison = useMemo(() => trajectory(report, scene.id), [report, scene.id]);
  const end = report.frames - 1;
  const transition = useFitTransition(scene.id, {
    terms: comparison.terms,
    error: defaultErrors[comparison.key],
    jerk: defaultErrors.jerk[comparison.key],
    counts: distributions[comparison.key],
    jerkCounts: jerkDistributions[comparison.key],
  });
  useFitAutoplay(scene.id, autoplay, onAdvance, startPhaseProgress, 'Representing motion');

  const { referencePath, path, times, unit, key, actionPlots, pathBounds } = comparison;
  const rate = report.sample_rate;
  return (
    <FitScene
      id={scene.id}
      label={scene.model}
      actionPlots={actionPlots}
      referencePath={referencePath}
      path={path}
      pathBounds={pathBounds}
      seconds={end / rate}
      samples={times}
      metricLabel={`${Math.round(transition.terms)} ${unit}`}
      metric="32 bytes"
      payload={comparison.payload}
      progress={transition.progress}
      error={transition.error}
      jerk={transition.jerk}
      counts={transition.counts}
      targetCounts={distributions[key]}
      jerkCounts={transition.jerkCounts}
      targetJerkCounts={jerkDistributions[key]}
      histogramMax={Math.max(...Object.values(distributions).flat())}
    />
  );
}

export default function TrajectoryFigure(props) {
  const { report, error } = useLagomDrive();
  if (error) return <p role="alert">{error}</p>;
  if (!report) return <p role="status">Loading recorded drive…</p>;
  return <Detail report={report} {...props} />;
}
