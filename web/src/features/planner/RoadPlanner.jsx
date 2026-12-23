import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ToggleButton, ToggleButtonGroup } from '@astryxdesign/core/ToggleButton';
import {
  ChartColumn,
  Eye,
  EyeOff,
  MoveHorizontal,
  MoveVertical,
  RotateCcw,
  StepBack,
  StepForward,
  Route,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import bankUrl from '../../../../data/models/continuous-speed-bank.json?url';
import { loadStoryJson } from '../../story/preloadStory.js';
import { carBodyCenter, carLength, carWidth } from '../../visualization/carSprite.js';
import { trajectoryHeadings } from '../../visualization/trajectoryPose.js';
import {
  drawBackdrop,
  drawTrails,
  drawVehicle,
  strokePath,
} from '../../visualization/trajectoryDrawing.js';
import useSceneCanvas from '../../visualization/useSceneCanvas.js';
import { candidateCostColors } from './candidateCostColors.js';
import { plannerCostTerms } from './costTerms.js';
import { crossingTraffic, speedLimit, trafficPose } from './roadPlanner.js';
import { missions, startMission, stepMission, worldPose } from './mission.js';

function predictionRibbon(points, heading) {
  if (!points.length) return [];
  const headings = trajectoryHeadings(points, heading);
  // The prediction points are at the rear axle. Sweep the body instead.
  const centers = points.map(([x, y], i) => carBodyCenter(x, y, headings[i]));
  const first = centers[0];
  const last = centers.at(-1);
  const firstHeading = headings[0];
  const lastHeading = headings.at(-1);
  const extension = (carLength - carWidth) / 2;
  return [
    [first[0] - Math.cos(firstHeading) * extension, first[1] - Math.sin(firstHeading) * extension],
    ...centers,
    [last[0] + Math.cos(lastHeading) * extension, last[1] + Math.sin(lastHeading) * extension],
  ];
}

const simulationIntervalMs = 100;
const accelerationTrailSamples = 2500 / simulationIntervalMs;
const accelerationRings = [0.2, 0.4, 0.6];
const accelerationLimit = accelerationRings.at(-1);
const metricChartWidth = 210;
const metricChartViewBox = `0 0 ${metricChartWidth} 140`;
const metricPlotHeight = 100;
const metricPlotTop = 5;
const metricPlotBottom = metricPlotTop + metricPlotHeight;
const plotOffset = (g) => (metricPlotHeight / 2) * Math.max(-1, Math.min(1, g / accelerationLimit));
const costBarSlotWidth = metricChartWidth / plannerCostTerms.length;
const costBarInset = 2;
const costBarWidth = costBarSlotWidth - 2 * costBarInset;
const costBarGap = 3;
const primaryCostBarWidth = (costBarWidth - costBarGap) * 0.7;
const costWhiskerStart = costBarInset + primaryCostBarWidth + costBarGap;
const metricIconSize = 32;
const speedGaugeMax = speedLimit * 1.25;

function KpiReading({ label, value, unit, secondary = false }) {
  return (
    <p className={`highway-kpi-copy${secondary ? ' highway-kpi-secondary' : ''}`}>
      <small className="highway-metric-label">{label}</small>
      <strong>
        {value} <small>{unit}</small>
      </strong>
    </p>
  );
}

function KpiCard({ className = '', icon, label, value, unit, secondaryLabel, secondaryValue }) {
  return (
    <Card className={`highway-kpi ${className}`} variant="muted" padding={1}>
      <KpiReading label={label} value={value} unit={unit} />
      {icon}
      <KpiReading label={secondaryLabel} value={secondaryValue} unit={unit} secondary />
    </Card>
  );
}

function DistanceIcon() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="19" fill="white" stroke="var(--color-border)" />
      <Route x="10" y="10" size={28} />
    </svg>
  );
}

function PlannerMetrics({ ego, terms, candidates, costColors, trail }) {
  const longitudinal = (ego.longitudinalAcceleration ?? 0) / 9.81;
  const lateral = (ego.lateralAcceleration ?? 0) / 9.81;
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
          viewBox={metricChartViewBox}
          role="img"
          aria-label={`Acceleration: longitudinal ${longitudinal.toFixed(2)} g, lateral ${lateral.toFixed(2)} g. Plot limits ±${accelerationLimit} g.`}
        >
          <rect
            x="55"
            y={metricPlotTop}
            width={metricPlotHeight}
            height={metricPlotHeight}
            fill="white"
            stroke="var(--color-border)"
          />
          {accelerationRings.map((g) => (
            <circle
              key={g}
              cx="105"
              cy="55"
              r={plotOffset(g)}
              fill="none"
              stroke="var(--color-border)"
            />
          ))}
          <path d="M55 55h100 M105 5v100" stroke="var(--color-border)" />
          {trail.map((point, index) => (
            <circle
              key={index}
              cx={105 + plotOffset(point.lateral)}
              cy={55 - plotOffset(point.longitudinal)}
              r="3"
              fill="var(--color-text-secondary)"
              opacity={1 - (trail.length - index) / accelerationTrailSamples}
            />
          ))}
          <circle
            cx={105 + plotOffset(lateral)}
            cy={55 - plotOffset(longitudinal)}
            r="5"
            fill="var(--color-text-accent)"
          />
          <MoveHorizontal
            x={(metricChartWidth - metricIconSize) / 2}
            y={metricPlotBottom + 3}
            size={metricIconSize}
            aria-hidden="true"
          />
          <MoveVertical
            x={19}
            y={metricPlotTop + (metricPlotHeight - metricIconSize) / 2}
            size={metricIconSize}
            aria-hidden="true"
          />
          <text x="49" y="14" textAnchor="end" dominantBaseline="middle">
            +{accelerationLimit}g
          </text>
          <text x="35" y="125" textAnchor="middle" dominantBaseline="middle">
            −{accelerationLimit}g
          </text>
          <text x="155" y="125" textAnchor="middle" dominantBaseline="middle">
            +{accelerationLimit}g
          </text>
        </svg>
      </Card>
      <Card className="highway-chart-card" variant="muted" padding={2}>
        <span className="highway-metric-label">Costs</span>
        <svg
          className="highway-cost-chart"
          viewBox={metricChartViewBox}
          role="img"
          aria-label="Costs for the selected trajectory and candidate trajectories, from left to right: progress, road safety, traffic safety, and speed limit. Higher bars indicate more progress or lower penalties. Fixed limits are 100 for progress and speed limit penalty, and 50,000 for each safety penalty."
        >
          {plannerCostTerms.map(({ label, term, limit, Icon }, index) => {
            const selectedHeight = terms
              ? metricPlotHeight * costBarFraction(terms[term], term, limit)
              : 0;
            const selectedTop = metricPlotBottom - selectedHeight;
            return (
              <g key={term} transform={`translate(${index * costBarSlotWidth} 0)`}>
                <title>{label}</title>
                <rect
                  x={costBarInset}
                  y={metricPlotTop}
                  width={costBarWidth}
                  height={metricPlotHeight}
                  fill="white"
                />
                <rect
                  x={costBarInset}
                  y={selectedTop}
                  width={primaryCostBarWidth}
                  height={selectedHeight}
                  fill="var(--color-text-accent)"
                />
                {candidates.map((path, candidateIndex) => {
                  const y =
                    metricPlotBottom -
                    metricPlotHeight * costBarFraction(path.costTerms[term], term, limit);
                  return (
                    <line
                      key={candidateIndex}
                      x1={costWhiskerStart}
                      x2={costBarSlotWidth - costBarInset}
                      y1={y}
                      y2={y}
                      stroke={costColors.get(path.score)}
                      strokeWidth="0.5"
                    />
                  );
                })}
                {terms && (
                  <line
                    className="highway-cost-reference"
                    x1={costBarInset}
                    x2={costBarSlotWidth - costBarInset}
                    y1={selectedTop}
                    y2={selectedTop}
                    stroke="var(--color-text-accent)"
                    strokeWidth="1.5"
                  />
                )}
                <Icon
                  x={(costBarSlotWidth - metricIconSize) / 2}
                  y={metricPlotBottom + 3}
                  size={metricIconSize}
                  aria-hidden="true"
                />
              </g>
            );
          })}
        </svg>
      </Card>
    </>
  );
}

const sceneLayers = {
  ego: 'Ego',
  selected: 'Planned trajectory',
  candidates: 'Candidate trajectories',
  infeasible: 'Infeasible trajectories',
  actors: 'Actors',
  predictions: 'Actor predictions',
  road: 'Road',
  markings: 'Lane markings',
  guide: 'Route guide',
  grid: 'Grid',
  collisions: 'Collisions',
  minimap: 'Minimap',
};

function drawPlanner(ctx, colors, width, height, state, visibility, visiblePaths, costColors) {
  const { ego, road, traffic, plan } = state;

  const pose = ({ x, y, heading, world }) => world ?? worldPose(road, x, y, heading);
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
      for (const street of road.streets) {
        const width = street.kind === 'motorway' ? 10.2 : street.oneWay ? 4.8 : 6.8;
        strokePath(
          ctx,
          street.points,
          border ? colors.border : colors.surface,
          width + (border ? 0.55 : 0),
        );
      }
    }
  }
  if (visibility.markings) {
    ctx.setLineDash([2, 2]);
    for (const street of road.streets) {
      for (const stripe of street.stripes) strokePath(ctx, stripe, colors.secondary, 0.13, 0.65);
    }
    ctx.setLineDash([]);
  }
  if (visibility.guide) {
    strokePath(
      ctx,
      Array.from({ length: 122 }, (_, i) => project([ego.x + i, 0])),
      colors.accent,
      0.7,
      0.25,
    );
  }
  const actors = [
    ...traffic.map((actor) => pose(trafficPose(actor, road))),
    ...crossingTraffic(road).map(pose),
  ];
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
    past: [],
    // The first step has already been executed by stepHighway.
    future: visibility.selected && plan ? plan.best.points.slice(1).map(project) : [],
    paint: colors.accent,
    opacity: 0.65,
  });
  if (visibility.candidates || visibility.infeasible) {
    for (const path of visiblePaths) {
      if (path.safetyFeasible && !visibility.candidates) continue;
      strokePath(ctx, path.points.map(project), costColors.get(path.score), 0.1, 0.45);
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

const streetLayers = Object.fromEntries(
  Object.entries(missions).map(([id, { route }]) => [
    id,
    <g fill="none" stroke="var(--color-text-secondary)" strokeOpacity=".42">
      {route.streets.map(({ points, kind }, i) => (
        <polyline key={i} points={points.join(' ')} strokeWidth={kind === 'motorway' ? 20 : 8} />
      ))}
    </g>,
  ]),
);

function MissionCompletion({ onReset }) {
  return (
    <>
      <svg className="mission-confetti" aria-hidden="true">
        {Array.from({ length: 36 }, (_, i) => (
          <g
            key={i}
            style={{
              '--confetti-delay': `${(i % 7) * 65}ms`,
              '--confetti-duration': `${1400 + (i % 5) * 160}ms`,
              '--confetti-drift': `${((i % 5) - 2) * 6}%`,
              '--confetti-angle': `${(i * 47) % 180}deg`,
            }}
          >
            <rect x={`${((i * 37) % 96) + 2}%`} y="0" />
          </g>
        ))}
      </svg>
      <figcaption className="mission-completion">
        <Card className="mission-completion-banner" padding={3}>
          <strong role="status">Mission complete!</strong>
        </Card>
        <Button
          className="mission-reset-button"
          label="Reset mission"
          icon={<RotateCcw size={22} />}
          variant="primary"
          size="lg"
          elevation="high"
          onClick={onReset}
        />
      </figcaption>
    </>
  );
}

function Simulation({ bank, running }) {
  const [state, setState] = useState(startMission);
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const [metricsOpen, setMetricsOpen] = useState(false);
  const [visibility, setVisibility] = useState(() =>
    Object.fromEntries(Object.keys(sceneLayers).map((key) => [key, key !== 'infeasible'])),
  );
  useEffect(() => {
    if (!running || state.complete) return undefined;
    const timer = window.setInterval(
      () =>
        setState((current) => {
          if (current.complete) return current;
          return {
            ...stepMission(bank, current),
            accelerationTrail: [
              ...(current.accelerationTrail ?? []),
              {
                longitudinal: (current.ego.longitudinalAcceleration ?? 0) / 9.81,
                lateral: (current.ego.lateralAcceleration ?? 0) / 9.81,
              },
            ].slice(-(accelerationTrailSamples - 1)),
          };
        }),
      simulationIntervalMs,
    );
    return () => window.clearInterval(timer);
  }, [bank, running, state.complete]);
  const visibilityDrawerOpen = visibilityOpen && !state.complete;
  const { ego, plan, road } = state;
  const currentLimit = road.limitAt(ego.x);
  const leg = road.legs.findLastIndex((l) => l.s <= ego.x);
  const next = road.legs[leg + 1];
  const legRemaining = Math.max(0, Math.ceil((next?.s ?? road.length) - ego.x));
  const here = worldPose(road, ego.x, ego.y, ego.heading);
  const mission = missions[road.mission];
  const wide =
    road.mission === 'stockholm'
      ? leg <= 1 || leg >= road.legs.length - 2
      : leg === 0 || leg === road.legs.length - 1;
  const jumpToLeg = (index) => setState(startMission(index, road.mission));
  const allPaths = plan
    ? [...plan.paths, ...plan.hybrids, ...(plan.average ? [plan.average] : [])].sort(
        (a, b) => a.score - b.score,
      )
    : [];
  const visiblePaths = allPaths.filter((path) => path.safetyFeasible || visibility.infeasible);
  const costColors = candidateCostColors(allPaths, plan?.elites.at(-1)?.score ?? plan?.best.score);
  const canvas = useSceneCanvas((ctx, colors, width, height) =>
    drawPlanner(ctx, colors, width, height, state, visibility, visiblePaths, costColors),
  );
  const visibilityControls = (
    <div className="highway-visibility">
      <ToggleButtonGroup
        className="highway-visibility-group"
        label="Scene visibility"
        type="multiple"
        orientation="vertical"
        size="sm"
        isDisabled={state.complete}
        value={Object.keys(visibility).filter((key) => visibility[key])}
        onChange={(selected) =>
          setVisibility((current) =>
            Object.fromEntries(Object.keys(current).map((key) => [key, selected.includes(key)])),
          )
        }
      >
        {Object.entries(sceneLayers).map(([key, label]) => (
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
      className={`highway-panel${visibilityDrawerOpen ? ' visibility-open' : ''}${metricsOpen ? ' metrics-open' : ''}`}
      aria-label="Neighborhood driving simulation"
    >
      <header className="highway-controls">
        <section id="planner-metrics" className="highway-metrics" aria-label="Planner metrics">
          <KpiCard
            icon={<SpeedGauge value={ego.speed} max={speedGaugeMax} limit={currentLimit} />}
            label="Speed"
            value={Math.round(ego.speed)}
            unit="m/s"
            secondaryLabel="Limit"
            secondaryValue={Math.round(currentLimit * 10) / 10}
          />
          <KpiCard
            className="highway-distance"
            icon={<DistanceIcon />}
            label="Route Progress"
            value={Math.round(state.distance).toLocaleString()}
            unit="m"
            secondaryLabel="To Next Leg"
            secondaryValue={legRemaining.toLocaleString()}
          />
          <PlannerMetrics
            ego={ego}
            terms={plan?.best.costTerms}
            candidates={visiblePaths}
            costColors={costColors}
            trail={state.accelerationTrail ?? []}
          />
        </section>
        <span className="highway-collision-status" role="status">
          {state.collision ? 'Collision' : ''}
        </span>
      </header>
      <figure className={`highway-figure${state.complete ? ' mission-finished' : ''}`}>
        {visibility.minimap && (
          <nav className="mission" aria-label={`${mission.name} mission`}>
            <svg
              viewBox={wide ? mission.wideView : mission.detailView}
              role="img"
              aria-label={`${mission.name} street map and current position`}
            >
              {streetLayers[road.mission]}
              <polyline
                points={road.overview}
                fill="none"
                stroke="var(--color-text-accent)"
                strokeWidth={mission.routeWidth}
                strokeLinejoin="round"
              />
              <circle cx={here.x} cy={here.y} r={mission.marker[wide ? 0 : 1]} fill="black" />
            </svg>
            <select
              aria-label="Jump to leg"
              value={leg}
              disabled={state.complete}
              onChange={(event) => jumpToLeg(Number(event.target.value))}
            >
              {road.legs.map((item, i) => (
                <option key={i} value={i}>
                  {i + 1}.{' '}
                  {road.mission === 'davis' && i === 0
                    ? 'Highway pass'
                    : road.mission === 'davis' && i === road.legs.length - 1
                      ? 'Freeway return'
                      : item.name}
                </option>
              ))}
            </select>
            <section className="mission-leg-controls" aria-label="Leg navigation">
              <IconButton
                className="highway-scene-button"
                label="Previous leg"
                icon={<StepBack size={16} />}
                isDisabled={state.complete || leg <= 0}
                onClick={() => jumpToLeg(leg - 1)}
              />
              <IconButton
                className="highway-scene-button"
                label="Next leg"
                icon={<StepForward size={16} />}
                isDisabled={state.complete}
                onClick={() => jumpToLeg(leg + 1)}
              />
            </section>
            <select
              aria-label="Mission route"
              value={road.mission}
              onChange={(event) => setState(startMission(0, event.target.value))}
            >
              {Object.entries(missions).map(([id, { name }]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </nav>
        )}
        <canvas
          ref={canvas}
          role="img"
          aria-label="Top-down neighborhood street with moving traffic, candidate trajectories and the selected orange trajectory"
        />
        <Button
          className="highway-visibility-trigger highway-scene-button"
          label="Scene visibility"
          icon={<SlidersHorizontal size={16} />}
          aria-expanded={visibilityDrawerOpen}
          aria-controls="scene-visibility-panel"
          isDisabled={state.complete}
          onClick={() => setVisibilityOpen(true)}
        />
        <Button
          className="highway-metrics-trigger highway-scene-button"
          label={metricsOpen ? 'Hide metrics' : 'Show metrics'}
          icon={<ChartColumn size={16} />}
          aria-expanded={metricsOpen}
          aria-controls="planner-metrics"
          isDisabled={state.complete}
          onClick={() => setMetricsOpen((open) => !open)}
        />
        {state.complete && (
          <MissionCompletion
            onReset={() => {
              setVisibilityOpen(false);
              jumpToLeg(0);
            }}
          />
        )}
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
          inert={!visibilityDrawerOpen}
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

export default function HighwayPlanner({ running }) {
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
  return <Simulation bank={bank} running={running} />;
}
import SpeedGauge from '../../visualization/SpeedGauge.jsx';
