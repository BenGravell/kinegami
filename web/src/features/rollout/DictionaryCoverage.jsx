import { Button } from '@astryxdesign/core/Button';
import { Download } from 'lucide-react';
import bundleUrl from './trajectory-dictionaries.zip?url';
import report from './terminalCoverage.json';

const {
  sizes,
  timing_counts: skewCounts,
  default_size: defaultSize,
  threshold_m: threshold,
  keeping,
  changing,
} = report;
const groups = [
  { label: 'Lane keeping', data: keeping, color: 'var(--color-text-primary)' },
  { label: 'Lane changes', data: changing, color: 'var(--color-text-accent)', dash: '6 4' },
];
const formatCount = (value) => value.toLocaleString('en-US');
const percent = (count, total) => ((100 * count) / total).toFixed(1) + '%';
const x = (index) => 58 + (418 * index) / (sizes.length - 1);
const y = (fraction) => 180 - fraction * 164;

function CoveragePlot() {
  const defaultX = x(sizes.indexOf(defaultSize));
  return (
    <svg
      viewBox="0 0 500 230"
      role="img"
      aria-label={`Corpus coverage by dictionary size with a ${threshold} m maximum position error`}
    >
      {[0, 0.25, 0.5, 0.75, 1].map((fraction) => (
        <g key={fraction}>
          <line
            x1={x(0)}
            x2={x(sizes.length - 1)}
            y1={y(fraction)}
            y2={y(fraction)}
            stroke="var(--color-border)"
          />
          <text x={x(0) - 7} y={y(fraction)} textAnchor="end" dominantBaseline="middle">
            {fraction * 100}%
          </text>
        </g>
      ))}
      {sizes.map((size, i) => (
        <text
          key={size}
          x={x(i)}
          y="201"
          textAnchor="middle"
          fontWeight={size === defaultSize ? 700 : 400}
        >
          {size}×{skewCounts[i]}
        </text>
      ))}
      <text x="272" y="225" textAnchor="middle">
        Station offsets × lateral skews
      </text>
      <line x1={defaultX} x2={defaultX} y1={y(1)} y2={y(0)} stroke="var(--color-text-secondary)" />
      {groups.map(({ label, color, dash, data }) => (
        <g key={label}>
          <polyline
            points={data.matches.map((count, i) => `${x(i)},${y(count / data.windows)}`).join(' ')}
            stroke={color}
            fill="none"
            strokeWidth="2"
            strokeDasharray={dash}
          />
          {sizes.map((size, i) => (
            <circle
              key={size}
              cx={x(i)}
              cy={y(data.matches[i] / data.windows)}
              r={size === defaultSize ? 5 : 3}
              fill={color}
            >
              <title>{`${size}×${skewCounts[i]} · ${label} ${percent(data.matches[i], data.windows)}`}</title>
            </circle>
          ))}
        </g>
      ))}
    </svg>
  );
}

export default function DictionaryCoverage() {
  const index = sizes.indexOf(defaultSize);
  const matched = keeping.matches[index] + changing.matches[index];
  const total = keeping.windows + changing.windows;
  return (
    <figure className="dictionary-coverage">
      <figcaption>
        <span>Corpus coverage · {threshold} m limit</span>
        <strong role="status">{percent(matched, total)}</strong>
        <span>
          {defaultSize} station offsets × {skewCounts[index]} lateral skews
          <br />
          {formatCount(matched)} of {formatCount(total)} windows
        </span>
      </figcaption>
      <CoveragePlot />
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
      <Button
        label="Download models + decoder"
        icon={<Download aria-hidden="true" />}
        href={bundleUrl}
        download="trajectory-dictionaries.zip"
        size="sm"
      />
    </figure>
  );
}
