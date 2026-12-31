import { useState } from 'react';
import { Slider } from '@astryxdesign/core/Slider';
import report from './terminalCoverage.json';

const { thresholds, keeping, changing } = report;
const groups = [
  { label: 'Lane keeping', data: keeping, color: 'var(--color-text-primary)' },
  { label: 'Lane changes', data: changing, color: 'var(--color-text-accent)', dash: '6 4' },
];
const formatCount = (value) => value.toLocaleString('en-US');
const percent = (count, total) => ((100 * count) / total).toFixed(1) + '%';
const x = (metres) => 58 + metres * 85.4;
const y = (fraction) => 198 - fraction * 182;
const marks = thresholds.filter(Number.isInteger).map((value) => ({ value }));

function CoveragePlot({ index }) {
  const cutoff = x(thresholds[index]);
  return (
    <svg
      viewBox="0 0 500 230"
      role="img"
      aria-label="Percentage of held-out paths covered by maximum position error in metres"
    >
      {[0, 0.25, 0.5, 0.75, 1].map((fraction) => (
        <g key={fraction}>
          <line
            x1={x(0)}
            x2={x(5)}
            y1={y(fraction)}
            y2={y(fraction)}
            stroke="var(--color-border)"
          />
          <text x={x(0) - 7} y={y(fraction)} textAnchor="end" dominantBaseline="middle">
            {fraction * 100}%
          </text>
        </g>
      ))}
      {marks.map(({ value }) => (
        <text key={value} x={x(value)} y="219" textAnchor="middle">
          {value} m
        </text>
      ))}
      <line x1={cutoff} x2={cutoff} y1={y(1)} y2={y(0)} stroke="var(--color-text-secondary)" />
      {groups.map(({ label, color, dash, data }) => (
        <g key={label}>
          <polyline
            points={data.matches
              .map((count, i) => `${x(thresholds[i])},${y(count / data.windows)}`)
              .join(' ')}
            stroke={color}
            fill="none"
            strokeWidth="2"
            strokeDasharray={dash}
          />
          <circle cx={cutoff} cy={y(data.matches[index] / data.windows)} r="4" fill={color} />
        </g>
      ))}
    </svg>
  );
}

export default function DictionaryCoverage() {
  const [index, setIndex] = useState(thresholds.indexOf(2));
  const matched = keeping.matches[index] + changing.matches[index];
  const total = keeping.windows + changing.windows;
  const tolerance = thresholds[index].toFixed(1) + ' m';
  return (
    <figure className="dictionary-coverage">
      <figcaption>
        <span>Corpus coverage</span>
        <strong role="status">{percent(matched, total)}</strong>
        <span>
          {formatCount(matched)} of {formatCount(total)} windows
        </span>
      </figcaption>
      <CoveragePlot index={index} />
      <dl>
        {groups.map(({ label, data, color, dash }) => (
          <section key={label}>
            <dt>
              <svg width="24" height="10" aria-hidden="true">
                <line
                  x1="0"
                  x2="24"
                  y1="5"
                  y2="5"
                  stroke={color}
                  strokeDasharray={dash}
                  strokeWidth="2"
                />
              </svg>
              {label}
            </dt>
            <dd>{percent(data.matches[index], data.windows)}</dd>
            <dd>
              {formatCount(data.matches[index])} of {formatCount(data.windows)}
            </dd>
          </section>
        ))}
      </dl>
      <section className="candidate-speed">
        <section className="playback-slider">
          <Slider
            label="Maximum position error"
            min={0}
            max={5}
            step={0.1}
            marks={marks}
            value={thresholds[index]}
            onChange={(value) => setIndex(Math.round(value * 10))}
            formatValue={(value) => value.toFixed(1) + ' m'}
            valueDisplay="none"
          />
        </section>
        <output className="playback-time candidate-speed-value">{tolerance}</output>
      </section>
    </figure>
  );
}
