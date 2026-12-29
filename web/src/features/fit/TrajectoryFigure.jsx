import report from '../../../../data/models/position-fits.json';
import { fitPosition, samplePairs } from '../../model/positionFit.js';
import plotBounds from '../../visualization/plotBounds.js';
import useFitTransition from './useFitTransition.js';
import FitScene from './FitScene.jsx';

const { example, rate, metrics } = report;
const referencePath = example.path;
const seconds = (referencePath.length - 1) / rate;
const samples = samplePairs(referencePath, 5);
const fits = {
  samples: { ...samples, coefficients: samples.knots.slice(1).flat() },
  3: fitPosition(example, rate, 3),
  5: fitPosition(example, rate, 5),
  21: fitPosition(example, rate, 21),
};

// Keep the plotted arrays stable while the canvases interpolate between fits.
const plots = Object.fromEntries(
  Object.entries(fits).map(([key, { path }]) => {
    const positionPlots = ['Forward position (m)', 'Lateral position (m)'].map((title, axis) => {
      const plot = (points) => points.map((point, t) => [t / rate, point[axis]]);
      const reference = plot(referencePath);
      const fitted = plot(path);
      return { title, reference, fitted, bounds: plotBounds([reference, fitted]) };
    });
    return [key, { positionPlots, pathBounds: plotBounds([referencePath, path]) }];
  }),
);

export default function TrajectoryFigure({ scene }) {
  const key = scene.degree ?? 'samples';
  const { path, coefficients, times } = fits[key];
  const { counts, jerkCounts } = metrics[key];
  const transition = useFitTransition(scene.id, {
    terms: coefficients.length,
    ...metrics[key],
  });
  const showPayload = scene.showPayload;

  return (
    <FitScene
      id={scene.id}
      label={scene.model}
      seconds={seconds}
      positionPlots={plots[key].positionPlots}
      referencePath={referencePath}
      path={path}
      pathBounds={plots[key].pathBounds}
      samples={times}
      metricLabel={
        showPayload ? (times ? '5 positions' : '8 free coefficients') : 'Free coefficients'
      }
      metric={showPayload ? '32 bytes' : Math.round(transition.terms)}
      payload={showPayload ? coefficients : undefined}
      coefficients={showPayload ? undefined : coefficients}
      progress={transition.progress}
      error={transition.error}
      jerk={transition.jerk}
      counts={transition.counts}
      targetCounts={counts}
      jerkCounts={transition.jerkCounts}
      targetJerkCounts={jerkCounts}
    />
  );
}
