import { useState } from 'react';
import { axis, duration } from '../planner/quinticAxis.js';
import dictionary from '../planner/terminalStates.json' with { type: 'json' };

const speed = 10;
const stations = [2, 0, 11, 1].map((index, i) => {
  const [change, residual] = dictionary.longitudinal[index];
  const distance = duration * (speed + change / 2) + residual;
  return {
    label: 'ABCD'[i],
    pair: [change, residual],
    motion: axis(0, speed, 0, distance, speed + change),
  };
});
const laterals = [4, -4].flatMap((offset, i) =>
  [dictionary.skew[2], dictionary.skew[0]].map((skew, j) => ({
    label: String(2 * i + j + 1),
    pair: [offset, skew],
    motion: axis(0, 0, 0, offset, 0, skew),
  })),
);

const seconds = [0, 1, 2, 3, 4, 5];
const along = [0, 10, 20, 30, 40, 50, 60, 70];
const across = [-6, -4, -2, 0, 2, 4, 6];

// A second harmonic makes the first turn broader than the return bend.
function heading(s) {
  const phase = (2 * Math.PI * s) / along.at(-1);
  return 0.69 * Math.cos(phase) + 0.18 * Math.cos(2 * phase + 0.8);
}

// Integrate the unit tangent in 10 cm steps so station measures arc length.
const centerline = [[-31, 1]];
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

function Chart({ title, xTitle, yTitle, xTicks, yTicks, children }) {
  const scale = (ticks, start, end) => (value) =>
    start + ((value - ticks[0]) * (end - start)) / (ticks.at(-1) - ticks[0]);
  const x = scale(xTicks, 44, 332);
  const y = scale(yTicks, 158, 38);
  return (
    <svg viewBox="0 0 360 210" role="group" aria-label={title}>
      <text x="44" y="22" fontWeight="bold" fontSize="16">
        {title}
      </text>
      <g textAnchor="middle">
        {xTicks.map((t) => (
          <g key={t}>
            <path className="plot-rule" d={`M${x(t)} 38V158`} />
            <text x={x(t)} y="175">
              {t}
            </text>
          </g>
        ))}
        {yTicks.map((t) => (
          <g key={t}>
            <path className="plot-rule" d={`M44 ${y(t)}H332`} />
            <text textAnchor="end" x="38" y={y(t) + 4}>
              {t}
            </text>
          </g>
        ))}
        <text x="188" y="198">
          {xTitle}
        </text>
        <text transform="translate(14 98) rotate(-90)">{yTitle}</text>
      </g>
      {children(x, y)}
    </svg>
  );
}

function Road({ curved, station, lateral }) {
  return (
    <Chart
      title={curved ? 'Cartesian' : 'Frenet'}
      xTitle={curved ? 'x (m)' : 'Station s (m)'}
      yTitle={curved ? 'y (m)' : 'Offset d (m)'}
      xTicks={curved ? [-36, -18, 0, 18, 36] : along}
      yTicks={curved ? [-15, -10, -5, 0, 5, 10, 15] : across}
    >
      {(x, y) => {
        function point(s, d) {
          const [u, v] = curved ? cartesian(s, d) : [s, d];
          return [x(u), y(v)];
        }
        const position = (t) => point(station.motion(t).p, lateral.motion(t).p);
        return (
          <>
            <g fill="none" stroke="var(--color-fit-linear)">
              {along.map((s) => (
                <path key={s} d={`M${point(s, -6)}L${point(s, 6)}`} />
              ))}
              {across.map((d) => (
                <path
                  key={d}
                  strokeWidth={d === 0 ? 2 : 1}
                  strokeDasharray={d === 0 ? '5 3' : undefined}
                  d={line(70, (s) => point(s, d))}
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

function Motion({ station = false, items, selected, select }) {
  const timeAxes = station
    ? { title: 'Station over time', yTitle: 'Station s (m)', yTicks: along }
    : { title: 'Lateral motion over time', yTitle: 'Offset d (m)', yTicks: [-4, -2, 0, 2, 4] };
  const pairAxes = station
    ? {
        title: 'Station offsets',
        xTitle: 'Speed change (m/s)',
        yTitle: 'Residual (m)',
        xTicks: [-10, -6, -2, 2, 6],
        yTicks: [-6, -3, 0, 3, 6],
      }
    : {
        title: 'Lateral offsets and skews',
        xTitle: 'Final offset (m)',
        yTitle: 'Skew',
        xTicks: [-6, -4, -2, 0, 2, 4, 6],
        yTicks: [-0.4, -0.2, 0, 0.2, 0.4, 0.6],
      };
  return [false, true].map((grid) => (
    <Chart
      key={String(grid)}
      {...(grid ? pairAxes : { ...timeAxes, xTitle: 'Time (s)', xTicks: seconds })}
    >
      {(x, y) =>
        items.map((item) => {
          const { label, pair, motion } = item;
          const active = selected === item;
          const sample = (t) => [x(t), y(motion(t).p)];
          const [cx, cy] = grid
            ? [x(pair[0]), y(pair[1])]
            : sample(station ? duration : pair[1] > 0 ? 2.9 : 2.1);
          const description = station
            ? `${label}: speed change ${pair[0]} m/s, residual ${pair[1]} m`
            : `${label}: offset ${pair[0]} m, skew ${pair[1]}`;
          const choose = () => select(item);
          return (
            <g
              key={label}
              role="button"
              aria-label={description}
              aria-pressed={active}
              tabIndex={0}
              onClick={choose}
              onPointerEnter={(event) => {
                if (event.pointerType === 'mouse') choose();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  choose();
                }
              }}
            >
              <title>{description}</title>
              {!grid && (
                <path
                  d={line(duration, sample)}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={active ? 3 : 1.6}
                />
              )}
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
        })
      }
    </Chart>
  ));
}

export default function FrenetFigure() {
  const [station, setStation] = useState(stations[1]);
  const [lateral, setLateral] = useState(laterals[0]);
  return (
    <figure className="frenet">
      <Road station={station} lateral={lateral} />
      <Road curved station={station} lateral={lateral} />
      <Motion station items={stations} selected={station} select={setStation} />
      <Motion items={laterals} selected={lateral} select={setLateral} />
    </figure>
  );
}
