import histogram from '../../../../data/models/position-fits.json';
import FitPlot from './FitPlot.jsx';
import ActionPlot from './ActionPlot.jsx';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';

const centimetresPerMetre = 100;
const errorEdgesCm = histogram.edges.map((edge) => edge * centimetresPerMetre);

function AxisValues({ values, label }) {
  const terms = values.length / 2;
  return (
    <section className="fit-coefficients" aria-label={label}>
      {['Forward', 'Lateral'].map((channel, index) => (
        <figure key={channel}>
          <figcaption>{channel}</figcaption>
          <ul aria-label={channel}>
            {values.slice(index * terms, (index + 1) * terms).map((value, i) => (
              <li key={i} title={String(value)}>
                {value > 0 && '+'}
                {value.toFixed(2).replace('-', '−')}
              </li>
            ))}
          </ul>
        </figure>
      ))}
    </section>
  );
}

function Distribution({ counts, targetCounts, max, edges, label }) {
  const ranges = targetCounts.map(
    (count, i) =>
      `${edges[i]}${i === edges.length - 1 ? ' or more' : ` to ${edges[i + 1]}`}: ${count.toLocaleString('en-US')} windows`,
  );
  return (
    <figure className="fit-distribution">
      <figcaption>{label}</figcaption>
      <svg
        viewBox={`0 0 ${counts.length * 20} 100`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${label} across ${histogram.windows.toLocaleString('en-US')} windows. ${ranges.join('; ')}.`}
      >
        {counts.map((count, i) => (
          <rect
            key={edges[i]}
            x={i * 20}
            y={100 - (count / max) * 100}
            width="18"
            height={(count / max) * 100}
          >
            <title>{ranges[i]}</title>
          </rect>
        ))}
      </svg>
      <p className="fit-histogram-axis">
        {edges.map((edge, i) => (
          <bdi key={edge}>
            {edge}
            {i === edges.length - 1 ? '+' : ''}
          </bdi>
        ))}
      </p>
    </figure>
  );
}

export default function FitScene({
  id,
  label,
  seconds,
  actionPlots,
  referencePath,
  path,
  pathBounds,
  progress = 1,
  samples,
  metricLabel,
  metric,
  values,
  error,
  jerk,
  counts,
  targetCounts,
  jerkCounts,
  targetJerkCounts,
}) {
  return (
    <section className="fit-scene fit-scene-comparison" data-scene={id} aria-label={label}>
      <ul className="fit-legend" aria-label="Plot legend">
        <li>
          <i className="fit-key fit-key-reference" />
          Recorded
        </li>
        <li>
          <i className="fit-key fit-key-model" />
          Modeled
        </li>
      </ul>
      <section className="fit-charts" aria-label="Acceleration, curvature and path charts">
        <Grid columns={2} gap={2}>
          {actionPlots.map(({ title, reference, fitted, bounds }) => (
            <ActionPlot
              key={title}
              title={title}
              seconds={seconds}
              reference={reference}
              fitted={fitted}
              progress={progress}
              bounds={bounds}
              label={`${title} over ${seconds} seconds, from ${bounds[1]} to ${bounds[3]}. Dashed is recorded, solid is inferred from the ${label.toLowerCase()} path. Carets mark values outside the range.`}
            />
          ))}
          <GridSpan columns="full">
            <figure className="fit-position">
              <figcaption>Path</figcaption>
              <FitPlot
                reference={referencePath}
                fitted={path}
                samples={samples}
                progress={progress}
                bounds={pathBounds}
                label={`Top-down view with independently scaled axes. Dashed is the recorded drive, solid is the ${label.toLowerCase()} path. Orange lines connect corresponding poses.`}
                map
              />
            </figure>
          </GridSpan>
        </Grid>
      </section>
      <dl className="fit-metrics">
        <section>
          <dt>{metricLabel}</dt>
          <dd>{metric}</dd>
        </section>
        <section className="fit-error">
          <dt>Mean position error across all windows</dt>
          <dd>{(error * centimetresPerMetre).toFixed(2)} cm</dd>
        </section>
        <section className="fit-jerk">
          <dt>Mean RMS jerk across all windows</dt>
          <dd>{jerk.toFixed(2)} m/s³</dd>
        </section>
      </dl>
      <section className="fit-histogram" aria-label="Model values and distributions across windows">
        <AxisValues
          values={values}
          label={samples ? 'Stored sample points (m)' : 'Coefficient values'}
        />
        <Distribution
          max={histogram.windows}
          counts={counts}
          targetCounts={targetCounts}
          edges={errorEdgesCm}
          label="Mean position error (cm)"
        />
        <Distribution
          max={histogram.windows}
          counts={jerkCounts}
          targetCounts={targetJerkCounts}
          edges={histogram.jerkEdges}
          label="RMS jerk (m/s³)"
        />
      </section>
    </section>
  );
}
