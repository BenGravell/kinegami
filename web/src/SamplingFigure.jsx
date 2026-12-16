import { useEffect, useMemo, useState } from 'react';
import { comparePayloads } from './actionComparison.js';
import { now } from './storyClock.js';
import useLagomDrive from './useLagomDrive.js';

const tour = [1, 1, 2, 3, 3, 5, 7, 11, 15, 20, 20, 20, 11, 5, 3, 3, 3];
const highlights = { 1: 'Linear', 3: 'Cubic', 20: 'Degree 20' };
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
  if (metres === null) return 'Unavailable';
  if (metres === 0) return '0 cm';
  if (metres >= 0.01) return (metres * 100).toFixed(2) + ' cm';
  if (metres >= 0.0001) return (metres * 1000).toFixed(2) + ' mm';
  return (metres * 1e6).toPrecision(3) + ' µm';
}

function PayloadPlot({ rows, selected, select }) {
  const row = rows[selected];
  const focus = row.polynomial === null || row.positions === 0 ? 'positions' : 'polynomial';
  const min = rows[0].bytes;
  const max = rows.at(-1).bytes;
  const x = (i) => 76 + (378 * Math.log(rows[i].bytes / min)) / Math.log(max / min);
  const boundary = (i) => (i === 0 ? 57 : i === rows.length ? 474 : (x(i - 1) + x(i)) / 2);
  // A 10 nm linear region keeps zero and the smallest fitted error distinct.
  const symlog = (gap) => Math.sign(gap) * Math.log1p(Math.abs(gap) / 1e-8);
  const y = (gap) => 348 - (305 * symlog(gap)) / symlog(1.5);
  const cx = x(selected);
  const cy = y(row[focus]);
  const tip = cx + 18;
  const bend = (510 - tip) * 0.48;
  const model = highlights[row.degree] ?? 'Degree ' + row.degree;
  return (
    <section className="payload-plot">
      <svg
        preserveAspectRatio="xMaxYMid meet"
        viewBox="0 0 510 416"
        aria-label="Payload size versus time-averaged position error"
        role="group"
      >
        <text x="8" y="16" className="plot-title">
          Approximation error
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
          Payload size (bytes)
        </text>
        {['positions', 'polynomial'].map((key) => (
          <g key={key} className={key}>
            <polyline
              points={rows
                .map((d, i) => (d[key] === null ? '' : [x(i), y(d[key])].join(',')))
                .join(' ')}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeDasharray={key === 'positions' ? '6 5' : undefined}
            />
            {rows.map(
              (d, i) =>
                d[key] !== null && (
                  <circle
                    key={d.bytes}
                    cx={x(i)}
                    cy={y(d[key])}
                    r={key === 'polynomial' && highlights[d.degree] ? 5 : 3.5}
                    fill="currentColor"
                  />
                ),
            )}
          </g>
        ))}
        <g className="payload-labels">
          {rows.map(
            (d, i) =>
              highlights[d.degree] && (
                <text
                  key={d.degree}
                  x={x(i) + (d.degree === 1 ? 12 : -7)}
                  y={y(d.polynomial) + (d.degree === 1 ? -10 : 22)}
                  textAnchor={d.degree === 1 ? 'start' : 'end'}
                >
                  {highlights[d.degree]}
                </text>
              ),
          )}
          <text x="440" y="353" textAnchor="end" className="positions">
            All XY samples
          </text>
        </g>
        <g className={focus} pointerEvents="none">
          <path
            className="payload-leader"
            d={`M510 166 C${510 - bend} 166 ${tip + bend} ${cy} ${tip} ${cy}`}
            stroke="currentColor"
            strokeWidth="1.5"
            fill="none"
          />
          <path
            className="payload-mobile-leader"
            d={`M493 416 C493 ${cy + 24} ${tip + (493 - tip) * 0.8} ${cy} ${tip} ${cy}`}
            stroke="currentColor"
            strokeWidth="1.5"
            fill="none"
          />
          <path d={`M${cx + 12} ${cy} l10 -6 v12 Z`} fill="currentColor" />
          <circle
            key={row.bytes}
            className="payload-focus"
            cx={cx}
            cy={cy}
            r="10"
            stroke="currentColor"
            strokeWidth="2"
            fill="none"
          />
        </g>
        {rows.map((d, i) => (
          <g
            key={d.bytes}
            role="button"
            tabIndex="0"
            aria-pressed={i === selected}
            aria-label={`${d.bytes} bytes, polynomial ${formatGap(d.polynomial)}, XY samples ${formatGap(d.positions)}`}
            onClick={() => select(i)}
            onKeyDown={(event) => {
              if (['Enter', ' '].includes(event.key)) {
                event.preventDefault();
                select(i);
              }
            }}
          >
            {[16, 32, 48, 80, 112, 184, 264, max].includes(d.bytes) && (
              <text x={x(i)} y="379" textAnchor="middle">
                {d.bytes}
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
      <aside className={focus} aria-live="polite">
        <strong>{row.bytes} bytes</strong>
        <section className="payload-squares" aria-label={row.bytes / 4 + ' 32-bit floats'}>
          {Array.from({ length: row.bytes / 4 }, (_, i) => (
            <i key={i} className={focus === 'polynomial' && i < 4 ? 'initial-state' : undefined} />
          ))}
        </section>
        <p className="polynomial">
          {row.coefficients ? (
            <>
              {model} · {row.coefficients} coefficients + 4 state values
              <strong>{formatGap(row.polynomial)}</strong>
            </>
          ) : (
            'State alone fills 16 bytes.'
          )}
        </p>
        <p className="positions">
          {row.bytes / 8} XY samples<strong>{formatGap(row.positions)}</strong>
        </p>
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
      <ul className="fit-legend">
        <li>
          <i className="fit-key" />
          Polynomial actions
        </li>
        <li>
          <i className="fit-key fit-key-reference" />
          XY samples
        </li>
      </ul>
      <PayloadPlot rows={rows} selected={index} select={select} />
      <label className="payload-scrubber">
        Payload
        <input
          type="range"
          min="0"
          max={rows.length - 1}
          value={index}
          aria-valuetext={rows[index].bytes + ' bytes'}
          onChange={(event) => select(event.target.valueAsNumber)}
        />
        <output>{rows[index].bytes} bytes</output>
      </label>
      <details>
        <summary>How do we compare the two?</summary>
        <p>
          We count each coordinate, state value and coefficient as a 32-bit floating-point number
          (IEEE 754 binary32). The four outlined squares store the initial x, y, heading and speed
          needed to simulate the fitted actions. XY samples include the starting position. Both
          methods use the same clock. We join evenly spaced samples (rounded to the nearest frame)
          with straight lines.
        </p>
        <p>
          We average position error over 51 frames before float32 rounding. XY samples win through
          40 bytes. Polynomials form the Pareto frontier from 48 to 328 bytes among the budgets
          shown. At {rows.at(-1).bytes} bytes, all 51 positions fit exactly. Payload size uses a
          logarithmic scale. The error scale is nearly linear close to zero and logarithmic for
          larger errors.
        </p>
      </details>
    </figure>
  );
}
