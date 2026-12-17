import histogram from '../../data/models/action-error-histogram.json';
import FitPlot from './FitPlot.jsx';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';

function ErrorHistogram({ counts, targetCounts, max }) {
  return (
    <figure className="fit-histogram">
      <figcaption>
        Mean position error (m) across {histogram.windows.toLocaleString('en-US')} windows
      </figcaption>
      <svg
        viewBox={`0 0 ${counts.length * 20} 100`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Distribution of time-averaged position error. ${targetCounts.map((count, i) => `${histogram.edges_m[i]}${i === counts.length - 1 ? ' metres or more' : ` to ${histogram.edges_m[i + 1]} metres`}: ${count} windows`).join('; ')}.`}
      >
        {counts.map((count, i) => (
          <rect
            key={histogram.edges_m[i]}
            x={i * 20}
            y={100 - (count / max) * 100}
            width="18"
            height={(count / max) * 100}
          />
        ))}
      </svg>
      <p className="fit-histogram-axis">
        {histogram.edges_m.map((edge, i) => (
          <bdi key={edge}>
            {edge}
            {i === histogram.edges_m.length - 1 ? '+' : ''}
          </bdi>
        ))}
      </p>
    </figure>
  );
}

export default function FitScene({
  id,
  label,
  referenceLabel,
  seconds,
  actionPlots,
  referencePath,
  path,
  pathBounds,
  progress = 1,
  frame,
  samples,
  metricLabel,
  metric,
  error,
  counts,
  targetCounts = counts,
  histogramMax = Math.max(...histogram.counts.flat()),
  readout,
  children,
}) {
  return (
    <section
      className={frame === undefined ? 'fit-scene' : 'fit-scene trajectory-demo'}
      data-scene={id}
      aria-label={label}
    >
      <ul className="fit-legend" aria-label="Plot legend">
        <li>
          <i className="fit-key fit-key-reference" />
          {referenceLabel}
        </li>
        <li>
          <i className="fit-key fit-key-model" />
          {label}
        </li>
      </ul>
      <section className="fit-charts" aria-label="Action and path charts">
        <Grid columns={2} gap={2}>
          {actionPlots.map(({ title, reference, fitted, bounds }) => (
            <figure key={title}>
              <figcaption>{title}</figcaption>
              <FitPlot
                reference={reference}
                fitted={fitted}
                frame={frame}
                progress={progress}
                bounds={bounds}
                label={`${title} over ${seconds} seconds. Dashed is recorded, solid is the ${label.toLowerCase()} fit.`}
              />
              <p className="fit-axis">
                <bdi>0 s</bdi>
                <bdi>{seconds} s</bdi>
              </p>
            </figure>
          ))}
          <GridSpan columns="full">
            <figure className="fit-position">
              <figcaption>Path {readout}</figcaption>
              <FitPlot
                reference={referencePath}
                fitted={path}
                frame={frame}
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
      {children}
      <dl className="fit-metrics">
        <section>
          <dt>{metricLabel}</dt>
          <dd>{metric}</dd>
        </section>
        <section className="fit-error">
          <dt>Mean error across all windows</dt>
          <dd>{(error * 100).toFixed(2)} cm</dd>
        </section>
      </dl>
      <ErrorHistogram max={histogramMax} counts={counts} targetCounts={targetCounts} />
    </section>
  );
}
