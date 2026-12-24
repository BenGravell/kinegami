import { Card } from '@astryxdesign/core/Card';
import { plannerCostTerms } from './costTerms.js';

const chartWidth = 210;
const slotWidth = chartWidth / plannerCostTerms.length;
const plotTop = 5;
const plotHeight = 100;
const trackWidth = slotWidth - 16;
const trackLeft = -trackWidth / 2;
const trackRight = trackWidth / 2;
const dotRadius = 2.2;
const caretDepth = 6;
const caretOuterHalfHeight = dotRadius + caretDepth / Math.tan(Math.PI / 3);
const caretPoints = [trackLeft, trackRight].map((inner) => {
  const outer = inner + Math.sign(inner) * caretDepth;
  return `${inner},${-dotRadius} ${outer},${-caretOuterHalfHeight} ${outer},${caretOuterHalfHeight} ${inner},${dotRadius}`;
});
const swarmLanes = [0, -5, 5, -10, 10, -15, 15];
const iconSize = 32;
const contribution = (path, term) => path.costTerms[term] * (term === 'progress' ? 1 : -1);
const format = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});

function swarmDots(paths, term, position) {
  const bins = new Map();
  for (const path of paths) {
    const value = contribution(path, term);
    const y = position(value);
    const bin = Math.round(y / 5);
    if (!bins.has(bin)) bins.set(bin, []);
    bins.get(bin).push({ path, value, y });
  }

  return Array.from(bins, ([bin, points]) => {
    const count = Math.min(points.length, swarmLanes.length);
    return Array.from({ length: count }, (_, index) => {
      const start = Math.floor((index * points.length) / count);
      const end = Math.floor(((index + 1) * points.length) / count);
      const group = points.slice(start, end);
      const middle = group[Math.floor(group.length / 2)];
      const range = group.reduce(
        ([min, max], point) => [Math.min(min, point.value), Math.max(max, point.value)],
        [middle.value, middle.value],
      );
      return {
        key: `${bin}-${index}`,
        path: middle.path,
        x: swarmLanes[index],
        y: middle.y,
        count: group.length,
        range,
      };
    });
  }).flat();
}

export default function CostSwarm({ selected, candidates, costColors }) {
  const paths = candidates.filter((path) => path !== selected);

  return (
    <Card className="highway-chart-card" variant="muted" padding={2}>
      <span className="highway-metric-label">Costs</span>
      <svg
        className="highway-cost-chart"
        viewBox={`0 0 ${chartWidth} 140`}
        role="img"
        aria-label={
          selected
            ? `Trajectory score contributions. Selected trajectory: ${plannerCostTerms.map(({ term, label }) => `${label} ${format.format(contribution(selected, term))}`).join(', ')}.`
            : 'Trajectory score contributions. Play the simulation to see candidates.'
        }
      >
        {plannerCostTerms.map(({ label, term, limit, Icon }, index) => {
          const center = (index + 0.5) * slotWidth;
          const position = (value) => {
            const magnitude = Math.max(0, Math.min(limit, term === 'progress' ? value : -value));
            const fraction =
              term === 'progress'
                ? 1 - magnitude / limit
                : Math.log1p(magnitude) / Math.log1p(limit);
            return plotTop + 5 + fraction * (plotHeight - 10);
          };
          const value = selected ? contribution(selected, term) : null;
          const primaryY = value === null ? null : position(value);
          const dots = swarmDots(paths, term, position);
          return (
            <g key={term} data-cost-term={term} transform={`translate(${center} 0)`}>
              <title>{label}</title>
              <rect
                className="highway-cost-track"
                x={trackLeft}
                y={plotTop}
                width={trackWidth}
                height={plotHeight}
              />
              {dots.map(({ key, path, x, y, count, range }) => (
                <circle
                  key={key}
                  className="highway-cost-dot"
                  cx={x}
                  cy={y}
                  r={dotRadius}
                  data-count={count}
                  fill={`color-mix(in srgb, ${costColors.get(path)} 84%, var(--color-text-primary))`}
                >
                  <title>
                    {count === 1 ? '1 candidate' : `${count} candidates`} · {label}{' '}
                    {format.format(range[0])}
                    {range[0] !== range[1] && ` to ${format.format(range[1])}`}
                  </title>
                </circle>
              ))}
              {primaryY !== null && (
                <g className="highway-cost-primary" transform={`translate(0 ${primaryY})`}>
                  <title>
                    Selected · {label} {format.format(value)}
                  </title>
                  {caretPoints.map((points) => (
                    <polygon key={points} className="highway-cost-caret" points={points} />
                  ))}
                </g>
              )}
              <Icon
                x={-iconSize / 2}
                y={plotTop + plotHeight + 3}
                size={iconSize}
                aria-hidden="true"
              />
            </g>
          );
        })}
      </svg>
    </Card>
  );
}
