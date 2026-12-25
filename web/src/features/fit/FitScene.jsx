import histogram from '../../../../data/models/action-error-histogram.json';
import FitPlot from './FitPlot.jsx';
import ActionPlot from './ActionPlot.jsx';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';

function PayloadBits({ payload }) {
  // Store each float in big-endian byte order, most significant bit first.
  const bytes = new DataView(new ArrayBuffer(payload.length * Float32Array.BYTES_PER_ELEMENT));
  payload.forEach((value, i) => bytes.setFloat32(i * Float32Array.BYTES_PER_ELEMENT, value));
  const bits = Array.from(
    { length: bytes.byteLength * 8 },
    (_, i) => (bytes.getUint8(Math.floor(i / 8)) >> (7 - (i % 8))) & 1,
  );
  return (
    <figure className="fit-payload">
      <figcaption>Payload bits</figcaption>
      <svg
        viewBox="0 0 16 16"
        preserveAspectRatio="xMinYMid meet"
        shapeRendering="geometricPrecision"
        role="img"
        aria-label="256 payload bits in a 16 by 16 grid. Black is one, white is zero. IEEE 754 binary32, most significant bit first."
      >
        {bits.map((bit, i) => (
          <rect key={i} x={i % 16} y={Math.floor(i / 16)} width="1" height="1" data-bit={bit} />
        ))}
      </svg>
    </figure>
  );
}

function Coefficients({ values, curvatureTitle }) {
  const terms = values.length / 2;
  return (
    <section className="fit-coefficients" aria-label="Coefficient values">
      {['Acceleration', 'Curvature'].map((channel, index) => (
        <figure key={channel}>
          <figcaption>{index === 1 ? curvatureTitle : channel}</figcaption>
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
  frame,
  samples,
  metricLabel,
  metric,
  coefficients,
  payload,
  error,
  jerk,
  counts,
  targetCounts = counts,
  jerkCounts,
  targetJerkCounts,
  histogramMax = Math.max(...histogram.counts.flat()),
  readout,
  children,
}) {
  return (
    <section
      className={`fit-scene${frame === undefined ? '' : ' trajectory-demo'}${jerkCounts ? ' fit-scene-comparison' : ''}`}
      data-scene={id}
      aria-label={label}
    >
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
      <section className="fit-charts" aria-label="Action and path charts">
        <Grid columns={2} gap={2}>
          {actionPlots.map(({ title, reference, fitted, bounds }) => (
            <ActionPlot
              key={title}
              title={title}
              seconds={seconds}
              reference={reference}
              fitted={fitted}
              frame={frame}
              progress={progress}
              bounds={bounds}
              label={`${title} over ${seconds} seconds. Dashed is recorded, solid is the ${label.toLowerCase()} fit.`}
            />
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
          <dt>Mean position error across all windows</dt>
          <dd>{(error * 100).toFixed(2)} cm</dd>
        </section>
        {jerk !== undefined && (
          <section className="fit-jerk">
            <dt>Mean RMS jerk across all windows</dt>
            <dd>{jerk.toFixed(2)} m/s³</dd>
          </section>
        )}
      </dl>
      <section
        className="fit-histogram"
        aria-label={
          payload ? 'Payload and distributions across windows' : 'Distribution across windows'
        }
      >
        {coefficients && (
          <Coefficients values={coefficients} curvatureTitle={actionPlots[1].title} />
        )}
        {payload && <PayloadBits payload={payload} />}
        <Distribution
          max={histogramMax}
          counts={counts}
          targetCounts={targetCounts}
          edges={histogram.edges_m}
          label={
            jerkCounts
              ? 'Mean position error (m)'
              : `Mean position error (m) across ${histogram.windows.toLocaleString('en-US')} windows`
          }
        />
        {jerkCounts && (
          <Distribution
            max={histogram.windows}
            counts={jerkCounts}
            targetCounts={targetJerkCounts}
            edges={histogram.jerk.edges}
            label="RMS jerk (m/s³)"
          />
        )}
      </section>
    </section>
  );
}
