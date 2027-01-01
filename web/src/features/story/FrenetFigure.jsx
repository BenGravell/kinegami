import { useLayoutEffect, useRef, useState } from 'react';
import { axis, duration } from '../planner/quinticAxis.js';
import dictionary from '../planner/terminalStates.json' with { type: 'json' };

const speed = 10;
function profile(station, pair, label) {
  const [offset, parameter] = pair;
  const distance = duration * (speed + offset / 2) + parameter;
  return {
    label,
    pair,
    motion: station
      ? axis(0, speed, 0, distance, speed + offset)
      : axis(0, 0, 0, offset, 0, parameter),
  };
}
const stations = [
  profile(true, [0, 0], 'A'),
  ...[11, 1, 2].map((index, i) => profile(true, dictionary.longitudinal[index], 'CDE'[i])),
];
const laterals = [
  profile(false, [0, 0], 'A'),
  ...[4, -4].flatMap((offset, i) =>
    [dictionary.skew[2], dictionary.skew[0]].map((skew, j) =>
      profile(false, [offset, skew], String(2 * i + j + 1)),
    ),
  ),
];

const seconds = [0, 1, 2, 3, 4, 5];
// The upper corner of the station grid reaches 71 m at five seconds.
const along = [0, 12, 24, 36, 48, 60, 72];
const across = [-6, -4, -2, 0, 2, 4, 6];

// A second harmonic makes the first turn broader than the return bend.
function heading(s) {
  const phase = (2 * Math.PI * s) / along.at(-1);
  return 0.69 * Math.cos(phase) + 0.18 * Math.cos(2 * phase + 0.8);
}

// Integrate the unit tangent in 10 cm steps so station measures arc length.
const centerline = [[-31.6, 1]];
for (let i = 0; i < along.at(-1) * 10; i++) {
  const [x, y] = centerline[i];
  const angle = heading((i + 0.5) / 10);
  centerline.push([x + Math.cos(angle) / 10, y + Math.sin(angle) / 10]);
}

function cartesian(s, d) {
  const i = Math.floor(s * 10);
  const [x, y] = centerline[i];
  const ds = s - i / 10;
  const angle = heading(s);
  return [
    x + ds * Math.cos(angle) - d * Math.sin(angle),
    y + ds * Math.sin(angle) + d * Math.cos(angle),
  ];
}

function line(end, point) {
  return 'M' + Array.from({ length: 101 }, (_, i) => point((end * i) / 100)).join(' L');
}

function Chart({
  compact,
  road = false,
  readout,
  title,
  xTitle,
  yTitle,
  xTicks,
  yTicks,
  children,
}) {
  const scale = (ticks, start, end) => (value) =>
    start + ((value - ticks[0]) * (end - start)) / (ticks.at(-1) - ticks[0]);
  const right = compact ? 212 : 332;
  const top = compact ? 29 : 38;
  // Keep the Cartesian axes at equal scale, even in a narrow chart.
  const bottom = !compact ? 158 : road ? 113 : compact === 'tall' ? 177 : 129;
  const middle = (44 + right) / 2;
  const x = scale(xTicks, 44, right);
  const y = scale(yTicks, bottom, top);
  const showTick = (t, i, ticks) =>
    !compact ||
    ticks.length <= 6 ||
    i === 0 ||
    i === ticks.length - 1 ||
    t === 0 ||
    (ticks === along && i % 2 === 0);
  return (
    <svg
      viewBox={`0 0 ${compact ? 228 : 360} ${bottom + (compact ? 40 : 52)}`}
      role="group"
      aria-label={title}
    >
      <text x={compact ? 16 : 44} y={compact ? 16 : 22} fontWeight="bold" fontSize="16">
        {readout && compact ? title.split(' ')[0] : title}
      </text>
      {readout && (
        <text
          x={right}
          y={compact ? 16 : 22}
          fill="var(--color-story-action)"
          textAnchor="end"
          aria-live="polite"
        >
          {readout}
        </text>
      )}
      <g textAnchor="middle">
        {xTicks.map((t, i) => (
          <g key={t}>
            <path className="plot-rule" d={`M${x(t)} ${top}V${bottom}`} />
            {showTick(t, i, xTicks) && (
              <text x={x(t)} y={bottom + 16}>
                {t}
              </text>
            )}
          </g>
        ))}
        {yTicks.map((t, i) => (
          <g key={t}>
            <path className="plot-rule" d={`M44 ${y(t)}H${right}`} />
            {showTick(t, i, yTicks) && (
              <text textAnchor="end" x="40" y={y(t) + 4}>
                {t}
              </text>
            )}
          </g>
        ))}
        <text x={middle} y={bottom + (compact ? 33 : 40)}>
          {xTitle}
        </text>
        <text transform={`translate(12 ${(top + bottom) / 2}) rotate(-90)`}>{yTitle}</text>
      </g>
      {children(x, y)}
    </svg>
  );
}

function Road({ compact, curved, station, lateral }) {
  return (
    <Chart
      compact={compact}
      road
      title={curved ? 'Cartesian' : 'Frenet'}
      xTitle={curved ? 'x (m)' : 'Station s (m)'}
      yTitle={curved ? 'y (m)' : 'Offset d (m)'}
      xTicks={curved ? [-36, -18, 0, 18, 36] : along}
      yTicks={curved ? (compact ? [-18, -9, 0, 9, 18] : [-15, -10, -5, 0, 5, 10, 15]) : across}
    >
      {(x, y) => {
        function point(s, d) {
          const [u, v] = curved ? cartesian(s, d) : [s, d];
          return [x(u), y(v)];
        }
        const position = (t) => point(station.motion(t).p, lateral.motion(t).p);
        return (
          <>
            <g fill="none" stroke="var(--color-text-secondary)">
              {along.map((s) => (
                <path key={s} d={`M${point(s, -6)}L${point(s, 6)}`} />
              ))}
              {across.map((d) => (
                <path
                  key={d}
                  strokeWidth={d === 0 ? 2 : 1}
                  strokeDasharray={d === 0 ? '5 3' : undefined}
                  d={line(along.at(-1), (s) => point(s, d))}
                />
              ))}
            </g>
            <g stroke="var(--color-story-action)" strokeWidth="3" fill="none">
              <path d={line(duration, position)} />
              {seconds.map((t) => {
                const [cx, cy] = position(t);
                return (
                  <circle
                    key={t}
                    cx={cx}
                    cy={cy}
                    r="3.5"
                    strokeWidth="2"
                    fill={
                      t === duration
                        ? 'var(--color-story-action)'
                        : 'var(--color-background-surface)'
                    }
                  />
                );
              })}
            </g>
          </>
        );
      }}
    </Chart>
  );
}

function Motion({ compact, station = false, items, selected, select }) {
  const timeAxes = station
    ? { title: 'Station over time', yTitle: 'Station s (m)', yTicks: along }
    : { title: 'Lateral motion over time', yTitle: 'Offset d (m)', yTicks: across };
  const pairAxes = station
    ? {
        title: 'Station offsets',
        xTitle: 'Speed change (m/s)',
        yTitle: 'Residual (m)',
        xTicks: [-10, -8, -6, -4, -2, 0, 2, 4, 6],
        yTicks: [-6, -3, 0, 3, 6],
      }
    : {
        title: 'Lateral offsets',
        xTitle: 'Final offset (m)',
        yTitle: 'Skew',
        xTicks: [-6, -4, -2, 0, 2, 4, 6],
        yTicks: [-0.4, -0.2, 0, 0.2, 0.4, 0.6],
      };
  function update(a, b) {
    const clamp = (value, ticks) => Math.max(ticks[0], Math.min(value, ticks.at(-1)));
    const pair = [clamp(a, pairAxes.xTicks), clamp(b, pairAxes.yTicks)];
    select(
      items.find((item) => item.pair.every((v, i) => Math.abs(v - pair[i]) < 1e-8)) ??
        profile(station, pair),
    );
  }
  function nudge(event) {
    const [a, b] = selected.pair;
    const step = event.shiftKey ? 0.1 : 1;
    const dy = (station ? 0.1 : 0.01) * step;
    const moves = {
      ArrowLeft: [a - 0.1 * step, b],
      ArrowRight: [a + 0.1 * step, b],
      ArrowUp: [a, b + dy],
      ArrowDown: [a, b - dy],
    };
    if (moves[event.key]) {
      event.preventDefault();
      update(...moves[event.key]);
    }
  }
  return [false, true].map((grid) => (
    <Chart
      readout={grid ? selected.pair.map((v) => Number(v.toFixed(3))).join(', ') : null}
      key={String(grid)}
      compact={compact}
      {...(grid ? pairAxes : { ...timeAxes, xTitle: 'Time (s)', xTicks: seconds })}
    >
      {(x, y) => {
        const sample = (item, t) => [x(t), y(item.motion(t).p)];
        const curve = (item) => line(duration, (t) => sample(item, t));
        const left = x(pairAxes.xTicks[0]),
          right = x(pairAxes.xTicks.at(-1));
        const top = y(pairAxes.yTicks.at(-1)),
          bottom = y(pairAxes.yTicks[0]);
        function pick(event) {
          const node = event.currentTarget;
          const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
            node.getScreenCTM().inverse(),
          );
          update((point.x - x(0)) / (x(1) - x(0)), (point.y - y(0)) / (y(1) - y(0)));
        }
        const ink = 'var(--color-story-action)';
        const [a, b] = selected.pair;
        return (
          <g
            className={grid ? 'parameter-grid' : undefined}
            onKeyDown={grid ? nudge : undefined}
            onPointerDown={
              grid
                ? (event) => {
                    if (event.button !== 0 || !event.isPrimary) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    const marker = event.target.closest('[data-label]');
                    if (marker) select(items.find((item) => item.label === marker.dataset.label));
                    else pick(event);
                  }
                : undefined
            }
            onPointerMove={
              grid
                ? (event) => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId)) pick(event);
                  }
                : undefined
            }
          >
            {grid ? (
              <rect
                x={left}
                y={top}
                width={right - left}
                height={bottom - top}
                fill="transparent"
              />
            ) : (
              <>
                {items.map((item) => (
                  <path
                    key={item.label}
                    d={curve(item)}
                    fill="none"
                    stroke="var(--color-text-secondary)"
                    strokeWidth="1.6"
                    cursor="pointer"
                    onClick={() => select(item)}
                  />
                ))}
                <path
                  d={curve(selected)}
                  fill="none"
                  stroke={ink}
                  strokeWidth="3"
                  pointerEvents="none"
                />
              </>
            )}
            {items.map((item) => {
              const { label, pair } = item;
              const active = selected === item;
              const time = station ? duration : label === 'A' ? 4.4 : pair[1] > 0 ? 2.9 : 2.1;
              const [cx, cy] = grid ? [x(pair[0]), y(pair[1])] : sample(item, time);
              const description = station
                ? `${label}: speed change ${pair[0]} m/s, residual ${pair[1]} m`
                : `${label}: offset ${pair[0]} m, skew ${pair[1]}`;
              const choose = () => select(item);
              return (
                <g
                  key={label}
                  data-label={label}
                  role="button"
                  aria-label={description}
                  aria-pressed={active}
                  tabIndex={0}
                  onClick={choose}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      choose();
                    }
                  }}
                >
                  <title>{description}</title>
                  <circle cx={cx} cy={cy} r="12" fill="transparent" />
                  <circle
                    cx={cx}
                    cy={cy}
                    r="9"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    fill={active ? 'currentColor' : 'var(--color-background-surface)'}
                  />
                  <text
                    x={cx}
                    y={cy + 4.5}
                    textAnchor="middle"
                    fontWeight="bold"
                    fill={active ? 'var(--color-background-surface)' : 'currentColor'}
                  >
                    {label}
                  </text>
                </g>
              );
            })}
            {!selected.label && (
              <g pointerEvents="none" fill={ink}>
                {grid ? (
                  <>
                    <path
                      d={`M${x(a)} ${bottom}V${top}M${left} ${y(b)}H${right}`}
                      stroke={ink}
                      strokeDasharray="3 3"
                    />
                    <circle cx={x(a)} cy={y(b)} r="4" stroke="var(--color-background-surface)" />
                  </>
                ) : (
                  <circle cx={x(duration)} cy={y(selected.motion(duration).p)} r="4" />
                )}
              </g>
            )}
          </g>
        );
      }}
    </Chart>
  ));
}
export default function FrenetFigure() {
  const figure = useRef(null);
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const { width, height } = contentRect;
      setCompact(width >= 300 && height >= 172 ? false : height > width * 0.88 ? 'tall' : 'short');
    });
    observer.observe(figure.current.lastElementChild);
    return () => observer.disconnect();
  }, []);
  const [station, setStation] = useState(stations[0]);
  const [lateral, setLateral] = useState(laterals[1]);
  return (
    <figure className="frenet" ref={figure}>
      <Road compact={compact} station={station} lateral={lateral} />
      <Road compact={compact} curved station={station} lateral={lateral} />
      <Motion compact={compact} station items={stations} selected={station} select={setStation} />
      <Motion compact={compact} items={laterals} selected={lateral} select={setLateral} />
    </figure>
  );
}
