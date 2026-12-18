import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ToggleButton, ToggleButtonGroup } from '@astryxdesign/core/ToggleButton';
import { Eye, EyeOff, Route, SlidersHorizontal, X } from 'lucide-react';
import bankUrl from '../../data/models/continuous-speed-bank.json?url';
import { loadStoryJson } from './preloadStory.js';
import { oceanColor } from './ocean.js';
import { carLength, carWidth } from './carSprite.js';
import { drawBackdrop, drawTrails, drawVehicle, strokePath } from './trajectoryDrawing.js';
import useSceneCanvas from './useSceneCanvas.js';
import { laneWidth, speedLimit, trafficPose } from './roadPlanner.js';
import { missions, streets, startMission, stepMission, worldPose } from './mission.js';

function predictionRibbon(points, heading) {
  if (!points.length) return [];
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
  ];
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

function drawPlanner(ctx, colors, width, height, state, visibility, visiblePaths) {
  const { ego, road, traffic, plan } = state;

  const pose = ({ x, y, heading }) => worldPose(road, x, y, heading);
  const project = ([s, d]) => {
    const { x, y } = worldPose(road, s, d);
    return [x, y];
  };
  const car = pose(ego);
  const scale = height / (72 + ego.speed * 2);
  drawBackdrop(
    ctx,
    colors,
    width,
    height,
    scale,
    width / 2,
    height * 0.74 + ego.x * scale,
    visibility.grid,
  );
  ctx.translate(width / 2, height * 0.74);
  ctx.rotate(-Math.PI / 2 - car.heading);
  ctx.scale(scale, scale);
  ctx.translate(-car.x, -car.y);
  if (visibility.road) {
    for (const border of [true, false]) {
      for (const street of streets) {
        const width = street.kind === 'motorway' ? 10.2 : street.oneWay ? 4.8 : 6.8;
        strokePath(
          ctx,
          street.points,
          border ? colors.border : colors.surface,
          width + (border ? 0.55 : 0),
        );
      }
    }
    ctx.setLineDash([2, 2]);
    for (const street of streets) {
      for (const stripe of street.stripes) strokePath(ctx, stripe, colors.secondary, 0.13, 0.65);
    }
    ctx.setLineDash([]);
    strokePath(
      ctx,
      Array.from({ length: 122 }, (_, i) => project([ego.x + i, 0])),
      colors.accent,
      0.7,
      0.25,
    );
  }
  const actors = traffic.map((actor) => pose(trafficPose(actor, road)));
  if (road.crossCar) actors.push(pose(road.crossCar));
  if (visibility.predictions) {
    plan?.predictions.forEach((points, index) => {
      strokePath(
        ctx,
        predictionRibbon(points.map(project), actors[index]?.heading ?? Math.PI / 2),
        colors.secondary,
        carWidth,
        0.16,
      );
    });
  }
  drawTrails(ctx, colors, {
    past: visibility.ego ? [...(state.past ?? []), [ego.x, ego.y]].map(project) : [],
    // The first step has already been executed by stepHighway.
    future: visibility.selected && plan ? plan.best.points.slice(1).map(project) : [],
    paint: colors.accent,
    opacity: 0.8,
  });
  if (visibility.candidates && visiblePaths.length) {
    const costColors = new Map();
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
    for (const path of visiblePaths) {
      strokePath(ctx, path.points.map(project), costColors.get(path.score), 0.1, 0.65);
    }
  }
  if (visibility.actors) {
    for (const actor of actors) {
      drawVehicle(ctx, actor.x, actor.y, actor.heading, colors, { actor: true });
    }
  }
  if (visibility.ego) drawVehicle(ctx, car.x, car.y, car.heading, colors, { body: colors.accent });
  if (visibility.collisions) {
    for (const collision of state.collisions ?? []) {
      ctx.beginPath();
      ctx.arc(...project([collision.x, collision.y]), 2, 0, 2 * Math.PI);
      ctx.strokeStyle = colors.collision;
      ctx.fillStyle = colors.collision;
      ctx.lineWidth = 0.3;
      ctx.globalAlpha = 0.35;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
    }
  }
}

const streetLayer = (
  <g fill="none" stroke="var(--color-text-secondary)" strokeOpacity=".42">
    {streets.map(({ points, kind }, i) => (
      <polyline key={i} points={points.join(' ')} strokeWidth={kind === 'motorway' ? 20 : 8} />
    ))}
  </g>
);

function Simulation({ bank, running, randomized }) {
  const [state, setState] = useState(() =>
    startMission(randomized ? Math.floor(Math.random() * missions.length) : 0),
  );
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
  useEffect(() => {
    if (!running || state.complete) return undefined;
    const timer = window.setInterval(
      () =>
        setState((current) => ({
          ...stepMission(bank, current),
          past: [...(current.past ?? []).slice(-29), [current.ego.x, current.ego.y]],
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
  }, [bank, running, state.complete]);
  const { ego, plan, road, index } = state;
  const leg = road.legs.findLastIndex((l) => l.s <= ego.x);
  const next = road.legs[leg + 1];
  const here = worldPose(road, ego.x, ego.y, ego.heading);
  const onHighway = leg === 0 || leg === road.legs.length - 1;
  const laneName = ['Right', 'Middle', 'Left'][
    Math.max(0, Math.min(2, Math.round(-ego.y / laneWidth)))
  ];
  const wide = onHighway;
  const objective =
    leg === 0 && road.exit - ego.x < 155
      ? 'Keep right for exit'
      : ['Pass slower traffic', 'Find a gap', 'Pass the pair'][index];
  const visiblePaths = plan ? [...plan.elites, ...plan.hybrids] : [];
  const canvas = useSceneCanvas((ctx, colors, width, height) =>
    drawPlanner(ctx, colors, width, height, state, visibility, visiblePaths),
  );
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
            <SpeedGauge value={ego.speed} max={speedGaugeMax} />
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
      <figure className="highway-figure">
        <nav className="mission" aria-label="Davis mission">
          <svg
            viewBox={wide ? '-700 -850 2100 1900' : '-530 -785 1330 1250'}
            role="img"
            aria-label="Davis street map and current position"
          >
            {streetLayer}
            <polyline
              points={road.overview}
              fill="none"
              stroke="var(--color-text-accent)"
              strokeWidth="21"
              strokeLinejoin="round"
            />
            <g
              fontSize={wide ? 126 : 82}
              fontWeight="bold"
              fill="var(--color-text-primary)"
              stroke="var(--color-background-surface)"
              strokeWidth="23"
              paintOrder="stroke"
            >
              <text x="-380" y="-550">
                3rd St
              </text>
              <text x="285" y="-125" transform="rotate(-44 285 -125)">
                I-80
              </text>
              <text x="-170" y="58" transform="rotate(32 -170 58)">
                Richards
              </text>
              <text x={wide ? 1150 : 635} y={wide ? -360 : -535}>
                N↑
              </text>
            </g>
            <circle
              cx={here.x}
              cy={here.y}
              r={wide ? 55 : 38}
              fill="var(--color-text-primary)"
              stroke="var(--color-background-surface)"
              strokeWidth="14"
            />
            <path
              transform={`translate(${here.x} ${here.y}) rotate(${(here.heading * 180) / Math.PI}) scale(${wide ? 1.6 : 1})`}
              d="M 75 0 L -25 -34 L -10 0 L -25 34 Z"
              fill="var(--color-text-primary)"
              stroke="var(--color-background-surface)"
              strokeWidth="9"
            />
          </svg>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap contributors
          </a>
          <label>
            Davis, CA
            <select
              aria-label="Mission route"
              value={index}
              onChange={(event) => setState(startMission(Number(event.target.value)))}
            >
              {missions.map((m, i) => (
                <option key={m.name} value={i}>
                  {m.name} loop
                </option>
              ))}
            </select>
          </label>
          <select
            aria-label="Jump to leg"
            value={leg}
            onChange={(event) => setState(startMission(index, Number(event.target.value)))}
          >
            {road.legs.map((item, i) => (
              <option key={i} value={i}>
                {i + 1}.{' '}
                {i === 0
                  ? 'Highway pass'
                  : i === road.legs.length - 1
                    ? 'Freeway return'
                    : item.name}
              </option>
            ))}
          </select>
          {onHighway && !state.complete && (
            <small>
              {laneName} lane · {state.passes} {state.passes === 1 ? 'pass' : 'passes'}
            </small>
          )}
          <strong>
            {state.complete ? 'Mission complete' : onHighway ? objective : road.legs[leg].name}
          </strong>
          <small>
            {next
              ? Math.ceil(next.s - ego.x) + ' m → ' + next.name
              : Math.max(0, Math.ceil(road.length - ego.x)) + ' m remaining'}
          </small>
          <Button
            size="sm"
            label={next ? 'Next leg' : 'Replay'}
            onClick={() => setState(startMission(index, next ? leg + 1 : 0))}
          />
        </nav>
        <canvas
          ref={canvas}
          role="img"
          aria-label="Top-down neighborhood street with moving traffic, grey past path, candidate trajectories and the selected orange trajectory"
        />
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
import SpeedGauge from './SpeedGauge.jsx';
