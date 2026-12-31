import { useState } from 'react';
import { Slider } from '@astryxdesign/core/Slider';
import { ToggleButton, ToggleButtonGroup } from '@astryxdesign/core/ToggleButton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Eye, EyeOff } from 'lucide-react';
import useSceneCanvas from '../../visualization/useSceneCanvas.js';
import { drawVehicle, strokePath } from '../../visualization/trajectoryDrawing.js';
import { carLength, carWidth, rearOverhang } from '../../visualization/carGeometry.js';
import { candidateCostColors } from './candidateCostColors.js';
import { startMission } from './mission.js';
import { idmAcceleration, laneWidth, planHighway } from './roadPlanner.js';
import { sampleRate } from './quinticPlanner.js';
import { duration } from './quinticAxis.js';

// Use a repeatable example even when the reader has changed the destination.
export function openingPlan() {
  const { ego, traffic, road } = startMission();
  const plan = planHighway(ego, traffic, road);
  const paths = [...plan.paths].sort((a, b) => b.score - a.score);
  const feasible = paths.filter((path) => path.safetyFeasible);
  return {
    ...plan,
    feasible,
    colors: candidateCostColors(paths),
    alternatives: {
      pass: plan.best,
      brake: feasible.find((path) => path.lane === 0),
      coast: paths.find((path) => path.lane === 0 && path.constantAcceleration === 0),
    },
  };
}

function drawRoad(ctx, colors, width, height, lanes) {
  const lane = Math.min(height / (lanes + 1.5), width / (lanes === 1 ? 4 : 6));
  const top = (height - lanes * lane) / 2;
  const bottom = height - top;
  ctx.fillStyle = colors.panel;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = colors.ink;
  ctx.fillRect(0, top, width, bottom - top);
  ctx.fillStyle = colors.secondary;
  ctx.fillRect(0, top + lane * 0.1, width, (lanes - 0.2) * lane);
  ctx.fillStyle = colors.surface;
  for (const edge of [top, bottom]) {
    ctx.fillRect(0, edge - 2, width, 4);
    ctx.fillStyle = colors.border;
    for (let x = 0; x < width; x += lane / 2) {
      ctx.fillRect(x, edge + (edge === top ? -7 : 3), lane / 3, 4);
    }
    ctx.fillStyle = colors.surface;
  }
  ctx.setLineDash([lane * 0.3, lane * 0.4]);
  for (let i = 1; i < lanes; i++) {
    strokePath(
      ctx,
      [
        [0, top + lane * i],
        [width, top + lane * i],
      ],
      colors.surface,
      2,
      0.8,
    );
  }
  ctx.setLineDash([]);
  return lane;
}

function vehicle(ctx, colors, x, y, angle, size, ego) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.shadowColor = colors.ink;
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 3;
  drawVehicle(ctx, 0, 0, angle, colors, { body: ego ? colors.plannedTrajectory : colors.surface });
  ctx.restore();
}

function drawForecast(ctx, colors, width, height, plan, selected, time, layers) {
  const lane = drawRoad(ctx, colors, width, height, 3);
  const scale = width / 138;
  const size = Math.min(lane / 3, scale * 1.85);
  const project = ([s, d]) => [(s + 9) * scale, height / 2 + lane * (1 + d / laneWidth)];
  const index = Math.round(time * sampleRate);
  const actors = plan.predictions.slice(0, 3).map((points) => points.map(project));
  for (const points of actors) {
    strokePath(ctx, points, colors.surface, carWidth * size, 0.24);
  }
  for (const path of plan.paths) {
    if (path === selected || !layers.includes(path.safetyFeasible ? 'feasible' : 'infeasible'))
      continue;
    strokePath(ctx, path.points.map(project), plan.colors.get(path), 1.2, 0.46);
  }
  const path = selected.points.map(project);
  const paint = selected.safetyFeasible ? colors.plannedTrajectory : plan.colors.get(selected);
  strokePath(ctx, path, paint, carWidth * size, 0.58);
  strokePath(ctx, path, colors.surface, 1.5);
  for (let i = 0; i <= duration; i++) {
    const [x, y] = path[i * sampleRate];
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = colors.surface;
    ctx.fill();
    ctx.strokeStyle = paint;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  for (const points of actors) {
    vehicle(ctx, colors, ...points[index], 0, size, false);
  }
  const [x, y] = path[index];
  const [u, v] = path[Math.min(index + 1, path.length - 1)];
  vehicle(ctx, colors, x, y, Math.atan2(v - y, u - x), size, true);

  // Keep the labels outside the lanes so they never obscure a close pass.
  ctx.font = 'bold 15px "Atkinson Hyperlegible Next", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colors.ink;
  const top = (height - 3 * lane) / 4;
  ctx.fillText('Route 75  →  Globen', 16, top);
  ctx.textAlign = 'right';
  ctx.fillText(
    Math.round(selected.points[index][0]) +
      ' m  ·  ' +
      selected.rollout.speeds[index].toFixed(1) +
      ' m/s',
    width - 16,
    top,
  );
  ctx.textAlign = 'center';
  ctx.font = '13px "Atkinson Hyperlegible Mono", monospace';
  const baseline = (height + 3 * lane) / 2 + 10;
  const interval = width < 400 ? 40 : 20;
  for (let m = 0; m <= 120; m += interval) {
    const tick = (m + 9) * scale;
    ctx.fillRect(tick, baseline, 1, 6);
    ctx.fillText(m + ' m', tick, baseline + 16);
  }
}

export function Forecast({ plan, selected, showLayers }) {
  const [time, setTime] = useState(0);
  const [layers, setLayers] = useState(showLayers ? ['feasible'] : []);
  const canvas = useSceneCanvas((ctx, colors, width, height) =>
    drawForecast(ctx, colors, width, height, plan, selected, time, layers),
  );
  return (
    <VStack gap={4} className="guide-demo">
      <canvas
        ref={canvas}
        className="guide-road"
        role="img"
        aria-label={`Route 75 at ${time.toFixed(1)} seconds. The orange car has traveled ${Math.round(selected.points[Math.round(time * sampleRate)][0])} meters. The white cars continue at their initial speeds.`}
      />
      <Slider
        label="Time ahead"
        value={time}
        onChange={setTime}
        max={duration}
        step={1 / sampleRate}
        formatValue={(value) => value.toFixed(1) + ' s'}
        valueDisplay="text"
        marks={Array.from({ length: duration + 1 }, (_, value) => ({ value, label: value + ' s' }))}
      />
      {showLayers && (
        <ToggleButtonGroup
          label="Trajectory layers"
          value={layers}
          onChange={setLayers}
          type="multiple"
        >
          <ToggleButton
            value="feasible"
            label="Candidates"
            icon={<EyeOff size={16} />}
            pressedIcon={<Eye size={16} />}
          />
          <ToggleButton
            value="infeasible"
            label="Infeasible"
            icon={<EyeOff size={16} />}
            pressedIcon={<Eye size={16} />}
          />
        </ToggleButtonGroup>
      )}
    </VStack>
  );
}

function drawFollowing(ctx, colors, width, height, gap) {
  const lane = drawRoad(ctx, colors, width, height, 1);
  const scale = width / 66;
  const size = Math.min(lane / 3, scale);
  const x = 7 * scale;
  const next = x + (gap + carLength) * scale;
  const y = height / 2;
  vehicle(ctx, colors, x, y, 0, size, true);
  vehicle(ctx, colors, next, y, 0, size, false);
  const start = x + (carLength - rearOverhang) * size;
  const end = next - rearOverhang * size;
  const line = y + lane * 0.27;
  ctx.fillStyle = colors.surface;
  ctx.fillRect(start, line, end - start, 2);
  for (const position of [start, end]) ctx.fillRect(position, line - 5, 2, 12);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 16px "Atkinson Hyperlegible Next", sans-serif';
  ctx.fillStyle = colors.ink;
  ctx.fillText(gap + ' m', (start + end) / 2, y + lane * 0.7);
  ctx.fillText('12 m/s', x, y - lane * 0.7);
  ctx.fillText('10 m/s', next, y - lane * 0.7);
}

export function Following() {
  const [gap, setGap] = useState(20);
  const acceleration = idmAcceleration(
    { x: 0, speed: 12, targetSpeed: 18 },
    { x: gap + carLength, speed: 10 },
  );
  const canvas = useSceneCanvas((ctx, colors, width, height) =>
    drawFollowing(ctx, colors, width, height, gap),
  );
  return (
    <VStack className="guide-demo" gap={4}>
      <canvas
        ref={canvas}
        className="guide-road"
        role="img"
        aria-label="A car traveling at 12 meters per second approaches a car traveling at 10 meters per second."
      />
      <Slider
        label="Following gap"
        value={gap}
        onChange={setGap}
        min={6}
        max={48}
        formatValue={(value) => value + ' m'}
        valueDisplay="text"
      />
      <HStack hAlign="between" vAlign="center" gap={3}>
        <Text type="large">{acceleration < 0 ? 'Braking' : 'Accelerating'}</Text>
        <Text type="code">{acceleration.toFixed(2)} m/s²</Text>
      </HStack>
    </VStack>
  );
}
