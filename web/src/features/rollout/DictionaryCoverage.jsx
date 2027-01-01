import { Button } from '@astryxdesign/core/Button';
import { Download } from 'lucide-react';
import bundleUrl from './trajectory-dictionaries.zip?url';
import report from './terminalCoverage.json';

const { sizes, timing_counts: skewCounts, threshold_m: threshold, keeping, changing } = report;
const groups = [
  { label: 'Lane keeping', data: keeping, color: 'var(--color-text-primary)' },
  { label: 'Lane changes', data: changing, color: 'var(--color-text-accent)', dash: '6 4' },
];
const formatCount = (value) => value.toLocaleString('en-US');
const percent = (count, total) => ((100 * count) / total).toFixed(1) + '%';
const x = (index) => 58 + (418 * index) / (sizes.length - 1);
const y = (fraction) => 180 - fraction * 164;

function CoveragePlot({ index, onChange }) {
  const last = sizes.length - 1;
  const select = (value) => onChange(Math.max(0, Math.min(last, value)));

  function selectAtPointer(event) {
    const svg = event.currentTarget;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      svg.getScreenCTM().inverse(),
    );
    select(Math.round((point.x - x(0)) / (x(1) - x(0))));
  }

  function onKeyDown(event) {
    const next = {
      ArrowLeft: index - 1,
      ArrowDown: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    select(next);
  }

  return (
    <svg
      viewBox="0 0 500 230"
      role="slider"
      tabIndex={0}
      aria-label="Dictionary size"
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={index}
      aria-valuetext={`${sizes[index]} station offsets × ${skewCounts[index]} lateral skews`}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        selectAtPointer(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) selectAtPointer(event);
      }}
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
        <text key={size} x={x(i)} y="201" textAnchor="middle" fontWeight={i === index ? 700 : 400}>
          {size}×{skewCounts[i]}
        </text>
      ))}
      <text x="272" y="225" textAnchor="middle">
        Station offsets × lateral skews
      </text>
      <line
        x1={x(index)}
        x2={x(index)}
        y1={y(1)}
        y2={y(0)}
        stroke="var(--color-text-secondary)"
        strokeWidth="2.5"
      />
      {groups.map(({ label, color, dash, data }) => (
        <g key={label}>
          <polyline
            points={data.matches.map((count, i) => `${x(i)},${y(count / data.windows)}`).join(' ')}
            stroke={color}
            fill="none"
            strokeWidth="3"
            strokeDasharray={dash}
          />
          {sizes.map((size, i) => (
            <circle
              key={size}
              cx={x(i)}
              cy={y(data.matches[i] / data.windows)}
              r={i === index ? 6 : 4}
              fill={color}
            >
              <title>{`${size}×${skewCounts[i]} · ${label} ${percent(data.matches[i], data.windows)}`}</title>
            </circle>
          ))}
        </g>
      ))}
      <g transform={`translate(${x(index)} 165)`} aria-hidden="true">
        <rect x="-13" y="-10" width="26" height="20" rx="5" fill="var(--color-text-secondary)" />
        <path
          d="M -5 -5 V 5 M 0 -5 V 5 M 5 -5 V 5"
          stroke="var(--color-background-surface)"
          strokeWidth="2"
        />
      </g>
    </svg>
  );
}

export default function DictionaryCoverage({ index, onChange }) {
  const matched = keeping.matches[index] + changing.matches[index];
  const total = keeping.windows + changing.windows;
  return (
    <figure className="dictionary-coverage">
      <figcaption>
        <span>Corpus coverage · {threshold} m limit</span>
        <strong role="status">{percent(matched, total)}</strong>
      </figcaption>
      <CoveragePlot index={index} onChange={onChange} />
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
                  strokeWidth="3"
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
