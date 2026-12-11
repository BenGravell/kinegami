import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ToggleButton, ToggleButtonGroup } from '@astryxdesign/core/ToggleButton';
import { Eye, EyeOff, Route, SlidersHorizontal, X } from 'lucide-react';
import bankUrl from '../../data/models/continuous-speed-bank.json?url';
import { loadStoryJson } from './preloadStory.js';
import { oceanColor } from './ocean.js';
import { carLength, carSprite, carWidth, sceneGridSpacing } from './carSprite.js';
import {
  initialHighway,
  randomHighway,
  roadCenter,
  roadHalfWidth,
  speedLimit,
  stepHighway,
  trafficPose,
} from './roadPlanner.js';

function Car({ pose, highlighted = false }) {
  const sx = carLength / carSprite.width;
  const sy = carWidth / carSprite.height;
  return (
    <g transform={`translate(${pose.x} ${pose.y}) rotate(${(pose.heading * 180) / Math.PI})`}>
      <rect
        x={-carLength / 2}
        y={-carWidth / 2}
        width={carLength}
        height={carWidth}
        rx={carSprite.bodyRadius * sx}
        fill={highlighted ? 'var(--color-text-accent)' : 'var(--color-text-secondary)'}
      />
      <rect
        x={-carLength / 2 + carSprite.windowX * sx}
        y={-carWidth / 2 + carSprite.windowY * sy}
        width={carSprite.windowWidth * sx}
        height={carSprite.windowHeight * sy}
        rx={carSprite.windowRadius * sx}
        fill="white"
        fillOpacity="0.65"
      />
    </g>
  );
}

function predictionRibbon(points, heading) {
  if (!points.length) return '';
  const first = points[0];
  const last = points.at(-1);
  const direction = (from, to) => {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const length = Math.hypot(dx, dy);
    return length > 1e-6 ? [dx / length, dy / length] : [Math.cos(heading), Math.sin(heading)];
  };
  const next =
    points.find((point) => Math.hypot(point[0] - first[0], point[1] - first[1]) > 1e-6) ?? first;
  const previous =
    points.findLast((point) => Math.hypot(point[0] - last[0], point[1] - last[1]) > 1e-6) ?? last;
  const startDirection = direction(first, next);
  const endDirection = direction(previous, last);
  const extension = (carLength - carWidth) / 2;
  return [
    [first[0] - startDirection[0] * extension, first[1] - startDirection[1] * extension],
    ...points,
    [last[0] + endDirection[0] * extension, last[1] + endDirection[1] * extension],
  ]
    .map((point) => point.join(','))
    .join(' ');
}

const simulationIntervalMs = 100;
const accelerationTrailSamples = 2500 / simulationIntervalMs;
const speedGaugeMax = speedLimit * 1.25;

function PlannerMetrics({ ego, terms, candidates, trail }) {
  const rows = [
    ['Progress', 'progress', 100],
    ['Road Safety', 'roadPenalty', 50000],
    ['Traffic Safety', 'trafficPenalty', 50000],
    ['Speed Limit', 'speedLimitPenalty', 100],
  ];
  const longitudinal = (ego.longitudinalAcceleration ?? 0) / 9.81;
  const lateral = (ego.lateralAcceleration ?? 0) / 9.81;
  const clamp = (value) => Math.max(-1, Math.min(1, value));
  const costBarFraction = (value, term, limit) => {
    const fraction = Math.max(0, Math.min(1, value / limit));
    return term === 'progress' ? fraction : 1 - fraction;
  };
  return (
    <>
      <Card className="highway-chart-card" variant="muted" padding={2}>
        <span className="highway-metric-label">Acceleration</span>
        <svg
          className="highway-gg-chart"
          viewBox="0 0 210 120"
          role="img"
          aria-label={`Acceleration: longitudinal ${longitudinal.toFixed(2)} g, lateral ${lateral.toFixed(2)} g. Plot limits ±1 g.`}
        >
          <rect x="55" y="5" width="100" height="100" fill="white" stroke="var(--color-border)" />
          {[12.5, 25, 37.5, 50].map((radius) => (
            <circle
              key={radius}
              cx="105"
              cy="55"
              r={radius}
              fill="none"
              stroke="var(--color-border)"
            />
          ))}
          <path d="M55 55h100 M105 5v100" stroke="var(--color-border)" />
          {trail.map((point, index) => (
            <circle
              key={index}
              cx={105 + clamp(point.lateral) * 50}
              cy={55 - clamp(point.longitudinal) * 50}
              r="3"
              fill="var(--color-text-secondary)"
              opacity={1 - (trail.length - index) / accelerationTrailSamples}
            />
          ))}
          <circle
            cx={105 + clamp(lateral) * 50}
            cy={55 - clamp(longitudinal) * 50}
            r="5"
            fill="var(--color-text-accent)"
          />
          <text x="105" y="118" textAnchor="middle">
            Lateral
          </text>
          <text x="45" y="55" textAnchor="middle" transform="rotate(-90 45 55)">
            Longitudinal
          </text>
          <text x="49" y="9" textAnchor="end">
            +1g
          </text>
          <text x="49" y="105" textAnchor="end">
            −1g
          </text>
          <text x="55" y="115" textAnchor="middle">
            −1g
          </text>
          <text x="155" y="115" textAnchor="middle">
            +1g
          </text>
        </svg>
      </Card>
      <Card className="highway-chart-card" variant="muted" padding={2}>
        <span className="highway-metric-label">Cost Terms</span>
        <svg
          className="highway-cost-chart"
          viewBox="0 0 280 120"
          role="img"
          aria-label="Cost terms for the selected trajectory and candidate trajectories; higher bars indicate more progress or lower penalties. Fixed limits are 100 for progress and speed limit penalty, and 50,000 for each safety penalty"
        >
          {rows.map(([label, term, limit], index) => (
            <g key={label} transform={`translate(${index * 70} 0)`}>
              <rect x="2" y="16" width="66" height="80" fill="white" />
              <rect
                x="2"
                y={96 - 80 * (terms ? costBarFraction(terms[term], term, limit) : 0)}
                width="66"
                height={80 * (terms ? costBarFraction(terms[term], term, limit) : 0)}
                fill="var(--color-text-accent)"
              />
              {candidates.map((path, candidateIndex) => {
                const y = 96 - 80 * costBarFraction(path.costTerms[term], term, limit);
                return (
                  <line
                    key={candidateIndex}
                    x1="35"
                    x2="68"
                    y1={y}
                    y2={y}
                    stroke="black"
                    strokeWidth="0.5"
                  />
                );
              })}
              <text x="35" y="105" textAnchor="middle">
                {label.split(' ').map((word, wordIndex) => (
                  <tspan key={word} x="35" dy={wordIndex === 0 ? 0 : 11}>
                    {word}
                  </tspan>
                ))}
              </text>
            </g>
          ))}
        </svg>
      </Card>
    </>
  );
}

function Simulation({ bank, running, randomized }) {
  const [state, setState] = useState(randomized ? randomHighway : initialHighway);
  const [viewWidth, setViewWidth] = useState(80);
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const [visibility, setVisibility] = useState({
    grid: true,
    road: true,
    predictions: true,
    candidates: true,
    selected: true,
    actors: true,
    ego: true,
    collisions: true,
  });
  const figure = useRef(null);
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(
      () =>
        setState((current) => ({
          ...stepHighway(bank, current),
          accelerationTrail: [
            ...(current.accelerationTrail ?? []),
            {
              longitudinal: (current.ego.longitudinalAcceleration ?? 0) / 9.81,
              lateral: (current.ego.lateralAcceleration ?? 0) / 9.81,
            },
          ].slice(-(accelerationTrailSamples - 1)),
        })),
      simulationIntervalMs,
    );
    return () => window.clearInterval(timer);
  }, [bank, running]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setViewWidth((110 * width) / height);
    });
    observer.observe(figure.current);
    return () => observer.disconnect();
  }, []);

  const { ego, traffic, plan, road } = state;
  const speedFraction = Math.max(0, Math.min(1, ego.speed / speedGaugeMax));
  const speedAngle = ((135 + speedFraction * 270) * Math.PI) / 180;
  const visiblePaths = plan ? [...plan.elites, ...plan.hybrids] : [];
  const costColors = new Map();
  if (visiblePaths.length) {
    const scores = visiblePaths.map((path) => path.score).sort((a, b) => b - a);
    const bestScore = scores[0];
    const logRange = Math.log1p(bestScore - scores.at(-1));
    for (let first = 0; first < scores.length;) {
      let end = first + 1;
      while (end < scores.length && scores[end] === scores[first]) end++;
      const percentile = scores.length > 1 ? (first + end - 1) / (2 * (scores.length - 1)) : 0;
      const logCost = logRange ? Math.log1p(bestScore - scores[first]) / logRange : 0;
      costColors.set(scores[first], oceanColor((percentile + logCost) / 2));
      first = end;
    }
  }
  const left = ego.x - 20;
  const roadY = roadCenter(ego.x, road);
  const roadPoints = Array.from({ length: 151 }, (_, index) => {
    const x = left + index;
    return `${x},${roadCenter(x, road)}`;
  }).join(' ');
  const firstDash = Math.floor(left / 4) * 4;
  const laneDashes = Array.from({ length: 29 }, (_, index) => {
    const start = firstDash + index * 4;
    return Array.from({ length: 5 }, (_, point) => {
      const x = start + point * 0.5;
      return `${x},${roadCenter(x, road)}`;
    }).join(' ');
  });
  const gridSpacing = sceneGridSpacing;
  const gridX = Math.floor(left / gridSpacing) * gridSpacing;
  const gridY = Math.floor((roadY - viewWidth / 2) / gridSpacing) * gridSpacing;
  const visibilityControls = (
    <div className="highway-visibility">
      <ToggleButtonGroup
        className="highway-visibility-group"
        label="Scene visibility"
        type="multiple"
        orientation="vertical"
        size="sm"
        value={Object.keys(visibility).filter((key) => visibility[key])}
        onChange={(selected) =>
          setVisibility((current) =>
            Object.fromEntries(Object.keys(current).map((key) => [key, selected.includes(key)])),
          )
        }
      >
        {[
          ['ego', 'Ego'],
          ['selected', 'Planned trajectory'],
          ['candidates', 'Candidate trajectories'],
          ['actors', 'Actors'],
          ['predictions', 'Actor predictions'],
          ['road', 'Road'],
          ['grid', 'Grid'],
          ['collisions', 'Collisions'],
        ].map(([key, label]) => (
          <ToggleButton
            key={key}
            className="highway-visibility-toggle"
            value={key}
            label={label}
            icon={<EyeOff size={15} />}
            pressedIcon={<Eye size={15} />}
          />
        ))}
      </ToggleButtonGroup>
    </div>
  );
  return (
    <section
      className={`highway-panel${visibilityOpen ? ' visibility-open' : ''}`}
      aria-label="Neighborhood driving simulation"
    >
      <header className="highway-controls">
        <div className="highway-metrics">
          <Card className="highway-kpi" variant="muted" padding={2}>
            <svg className="highway-speed-gauge" viewBox="0 0 48 48" aria-hidden="true">
              <circle cx="24" cy="24" r="19" fill="white" />
              <circle className="highway-speed-track" cx="24" cy="24" r="19" pathLength="100" />
              <circle
                className="highway-speed-fill"
                cx="24"
                cy="24"
                r="19"
                pathLength="100"
                strokeDasharray={`${speedFraction * 75} 100`}
              />
              {Array.from({ length: Math.floor(speedGaugeMax / 5) + 1 }, (_, index) => {
                const angle = ((135 + ((index * 5) / speedGaugeMax) * 270) * Math.PI) / 180;
                return (
                  <line
                    key={index}
                    x1={24 + 14 * Math.cos(angle)}
                    y1={24 + 14 * Math.sin(angle)}
                    x2={24 + 16 * Math.cos(angle)}
                    y2={24 + 16 * Math.sin(angle)}
                    stroke="currentColor"
                    strokeWidth="1"
                  />
                );
              })}
              <line
                x1="24"
                y1="24"
                x2={24 + 19 * Math.cos(speedAngle)}
                y2={24 + 19 * Math.sin(speedAngle)}
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <circle cx="24" cy="24" r="2" fill="currentColor" />
            </svg>
            <div className="highway-kpi-copy">
              <span className="highway-metric-label">Speed</span>
              <strong>
                {Math.round(ego.speed)} <small>m/s</small>
              </strong>
            </div>
          </Card>
          <Card className="highway-kpi" variant="muted" padding={2}>
            <span className="highway-kpi-icon" aria-hidden="true">
              <Route size={21} />
            </span>
            <div className="highway-kpi-copy">
              <span className="highway-metric-label">Distance Travelled</span>
              <strong>
                {Math.round(state.distance).toLocaleString()} <small>m</small>
              </strong>
            </div>
          </Card>
          <PlannerMetrics
            ego={ego}
            terms={plan?.best.costTerms}
            candidates={visiblePaths}
            trail={state.accelerationTrail ?? []}
          />
        </div>
        <span className="highway-collision-status" role="status">
          {state.collision ? 'Collision' : ''}
        </span>
      </header>
      <figure className="highway-figure" ref={figure}>
        <svg
          viewBox={`${roadY - viewWidth / 2} ${-left - 110} ${viewWidth} 110`}
          preserveAspectRatio="none"
          role="img"
          aria-label="Top-down curving neighborhood street with candidate trajectories, selected trajectory and moving traffic"
        >
          <g transform="rotate(-90)">
            <rect
              x={left}
              y={roadY - viewWidth / 2}
              width="110"
              height={viewWidth}
              fill="var(--color-background-muted)"
            />
            {visibility.grid && (
              <g stroke="var(--color-text-secondary)" strokeWidth="0.06" opacity="0.18">
                {Array.from({ length: Math.ceil(110 / gridSpacing) + 2 }, (_, index) => (
                  <line
                    key={`x${index}`}
                    x1={gridX + index * gridSpacing}
                    x2={gridX + index * gridSpacing}
                    y1={roadY - viewWidth / 2}
                    y2={roadY + viewWidth / 2}
                  />
                ))}
                {Array.from({ length: Math.ceil(viewWidth / gridSpacing) + 2 }, (_, index) => (
                  <line
                    key={`y${index}`}
                    x1={left}
                    x2={left + 110}
                    y1={gridY + index * gridSpacing}
                    y2={gridY + index * gridSpacing}
                  />
                ))}
              </g>
            )}
            {visibility.road && (
              <>
                <polyline
                  points={roadPoints}
                  fill="none"
                  stroke="var(--color-border)"
                  strokeWidth={roadHalfWidth * 2 + 0.5}
                  strokeLinejoin="round"
                />
                <polyline
                  points={roadPoints}
                  fill="none"
                  stroke="var(--color-background-surface)"
                  strokeWidth={roadHalfWidth * 2}
                  strokeLinejoin="round"
                />
                {laneDashes.map((points, index) => (
                  <polyline
                    key={firstDash + index * 4}
                    points={points}
                    fill="none"
                    stroke="var(--color-text-secondary)"
                    strokeWidth="0.12"
                  />
                ))}
              </>
            )}
            {visibility.predictions &&
              plan?.predictions.map((points, index) => (
                <polyline
                  key={index}
                  points={predictionRibbon(points, trafficPose(traffic[index], road).heading)}
                  fill="none"
                  stroke="var(--color-text-secondary)"
                  strokeWidth={carWidth}
                  strokeLinecap="square"
                  strokeLinejoin="round"
                  opacity="0.16"
                />
              ))}
            {visibility.candidates &&
              visiblePaths.map((path, index) => (
                <polyline
                  key={index}
                  points={path.points.map((point) => point.join(',')).join(' ')}
                  fill="none"
                  stroke={costColors.get(path.score)}
                  strokeWidth="0.1"
                  opacity="0.65"
                />
              ))}
            {visibility.selected && plan?.best && (
              <polyline
                points={plan.best.points.map((point) => point.join(',')).join(' ')}
                fill="none"
                stroke="var(--color-text-accent)"
                strokeWidth="0.3"
              />
            )}
            {visibility.actors &&
              traffic.map((actor, index) => <Car key={index} pose={trafficPose(actor, road)} />)}
            {visibility.ego && <Car pose={ego} highlighted />}
            {visibility.collisions &&
              state.collisions?.map((collision, index) => (
                <circle
                  key={index}
                  cx={collision.x}
                  cy={collision.y}
                  r="2"
                  fill="#e00000"
                  fillOpacity="0.35"
                  stroke="#e00000"
                  strokeWidth="0.3"
                />
              ))}
          </g>
        </svg>
        <Button
          className="highway-visibility-trigger"
          label="Scene visibility"
          icon={<SlidersHorizontal size={16} />}
          aria-expanded={visibilityOpen}
          aria-controls="scene-visibility-panel"
          onClick={() => setVisibilityOpen(true)}
        />
      </figure>
      <div
        className="highway-visibility-mobile"
        onKeyDown={(event) => {
          if (event.key === 'Escape') setVisibilityOpen(false);
        }}
      >
        <aside
          id="scene-visibility-panel"
          className="highway-visibility-drawer"
          aria-label="Scene visibility"
          inert={!visibilityOpen}
        >
          <div className="highway-visibility-drawer-header">
            <strong>Scene visibility</strong>
            <IconButton
              label="Close scene visibility"
              icon={<X size={16} />}
              size="sm"
              onClick={() => setVisibilityOpen(false)}
            />
          </div>
          {visibilityControls}
        </aside>
      </div>
      <div className="highway-visibility-desktop">{visibilityControls}</div>
    </section>
  );
}

export default function HighwayPlanner({ running, randomized }) {
  const [bank, setBank] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    loadStoryJson(bankUrl)
      .then((value) => {
        if (active) setBank(value);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, []);
  if (error)
    return <p role="alert">Couldn’t load the action dictionary. Please reload the page.</p>;
  if (!bank) return <p role="status">Loading the action dictionary…</p>;
  return <Simulation bank={bank} running={running} randomized={randomized} />;
}
