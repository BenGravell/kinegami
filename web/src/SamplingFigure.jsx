import { useEffect, useMemo, useState } from 'react';
import { comparePayloads } from './actionComparison.js';
import { now } from './storyClock.js';
import useLagomDrive from './useLagomDrive.js';

const tour = [1, 1, 2, 3, 3, 5, 7, 11, 15, 20, 20, 20, 11, 5, 3, 3, 3];
const highlights = { 1: 'Linear', 3: 'Cubic', 20: 'Degree 20' };
const methods = [
  ['positions', 'XY samples', '6 4'],
  ['xyPolynomial', 'XY polynomials', ''],
  ['sampled', 'Action samples', '2 3'],
  ['polynomial', 'Action polynomials', ''],
];
const ticks = [
  [1, '1 m'],
  [0.1, '10 cm'],
  [0.01, '1 cm'],
  [0.001, '1 mm'],
  [0.0001, '0.1 mm'],
  [0.00001, '10 µm'],
  [0.000001, '1 µm'],
  [0.0000001, '0.1 µm'],
  [0, '0'],
];

function formatGap(metres) {
  if (metres === 0) return '0 cm';
  if (metres >= 0.01) return (metres * 100).toFixed(2) + ' cm';
  if (metres >= 0.0001) return (metres * 1000).toFixed(2) + ' mm';
  return (metres * 1e6).toPrecision(3) + ' µm';
}

function PayloadPlot({ rows, selected, select }) {
  const row = rows[selected];
  const best = Math.min(...methods.map(([key]) => row[key]));
  const min = rows[0].coefficients / 2;
  const max = rows.at(-1).coefficients / 2;
  const x = (i) => 76 + (378 * Math.log(rows[i].coefficients / 2 / min)) / Math.log(max / min);
  const boundary = (i) => (i === 0 ? 57 : i === rows.length ? 474 : (x(i - 1) + x(i)) / 2);
  // A 10 nm linear region keeps zero and the smallest fitted error distinct.
  const symlog = (gap) => Math.sign(gap) * Math.log1p(Math.abs(gap) / 1e-8);
  const y = (gap) => 348 - (305 * symlog(gap)) / symlog(4);
  const cx = x(selected);

  const model = highlights[row.degree] ?? 'Degree ' + row.degree;
  return (
    <section className="payload-plot">
      <svg
        preserveAspectRatio="xMaxYMid meet"
        viewBox="0 0 510 416"
        aria-label="Values per channel versus time-averaged position error"
        role="group"
      >
        <text x="8" y="16" className="plot-title">
          Mean position error
        </text>
        {ticks.map(([tick, label]) => (
          <g key={tick} transform={`translate(0 ${y(tick)})`}>
            <text x="65" y="5" textAnchor="end">
              {label}
            </text>
            <line x1="76" x2="454" stroke="var(--color-border)" />
          </g>
        ))}
        <text x="254" y="408" textAnchor="middle" className="plot-title">
          Samples or coefficients per channel
        </text>
        <line x1={cx} x2={cx} y1="30" y2="357" stroke="currentColor" opacity=".45" />
        {methods.map(([key, , dash]) => (
          <g key={key} className={key}>
            <polyline
              points={rows.map((d, i) => [x(i), y(d[key])].join(',')).join(' ')}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeDasharray={dash}
            />
            {rows.map(
              (d, i) =>
                d[key] !== null && (
                  <circle
                    key={d.coefficients / 2}
                    cx={x(i)}
                    cy={y(d[key])}
                    r={
                      (key === 'polynomial' || key === 'xyPolynomial') && highlights[d.degree]
                        ? 5
                        : 3.5
                    }
                    fill="currentColor"
                  />
                ),
            )}
          </g>
        ))}
        {methods.map(
          ([key]) =>
            row[key] !== null && (
              <circle
                key={key}
                className={key + ' payload-focus'}
                cx={cx}
                cy={y(row[key])}
                r="7"
                stroke="currentColor"
                strokeWidth="2"
                fill="none"
              />
            ),
        )}
        {rows.map((d, i) => (
          <g
            key={d.coefficients / 2}
            role="button"
            tabIndex="0"
            aria-pressed={i === selected}
            aria-label={`${d.coefficients / 2} values per channel, ${methods.map(([key, label]) => label + ' ' + formatGap(d[key])).join(', ')}`}
            onClick={() => select(i)}
            onKeyDown={(event) => {
              if (['Enter', ' '].includes(event.key)) {
                event.preventDefault();
                select(i);
              }
            }}
          >
            {[2, 3, 4, 6, 10, 16, 21, 31, max].includes(d.coefficients / 2) && (
              <text x={x(i)} y="379" textAnchor="middle">
                {d.coefficients / 2}
              </text>
            )}
            <rect
              x={boundary(i)}
              y="25"
              width={boundary(i + 1) - boundary(i)}
              height="360"
              fill="transparent"
            />
          </g>
        ))}
      </svg>
      <aside aria-live="polite">
        <section>
          <strong>{model}</strong>
          <div className="payload-squares" aria-label={row.actionBytes / 4 + ' 32-bit floats'}>
            {Array.from({ length: row.actionBytes / 4 }, (_, i) => (
              <i key={i} className={i < 4 ? 'initial-state' : undefined} />
            ))}
          </div>
        </section>
        <small>
          {row.coefficients / 2} pairs · {row.coefficients} values
          <br />
          XY · {row.bytes} bytes
          <br />
          Actions · {row.actionBytes} bytes
        </small>
        {methods.map(([key, label, dash]) => (
          <p key={key} className={key}>
            <svg aria-hidden="true" viewBox="0 0 24 6">
              <path d="M0 3H24" stroke="currentColor" strokeWidth="3" strokeDasharray={dash} />
            </svg>
            {label}
            <strong>
              {formatGap(row[key])}
              {row[key] === best && <span aria-label="Lowest error"> ✓</span>}
            </strong>
          </p>
        ))}
      </aside>
    </section>
  );
}

export default function SamplingFigure({ scene, autoplay, onExplore, startPhaseProgress }) {
  const { report, error } = useLagomDrive();
  const rows = useMemo(
    () => report && comparePayloads(report.drive, report.bank, report.sample_rate),
    [report],
  );
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    if (!autoplay || !rows) return;
    return startPhaseProgress('Representing motion', scene.duration, now(), (fraction) => {
      const degree = tour[Math.min(tour.length - 1, Math.floor(fraction * tour.length))];
      setSelected(rows.findIndex((row) => row.degree === degree));
    });
  }, [autoplay, rows, scene, startPhaseProgress]);
  if (error) return <p role="alert">{error}</p>;
  if (!rows) return <p role="status">Loading recorded drive…</p>;
  const index = selected ?? rows.findIndex((row) => row.degree === 3);
  function select(index) {
    onExplore();
    setSelected(index);
  }
  return (
    <figure className="action-turn turn-panel sampling-figure">
      <PayloadPlot rows={rows} selected={index} select={select} />
      <label className="payload-scrubber">
        Values per channel
        <input
          type="range"
          min="0"
          max={rows.length - 1}
          value={index}
          aria-valuetext={rows[index].coefficients / 2 + ' values per channel'}
          onChange={(event) => select(event.target.valueAsNumber)}
        />
        <output>{rows[index].coefficients / 2}</output>
      </label>
      <details>
        <summary>How do we compare the four?</summary>
        <p>
          Each method gets the same number of values per channel. We connect evenly spaced samples
          with straight lines, rounding sample times to the nearest frame. For both polynomial
          methods, we fit each channel by least squares over all 51 frames using the same basis and
          degree. Four values per channel give us two cubic curves.
        </p>
        <p>
          Each square represents one 32-bit float (IEEE 754 binary32). Filled squares store samples
          or coefficients. Both action methods also need the four outlined values for initial x, y,
          heading and speed. We simulate acceleration and curvature from that state.
        </p>
        <p>
          We average distance from the full action replay over all frames before float32 rounding. A
          check marks the lowest mean error at the selected count. The horizontal axis is
          logarithmic. The error axis is logarithmic except near zero.
        </p>
      </details>
    </figure>
  );
}
