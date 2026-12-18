import { useEffect, useState } from 'react';
import { payloadRows as rows, windowCount } from './trajectoryErrors.js';
import { now } from './storyClock.js';

const tour = [1, 1, 2, 3, 3, 5, 7, 11, 15, 20, 20, 20, 11, 5, 3, 3, 3];
const highlights = new Set([0, 1, 3, 20]);
const degreeNames = ['Constant', 'Linear', 'Quadratic', 'Cubic', 'Quartic', 'Quintic'];
const methods = [
  ['positions', 'Position samples', '6 4'],
  ['xyPolynomial', 'Position polynomials', ''],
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
  const min = rows[0].bytes;
  const max = rows.at(-1).bytes;
  const x = (i) => 76 + (378 * Math.log(rows[i].bytes / min)) / Math.log(max / min);
  const boundary = (i) => (i === 0 ? 57 : i === rows.length ? 474 : (x(i - 1) + x(i)) / 2);
  // A 10 nm linear region keeps zero and the smallest fitted error distinct.
  const symlog = (gap) => Math.sign(gap) * Math.log1p(Math.abs(gap) / 1e-8);
  const y = (gap) => 348 - (305 * symlog(gap)) / symlog(4);
  const cx = x(selected);

  const describe = (degree) => degreeNames[degree] ?? 'Degree ' + degree;
  return (
    <section className="payload-plot">
      <svg
        preserveAspectRatio="xMaxYMid meet"
        viewBox="0 0 510 416"
        aria-label="Payload size (bytes) versus time-averaged position error"
        role="group"
      >
        <text x="8" y="16" className="plot-title">
          Mean error across {windowCount} windows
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
            {rows.map((d, i) => (
              <circle
                key={d.bytes}
                cx={x(i)}
                cy={y(d[key])}
                r={
                  (key === 'polynomial' && highlights.has(d.actionDegree)) ||
                  (key === 'xyPolynomial' && highlights.has(d.xyDegree))
                    ? 5
                    : 3.5
                }
                fill="currentColor"
              />
            ))}
          </g>
        ))}
        {methods.map(([key]) => (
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
        ))}
        {rows.map((d, i) => (
          <g
            key={d.bytes}
            role="button"
            tabIndex="0"
            aria-pressed={i === selected}
            aria-label={`${d.bytes} bytes, ${methods.map(([key, label]) => label + ' ' + formatGap(d[key])).join(', ')}`}
            onClick={() => select(i)}
            onKeyDown={(event) => {
              if (['Enter', ' '].includes(event.key)) {
                event.preventDefault();
                select(i);
              }
            }}
          >
            {[16, 32, 48, 80, 128, 168, 264, max].includes(d.bytes) && (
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
      <aside aria-live="polite">
        <section>
          <strong>{row.bytes} bytes</strong>
          <div className="payload-squares" aria-label={row.bytes / 4 + ' 32-bit floats'}>
            {Array.from({ length: row.bytes / 4 }, (_, i) => (
              <i key={i} />
            ))}
          </div>
        </section>
        <small>
          XY · {row.positionsCount} positions · {describe(row.xyDegree)}
          <br />
          Actions · {row.actionDegree + 1} pairs · {describe(row.actionDegree)}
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
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    if (!autoplay) return;
    return startPhaseProgress('Representing motion', scene.duration, now(), (fraction) => {
      const degree = tour[Math.min(tour.length - 1, Math.floor(fraction * tour.length))];
      setSelected(rows.findIndex((row) => row.actionDegree === degree));
    });
  }, [autoplay, scene, startPhaseProgress]);
  const index = selected ?? rows.findIndex((row) => row.actionDegree === 3);
  function select(index) {
    onExplore();
    setSelected(index);
  }
  return (
    <figure className="action-turn turn-panel sampling-figure">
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
        <summary>How do we compare the four?</summary>
        <p>
          Each square represents one 32-bit float (IEEE 754 binary32). We already know the starting
          position, heading and speed. At 32 bytes we can store four more positions, four action
          pairs, two quintic XY curves or two cubic action curves.
        </p>
        <p>
          We join the known start and the stored positions with straight lines. For action samples,
          we hold the average acceleration and curvature constant over each segment. We space
          samples and segment boundaries evenly in time, rounding to the nearest frame.
        </p>
        <p>
          We fit polynomials by least squares over all 51 frames. The car starts at the origin
          facing along the x-axis. The initial slope of x is the starting speed and the initial
          slope of y is zero. That gives us the constant and linear terms of both XY curves for
          free. We store only the terms from the quadratic up.
        </p>
        <p>
          For each window, we average the distance from the full action replay over all 51 frames
          before float32 rounding. We then average those errors across all {windowCount} windows. A
          check marks the lowest mean error at the selected payload size. The horizontal axis is
          logarithmic. The error axis is logarithmic except near zero.
        </p>
      </details>
    </figure>
  );
}
