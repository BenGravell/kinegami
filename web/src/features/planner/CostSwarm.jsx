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
    bins.get(bin).push({ path, y });
  }

  const dots = [];
  for (const [bin, points] of bins) {
    const count = Math.min(points.length, swarmLanes.length);
    for (let i = 0; i < count; i++) {
      const start = Math.floor((i * points.length) / count);
      const end = Math.floor(((i + 1) * points.length) / count);
      const middle = points[Math.floor((start + end) / 2)];
      dots.push({
        key: bin * swarmLanes.length + i,
        path: middle.path,
        x: swarmLanes[i],
        y: middle.y,
        count: end - start,
      });
    }
  }
  return dots;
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
        {plannerCostTerms.map(({ term, limit, Icon }, index) => {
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
              <rect
                className="highway-cost-track"
                x={trackLeft}
                y={plotTop}
                width={trackWidth}
                height={plotHeight}
              />
              {dots.map((dot) => (
                <circle
                  key={dot.key}
                  className="highway-cost-dot"
                  cx={dot.x}
                  cy={dot.y}
                  r={dotRadius}
                  data-count={dot.count}
                  fill={`color-mix(in srgb, ${costColors.get(dot.path)} 84%, var(--color-text-primary))`}
                />
              ))}
              {primaryY !== null && (
                <g className="highway-cost-primary" transform={`translate(0 ${primaryY})`}>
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
