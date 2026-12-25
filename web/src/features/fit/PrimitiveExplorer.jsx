import plotBounds from '../../visualization/plotBounds.js';
import useLagomDrive from './useLagomDrive.js';
import { useMemo } from 'react';
import histogram from '../../../../data/models/action-error-histogram.json';
import { actionError } from '../../model/trajectoryErrors.js';
import { compareActionModels } from '../../model/actionComparison.js';
import useFitTransition from './useFitTransition.js';
import FitScene from './FitScene.jsx';

// Convert inverse metres to inverse hundreds of metres.
const curvatureScale = 100;
const curvatureTitle = 'Curvature [(100 m)⁻¹]';

function Experiment({ report, scene, beat }) {
  const { drive, bank } = report;
  const { models, actionPlots, pathBounds, referencePath } = useMemo(() => {
    const rate = report.sample_rate;
    const { models, referencePath } = compareActionModels(drive, bank, rate);
    const actionPlots = ['Acceleration (m/s²)', curvatureTitle].map((title, channel) => {
      const scale = channel === 1 ? curvatureScale : 1;
      const points = (values) => values.map((pair, t) => [t / rate, pair[channel] * scale]);
      const reference = points(drive.actions);
      const curves = models.map(({ fitted }) => points(fitted));
      return {
        title,
        reference,
        curves,
        bounds: plotBounds([reference, ...curves], true),
      };
    });
    const pathBounds = plotBounds([referencePath, ...models.map(({ path }) => path)]);
    return { models, actionPlots, pathBounds, referencePath };
  }, [bank, drive, report.sample_rate]);
  const model = models[beat];
  const transition = useFitTransition(beat, {
    terms: model.terms,
    error: actionError(model.terms),
    jerk: histogram.jerk.mean[beat],
    counts: histogram.counts[beat],
    jerkCounts: histogram.jerk.counts[beat],
  });
  const seconds = (report.frames - 1) / report.sample_rate;

  return (
    <FitScene
      id={scene.id}
      label={scene.model}
      seconds={seconds}
      actionPlots={actionPlots.map(({ curves, ...plot }) => ({ ...plot, fitted: curves[beat] }))}
      referencePath={referencePath}
      path={model.path}
      pathBounds={pathBounds}
      progress={transition.progress}
      metricLabel="Coefficients"
      metric={Math.round(transition.terms)}
      coefficients={model.coefficients.map((value, i) =>
        i < model.terms / 2 ? value : value * curvatureScale,
      )}
      error={transition.error}
      jerk={transition.jerk}
      counts={transition.counts}
      targetCounts={histogram.counts[beat]}
      jerkCounts={transition.jerkCounts}
      targetJerkCounts={histogram.jerk.counts[beat]}
    />
  );
}

export default function PrimitiveExplorer({ scene, beat }) {
  const { report, error } = useLagomDrive();
  if (error) return <p role="alert">{error}</p>;
  return report ? (
    <Experiment report={report} scene={scene} beat={beat} />
  ) : (
    <p role="status">Loading recorded drives…</p>
  );
}
