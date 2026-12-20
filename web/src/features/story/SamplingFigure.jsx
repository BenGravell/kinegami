import { useEffect, useRef, useState } from 'react';
import { Slider } from '@astryxdesign/core/Slider';
import { payloadRows as rows, windowCount } from '../../model/trajectoryErrors.js';
import { now } from '../../story/storyClock.js';

const tour = [1, 1, 2, 3, 3, 5, 7, 11, 15, 20, 20, 20, 11, 5, 3, 3, 3];
const highlights = new Set([0, 1, 3, 20]);
const methods = [
  ['positions', 'Position samples', '6 4'],
  ['xyPolynomial', 'Position polynomials', ''],
  ['sampled', 'Action samples', '2 3'],
  ['polynomial', 'Action polynomials', ''],
];
const errorTicks = [
  [1, '1 m'],
  [0.1, '10 cm'],
  [0.01, '1 cm'],
  [0.001, '1 mm'],
  [0.0001, '0.1 mm'],
  [0, '0'],
];
const jerkTicks = [0, 0.2, 0.4, 0.6, 0.8, 1, 20].map((value) => [value, String(value)]);
const formatJerk = (value) => value.toFixed(2) + ' m/s³';

function errorScale(gap) {
  const threshold = 0.0001;
  return (gap <= threshold ? gap / threshold : 1 + Math.log10(gap / threshold)) / 5;
}

function jerkScale(jerk) {
  // Give 1–20 m/s³ the same height as a 0.2 m/s³ interval, with room for peaks above 20.
  const compressed = (value) => (0.2 * Math.log(value)) / Math.log(20);
  return (jerk <= 1 ? jerk : 1 + compressed(jerk)) / (1 + compressed(30));
}

function formatGap(metres, reference = metres) {
  if (reference === 0 || reference >= 0.01) return (metres * 100).toFixed(2) + ' cm';
  if (reference >= 0.0001) return (metres * 1000).toFixed(2) + ' mm';
  return (metres === 0 ? '0' : (metres * 1e6).toPrecision(3)) + ' µm';
}

function PayloadPlot({ rows, selected, select }) {
  const chart = useRef(null);
  const [size, setSize] = useState({ height: 490, compact: false });
  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => {
      if (!contentRect.width || !contentRect.height) return;
      setSize({
        height: Math.max(380, (510 * contentRect.height) / contentRect.width),
        compact: contentRect.height < 270 && contentRect.width > contentRect.height * 1.25,
      });
    });
    observer.observe(chart.current);
    return () => observer.disconnect();
  }, []);
  const { height, compact } = size;
  const panelHeight = (height - 160) / 2;
  const row = rows[selected];
  const nonzeroErrors = methods.map(([key]) => row[key]).filter((error) => error > 0);
  const smallestError = nonzeroErrors.length ? Math.min(...nonzeroErrors) : 0;
  const min = rows[0].bytes;
  const max = rows.at(-1).bytes;
  const x = (i) => 76 + (378 * Math.log(rows[i].bytes / min)) / Math.log(max / min);
  const boundary = (i) => (i === 0 ? 57 : i === rows.length ? 474 : (x(i - 1) + x(i)) / 2);
  const cx = x(selected);
  const panels = [
    {
      title: `Mean error across ${windowCount} windows`,
      ticks: compact ? errorTicks.filter((_, i) => i % 2 === 0 || i === 5) : errorTicks,
      top: 34,
      bottom: 34 + panelHeight,
      scale: errorScale,
      value: (d, key) => d[key],
    },
    {
      title: 'Mean RMS jerk (m/s³)',
      ticks: jerkTicks,
      top: 93 + panelHeight,
      bottom: height - 67,
      scale: jerkScale,
      value: (d, key) => d.jerk[key],
    },
  ];

  return (
    <section className="payload-plot">
      <svg
        ref={chart}
        preserveAspectRatio="xMidYMid meet"
        viewBox={`0 0 510 ${height}`}
        aria-label="Mean position error and RMS jerk by payload size in bytes"
        role="group"
      >
        {panels.map(({ title, ticks, top, bottom, scale, value }) => {
          const y = (v) => bottom - (bottom - top) * scale(v);
          return (
            <g key={title}>
              <text x="8" y={top - 15} className="plot-title">
                {title}
              </text>
              {ticks.map(([tick, label]) => (
                <g key={tick} transform={`translate(0 ${y(tick)})`}>
                  <text x="65" y="5" textAnchor="end">
                    {label}
                  </text>
                  <line x1="76" x2="454" stroke="var(--color-border)" />
                </g>
              ))}
              <line x1={cx} x2={cx} y1={top} y2={bottom + 6} stroke="currentColor" opacity=".45" />
              {methods.map(([key, , dash]) => (
                <g key={key} className={key}>
                  <polyline
                    points={rows.map((d, i) => [x(i), y(value(d, key))].join(',')).join(' ')}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeDasharray={dash}
                  />
                  {rows.map((d, i) => (
                    <circle
                      key={d.bytes}
                      cx={x(i)}
                      cy={y(value(d, key))}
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
                  cy={y(value(row, key))}
                  r="7"
                  stroke="currentColor"
                  strokeWidth="2"
                  fill="none"
                />
              ))}
            </g>
          );
        })}
        <text x="265" y={height - 8} textAnchor="middle" className="plot-title">
          Payload size (bytes)
        </text>
        {rows.map((d, i) => (
          <g
            key={d.bytes}
            role="button"
            tabIndex="0"
            aria-pressed={i === selected}
            aria-label={`${d.bytes} bytes, ${methods.map(([key, label]) => label + ' error ' + formatGap(d[key]) + ', jerk ' + formatJerk(d.jerk[key])).join(', ')}`}
            onClick={() => select(i)}
            onKeyDown={(event) => {
              if (['Enter', ' '].includes(event.key)) {
                event.preventDefault();
                select(i);
              }
            }}
          >
            {[16, 32, 48, 80, 168, 264, max].includes(d.bytes) && (
              <text x={x(i)} y={height - 40} textAnchor="middle">
                {d.bytes}
              </text>
            )}
            <rect
              x={boundary(i)}
              y="25"
              width={boundary(i + 1) - boundary(i)}
              height={height - 59}
              fill="transparent"
            />
          </g>
        ))}
      </svg>
      <aside aria-live="polite">
        {methods.map(([key, label, dash]) => (
          <p key={key} className={key}>
            <span className="payload-method-label">
              <svg aria-hidden="true" viewBox="0 0 24 6">
                <path d="M0 3H24" stroke="currentColor" strokeWidth="3" strokeDasharray={dash} />
              </svg>
              {label}
            </span>
            <strong>
              <bdi>{formatGap(row[key], smallestError)}</bdi>
              <bdi>{formatJerk(row.jerk[key])}</bdi>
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
      <section className="payload-scrubber">
        <section className="playback-slider">
          <Slider
            label="Payload"
            min={0}
            max={rows.length - 1}
            step={1}
            marks={rows.map((_, index) => ({ value: index }))}
            value={index}
            onChange={select}
            valueDisplay="none"
            formatValue={(index) => `${rows[index].bytes} bytes`}
          />
        </section>
        <output className="playback-time">{rows[index].bytes} bytes</output>
      </section>
    </figure>
  );
}

export function SamplingExplanation() {
  return (
    <details className="sampling-explanation">
      <summary>How do we compare the four?</summary>
      <div>
        <p>
          Each stored number is a 32-bit float (IEEE 754 binary32). We already know the starting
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
          before float32 rounding. We then average those errors across all {windowCount} windows.
          The horizontal axis is logarithmic. The error axis is logarithmic down to 0.1 mm, with a
          linear interval from there to zero.
        </p>
        <p>
          Jerk measures how quickly acceleration changes. For all four methods, we estimate forward
          and sideways acceleration from successive positions 0.1 seconds apart. We take the root
          mean square of their combined rate of change within each window, then average across
          windows. Lower values mean smoother motion. The jerk axis is linear from zero to 1 m/s³,
          with a compressed logarithmic scale above that.
        </p>
      </div>
    </details>
  );
}
