import report from '../../../../data/models/position-fits.json';
import { fitPosition, inferControls, samplePairs } from '../../model/positionFit.js';
import plotBounds from '../../visualization/plotBounds.js';
import useFitTransition from './useFitTransition.js';
import FitScene from './FitScene.jsx';

const { example, rate, metrics } = report;
const referencePath = example.path;
const seconds = (referencePath.length - 1) / rate;
const samples = samplePairs(referencePath, 5);
// The starting position is known. Group the four stored points by axis.
const storedPoints = samples.knots.slice(1);
const fits = {
  samples: {
    ...samples,
    values: [0, 1].flatMap((axis) => storedPoints.map((point) => point[axis])),
  },
  3: fitPosition(example, rate, 3),
  5: fitPosition(example, rate, 5),
  21: fitPosition(example, rate, 21),
};

// Keep the axes fixed across fits so spikes at sample joins show up as carets.
const channels = [
  { title: 'Acceleration (m/s²)', limit: 1 },
  { title: 'Curvature (m⁻¹)', limit: 0.02 },
];
const references = channels.map((_, channel) =>
  example.actions.map((pair, t) => [t / rate, pair[channel]]),
);

// Keep the plotted arrays stable while the canvases interpolate between fits.
const plots = Object.fromEntries(
  Object.entries(fits).map(([key, { path }]) => {
    const controls = inferControls(path, rate);
    // Extend the first and last interior estimates to the ends of the drive.
    const values = [controls[0], ...controls, controls.at(-1)];
    const actionPlots = channels.map(({ title, limit }, channel) => ({
      title,
      reference: references[channel],
      fitted: values.map((pair, t) => [t / rate, pair[channel]]),
      bounds: [0, -limit, seconds, limit],
    }));
    return [key, { actionPlots, pathBounds: plotBounds([referencePath, path]) }];
  }),
);

export default function TrajectoryFigure({ scene }) {
  const key = scene.degree ?? 'samples';
  const { path, coefficients, times, values = coefficients } = fits[key];
  const { counts, jerkCounts } = metrics[key];
  const transition = useFitTransition(scene.id, {
    terms: times ? storedPoints.length : values.length,
    ...metrics[key],
  });

  return (
    <FitScene
      id={scene.id}
      label={scene.model}
      seconds={seconds}
      actionPlots={plots[key].actionPlots}
      referencePath={referencePath}
      path={path}
      pathBounds={plots[key].pathBounds}
      samples={times}
      metricLabel={times ? 'Free positions' : 'Free coefficients'}
      metric={times ? storedPoints.length : Math.round(transition.terms)}
      values={values}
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
