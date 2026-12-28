import { surfacePath } from './streetProfiles.js';
import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ToggleButton, ToggleButtonGroup } from '@astryxdesign/core/ToggleButton';
import {
  ChartColumn,
  Plus,
  Minus,
  LocateFixed,
  Maximize,
  Eye,
  EyeOff,
  Image,
  Map as MapIcon,
  MoveHorizontal,
  MoveVertical,
  RotateCcw,
  RotateCw,
  Undo2,
  StepBack,
  StepForward,
  Route,
} from 'lucide-react';
import bankUrl from '../../../../data/models/continuous-speed-bank.json?url';
import { loadStoryJson } from '../../story/preloadStory.js';
import { carBodyCenter, carLength, carWidth } from '../../visualization/carSprite.js';
import { trajectoryHeadings } from '../../visualization/trajectoryPose.js';
import {
  drawBackdrop,
  drawVehicle,
  drawWorldGrid,
  strokePath,
} from '../../visualization/trajectoryDrawing.js';
import useMissionPlayback, { accelerationTrailSamples } from './useMissionPlayback.js';
import {
  drawCrossings,
  drawLabels,
  drawRouteGuide,
  drawSmoothedReference,
} from './stockholmAtlas.js';
import { city, cityBounds, visibleCorners } from './city.js';
import { blend } from './mapDetail.js';
import { selectedTrajectory } from './missionFrame.js';
import CostSwarm from './CostSwarm.jsx';
import { speedLimit } from './roadPlanner.js';
import { missions, streetWidth, visibleStreets } from './mission.js';

function drawSurface(ctx, street, color, extra = 0) {
  if (!street.surface) return strokePath(ctx, street.points, color, streetWidth(street) + extra);
  ctx.fillStyle = color;
  ctx.fill(surfacePath(street, extra / 2));
}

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

const accelerationRings = [0.2, 0.4, 0.6];
const accelerationLimit = accelerationRings.at(-1);
const metricChartWidth = 210;
const metricChartViewBox = `0 0 ${metricChartWidth} 140`;
const metricPlotHeight = 100;
const metricPlotTop = 5;
const metricPlotBottom = metricPlotTop + metricPlotHeight;
const accelerationPlotLeft = (metricChartWidth - metricPlotHeight) / 2;
const accelerationPlotRight = accelerationPlotLeft + metricPlotHeight;
const accelerationLabelGap = 6;
const plotOffset = (g) => (metricPlotHeight / 2) * Math.max(-1, Math.min(1, g / accelerationLimit));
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

function AccelerationChart({ ego, trail }) {
  const longitudinal = (ego.longitudinalAcceleration ?? 0) / 9.81;
  const lateral = (ego.lateralAcceleration ?? 0) / 9.81;
  return (
    <Card className="highway-chart-card" variant="muted" padding={2}>
      <span className="highway-metric-label">Acceleration</span>
      <svg
        className="highway-gg-chart"
        viewBox={metricChartViewBox}
        role="img"
        aria-label={`Acceleration: longitudinal ${longitudinal.toFixed(2)} g, lateral ${lateral.toFixed(2)} g. Plot limits ±${accelerationLimit} g.`}
      >
        <rect
          x={accelerationPlotLeft}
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
        <text
          x={accelerationPlotLeft - accelerationLabelGap}
          y="14"
          textAnchor="end"
          dominantBaseline="middle"
        >
          +{accelerationLimit}g
        </text>
        <text
          x={accelerationPlotLeft - accelerationLabelGap}
          y="125"
          textAnchor="end"
          dominantBaseline="middle"
        >
          −{accelerationLimit}g
        </text>
        <text
          x={accelerationPlotRight + accelerationLabelGap}
          y="125"
          textAnchor="start"
          dominantBaseline="middle"
        >
          +{accelerationLimit}g
        </text>
      </svg>
    </Card>
  );
}

const sceneLayers = {
  ego: 'Ego',
  selected: 'Planned trajectory',
  candidates: 'Candidate trajectories',
  infeasible: 'Infeasible trajectories',
  reference: 'Smoothed reference',
  guide: 'Route guide',
  actors: 'Actors',
  predictions: 'Actor predictions',
  road: 'Road',
  markings: 'Lane markings',
  city: 'Scenery',
  grid: 'Grid',
};

const hiddenByDefault = new Set(['grid', 'candidates', 'infeasible', 'reference']);

function drawPlanner(ctx, colors, width, height, state, visibility, atlas, intro, camera, horizon) {
  const { ego, road, actors, car, plan } = state;
  const { scale, radius, x, y, anchor, angle } = camera;
  drawBackdrop(ctx, colors, width, height);
  ctx.save();
  ctx.translate(width / 2, anchor);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  ctx.translate(-x, -y);
  if (Math.hypot(x - cityBounds.x, y - cityBounds.y) + radius > cityBounds.radius) {
    ctx.beginPath();
    ctx.arc(cityBounds.x, cityBounds.y, cityBounds.radius, 0, Math.PI * 2);
    ctx.clip();
  }
  if (visibility.city) atlas.draw(ctx, camera);
  const detail = blend(scale, 0.65, 1.15) * (camera.manual ? 1 : blend(intro, 0.78, 0.88));
  if (visibility.road && detail < 1) {
    ctx.globalAlpha = 1 - detail;
    atlas.roads(ctx, camera);
    ctx.globalAlpha = 1;
  }
  if (visibility.ego && detail < 1) {
    ctx.save();
    ctx.globalAlpha = 1 - detail;
    ctx.beginPath();
    ctx.arc(car.x, car.y, 6 / scale, 0, 2 * Math.PI);
    ctx.fillStyle = colors.ink;
    ctx.fill();
    ctx.lineWidth = 2 / scale;
    ctx.strokeStyle = colors.surface;
    ctx.stroke();
    ctx.restore();
  }
  if (!detail) {
    if (visibility.guide) drawRouteGuide(ctx, road, ego.station, camera, colors);
    if (visibility.reference) drawSmoothedReference(ctx, road, ego, horizon, scale, colors);
    ctx.restore();
    if (visibility.city) drawLabels(ctx, camera, width, height, road, ego, colors);
    return;
  }
  const streets = visibleStreets(city, camera, radius + 1 / scale);
  streets.push(...visibleCorners(camera, radius));
  streets.push(...visibleStreets({ streets: road.cutouts ?? [] }, camera, radius + 1 / scale));
  ctx.globalAlpha = detail;
  if (visibility.grid) drawWorldGrid(ctx, colors, camera, radius, scale);

  if (visibility.road) {
    // Bring the pavement to full opacity before the grey border becomes
    // prominent. Fading both together makes the road grey at mid-zoom.
    for (const border of [true, false]) {
      ctx.globalAlpha = border ? detail : blend(detail, 0, 0.1);
      for (const street of streets) {
        drawSurface(
          ctx,
          street,
          border ? (visibility.city ? '#a6a6a6' : colors.border) : colors.surface,
          border ? 0.55 : 0,
        );
      }
    }
  }
  ctx.globalAlpha = detail;
  if (visibility.markings) {
    ctx.setLineDash([2, 2]);
    for (const street of streets) {
      for (const stripe of street.stripes) strokePath(ctx, stripe, colors.secondary, 0.13, 0.65);
    }
    ctx.setLineDash([]);
    if (visibility.city) drawCrossings(ctx, camera);
  }
  ctx.globalAlpha = 1;
  if (visibility.guide) drawRouteGuide(ctx, road, ego.station, camera, colors);
  if (visibility.reference) drawSmoothedReference(ctx, road, ego, horizon, scale, colors);
  ctx.globalAlpha = detail;
  if (visibility.predictions) {
    for (const actor of actors) {
      if (!actor.prediction?.length) continue;
      strokePath(
        ctx,
        predictionRibbon(actor.prediction, actor.heading),
        colors.secondary,
        carWidth,
        0.16,
      );
    }
  }
  if (visibility.candidates || visibility.infeasible) {
    ctx.save();
    ctx.lineWidth = 0.1;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.globalAlpha *= 0.45;
    for (const path of plan?.paths ?? []) {
      if (!(path.safetyFeasible ? visibility.candidates : visibility.infeasible)) continue;
      ctx.strokeStyle = plan.colors.get(path);
      ctx.stroke(path.shape);
    }
    ctx.restore();
  }
  if (visibility.selected) {
    const path = predictionRibbon(selectedTrajectory(state), car.heading);
    strokePath(ctx, path, colors.plannedTrajectory, carWidth, 0.5);
  }
  ctx.shadowColor = 'rgba(35,35,35,.36)';
  ctx.shadowBlur = scale * 0.36;
  ctx.shadowOffsetY = scale * 0.26;
  if (visibility.actors) {
    for (const actor of actors) {
      drawVehicle(ctx, actor.x, actor.y, actor.heading, colors, { actor: true });
    }
  }
  if (visibility.ego) drawVehicle(ctx, car.x, car.y, car.heading, colors, { body: colors.accent });
  ctx.restore();
  if (visibility.city) drawLabels(ctx, camera, width, height, road, ego, colors);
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

const cityLines = city.streets
  .filter((s) => s.kind !== 'service')
  .map((s) => 'M' + s.points.join(' '))
  .join('');

function MissionCompletion() {
  return (
    <figcaption className="mission-completion">
      <Card className="mission-completion-banner" padding={3}>
        <svg className="mission-confetti" aria-hidden="true">
          {Array.from({ length: 20 }, (_, i) => (
            <g
              key={i}
              style={{
                '--confetti-delay': `${(i % 7) * 65}ms`,
                '--confetti-duration': `${1400 + (i % 5) * 160}ms`,
                '--confetti-drift': `${((i % 5) - 2) * 2}%`,
                '--confetti-angle': `${(i * 47) % 180}deg`,
              }}
            >
              <rect x={`${(i % 2 ? 90 : 2) + ((i * 3) % 7)}%`} y="0" />
            </g>
          ))}
        </svg>
        <strong role="status">Mission complete!</strong>
        <p>Choose a new destination on the map.</p>
      </Card>
    </figcaption>
  );
}

function Simulation({ bank, running }) {
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const [metricsOpen, setMetricsOpen] = useState(false);
  const [minimapOpen, setMinimapOpen] = useState(true);
  const [visibility, setVisibility] = useState(() =>
    Object.fromEntries(Object.keys(sceneLayers).map((key) => [key, !hiddenByDefault.has(key)])),
  );
  const {
    state,
    canvas,
    jump: jumpToLeg,
    planner,
    setPlanner,
    failed,
    controls,
  } = useMissionPlayback(bank, running, (ctx, colors, width, height, frame, atlas, intro, camera) =>
    drawPlanner(
      ctx,
      colors,
      width,
      height,
      frame,
      visibility,
      atlas,
      intro,
      camera,
      (bank.frames - 1) / bank.sample_rate_hz,
    ),
  );
  if (failed) return <p role="alert">Couldn’t run the planner. Please reload the page.</p>;
  const { ego, plan, road } = state;
  const currentLimit = road.limitAt(ego.station);
  const leg = road.legs.findLastIndex((l) => l.s <= ego.station);
  const next = road.legs[leg + 1];
  const legRemaining = Math.max(0, Math.ceil((next?.s ?? road.length) - ego.station));
  const mission = missions.stockholm;
  const [firstDetailLeg, lastDetailLeg] = mission.detailLegs ?? [1, road.legs.length - 2];
  const wide = leg < firstDetailLeg || leg > lastDetailLeg;
  const visiblePaths =
    plan?.paths.filter((path) => path.safetyFeasible || visibility.infeasible) ?? [];
  const costColors = plan?.colors;
  return (
    <section
      className={`highway-panel${metricsOpen ? ' metrics-open' : ''}`}
      data-planner={state.planner}
      aria-label="Neighborhood driving simulation"
    >
      <header className="highway-controls">
        <section id="planner-metrics" className="highway-metrics" aria-label="Planner metrics">
          <KpiCard
            icon={<SpeedGauge value={ego.speed} max={speedGaugeMax} limit={currentLimit} />}
            label="Speed"
            value={Math.round(ego.speed)}
            unit="m/s"
            secondaryLabel={
              <span className="highway-limit-label">
                <svg aria-hidden="true" width="0.7em" height="0.7em" viewBox="0 0 10 10">
                  <path fill="black" d="M0 1H10L5 10Z" />
                </svg>
                Limit
              </span>
            }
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
          <AccelerationChart ego={ego} trail={state.accelerationTrail ?? []} />
          <CostSwarm selected={plan?.best} candidates={visiblePaths} costColors={costColors} />
        </section>
      </header>
      <figure className="highway-figure">
        <section className="mission-overlay" aria-label="Minimap">
          {minimapOpen && (
            <nav className="mission" aria-label={`${mission.name} mission`}>
              <svg
                viewBox={
                  road.trip ? road.trip.viewBox : wide ? mission.wideView : mission.detailView
                }
                role="img"
                aria-label={`${mission.name} street map and current position`}
              >
                {road.trip ? (
                  <path
                    d={cityLines}
                    fill="none"
                    stroke="var(--color-text-secondary)"
                    strokeOpacity=".42"
                    strokeWidth={road.trip.size / 220}
                  />
                ) : (
                  streetLayers[road.mission]
                )}
                <polyline
                  points={road.overview}
                  fill="none"
                  stroke="var(--color-text-accent)"
                  strokeWidth={road.trip ? road.trip.size / 70 : mission.routeWidth}
                  strokeLinejoin="round"
                />
                <circle
                  cx={ego.x}
                  cy={ego.y}
                  r={road.trip ? road.trip.size / 35 : mission.marker[wide ? 0 : 1]}
                  fill="black"
                />
              </svg>
              <select
                aria-label="Jump to leg"
                value={leg}
                onChange={(event) => jumpToLeg(Number(event.target.value))}
              >
                {road.legs.map((item, i) => (
                  <option key={i} value={i}>
                    {i + 1}. {item.name}
                  </option>
                ))}
              </select>
              <section className="mission-leg-controls" aria-label="Leg navigation">
                <IconButton
                  className="highway-scene-button"
                  label="Previous leg"
                  icon={<StepBack size={16} />}
                  isDisabled={leg <= 0}
                  onClick={() => jumpToLeg(leg - 1)}
                />
                <IconButton
                  className="highway-scene-button"
                  label="Next leg"
                  icon={<StepForward size={16} />}
                  isDisabled={state.complete && !next}
                  onClick={() => jumpToLeg(leg + 1)}
                />
              </section>
              {(road.trip || state.complete) && (
                <Button
                  className="mission-reset-button highway-scene-button"
                  label="Reset mission"
                  icon={<Undo2 size={15} />}
                  size="sm"
                  onClick={() => {
                    setVisibilityOpen(false);
                    jumpToLeg(0, 'stockholm');
                  }}
                />
              )}
            </nav>
          )}
          <IconButton
            className="highway-scene-button"
            label={minimapOpen ? 'Hide minimap' : 'Show minimap'}
            icon={<MapIcon size={16} />}
            aria-expanded={minimapOpen}
            onClick={() => setMinimapOpen((open) => !open)}
          />
        </section>
        <canvas
          ref={canvas}
          role="img"
          aria-label="Stockholm driving map. Click or tap a road to set a destination. Drag to pan, pinch or scroll to zoom, and twist or Shift-drag to rotate."
        />
        <nav className="map-camera" aria-label="Map controls">
          <IconButton
            className="highway-scene-button"
            label="Zoom in"
            icon={<Plus size={18} />}
            onClick={() => controls.zoom(2)}
          />
          <IconButton
            className="highway-scene-button"
            label="Zoom out"
            icon={<Minus size={18} />}
            onClick={() => controls.zoom(0.5)}
          />
          <IconButton
            className="highway-scene-button"
            label="Rotate left"
            icon={<RotateCcw size={17} />}
            onClick={() => controls.rotate(-Math.PI / 12)}
          />
          <IconButton
            className="highway-scene-button"
            label="Rotate right"
            icon={<RotateCw size={17} />}
            onClick={() => controls.rotate(Math.PI / 12)}
          />
          <IconButton
            className="highway-scene-button"
            label="Show all Stockholm"
            icon={<Maximize size={17} />}
            onClick={controls.overview}
          />
          <IconButton
            className="highway-scene-button"
            label="Follow vehicle"
            icon={<LocateFixed size={18} />}
            onClick={controls.follow}
          />
        </nav>
        {controls.notice && <output className="map-notice">{controls.notice}</output>}
        <section className="highway-visibility" aria-label="Scene visibility">
          <IconButton
            className="highway-scene-button highway-visibility-trigger"
            label={visibilityOpen ? 'Hide scene visibility' : 'Show scene visibility'}
            icon={<Image size={16} />}
            aria-expanded={visibilityOpen}
            aria-controls="scene-visibility-panel"
            onClick={() => setVisibilityOpen((open) => !open)}
          />
          <section
            id="scene-visibility-panel"
            className="highway-visibility-drawer"
            hidden={!visibilityOpen}
          >
            <strong>Planner</strong>
            <ToggleButtonGroup
              className="highway-visibility-group"
              label="Planner"
              type="single"
              orientation="vertical"
              size="sm"
              value={planner}
              onChange={setPlanner}
            >
              <ToggleButton
                className="highway-visibility-toggle"
                value="legendre"
                label="Legendre"
              />
              <ToggleButton
                className="highway-visibility-toggle"
                value="cubic"
                label="Frenet cubic"
              />{' '}
              <ToggleButton
                className="highway-visibility-toggle"
                value="quintic"
                label="Skewed quintic"
              />
            </ToggleButtonGroup>
            <strong>Layers</strong>
            <ToggleButtonGroup
              className="highway-visibility-group"
              label="Scene visibility"
              type="multiple"
              orientation="vertical"
              size="sm"
              value={Object.keys(visibility).filter((key) => visibility[key])}
              onChange={(selected) =>
                setVisibility((current) =>
                  Object.fromEntries(
                    Object.keys(current).map((key) => [key, selected.includes(key)]),
                  ),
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
          </section>
        </section>
        <IconButton
          className="highway-metrics-trigger highway-scene-button"
          label={metricsOpen ? 'Hide metrics' : 'Show metrics'}
          icon={<ChartColumn size={16} />}
          aria-expanded={metricsOpen}
          aria-controls="planner-metrics"
          onClick={() => setMetricsOpen((open) => !open)}
        />
        {state.complete && <MissionCompletion />}
      </figure>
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
