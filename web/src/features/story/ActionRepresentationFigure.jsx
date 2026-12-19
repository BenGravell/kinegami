import {
  drawBackdrop,
  drawTrails,
  drawVehicle,
  pedalColor,
} from '../../visualization/trajectoryDrawing.js';
import { Card } from '@astryxdesign/core/Card';
import SpeedGauge from '../../visualization/SpeedGauge.jsx';
import useSceneCanvas from '../../visualization/useSceneCanvas.js';
import { rollout } from '../../model/rollout.js';
import { useEffect, useRef, useState } from 'react';
import { now, requestFrame, cancelFrame } from '../../story/storyClock.js';

// Illustrative controls: acceleration is the net longitudinal action, while
// curvature is the change in heading per metre travelled.
function sampleControls(t) {
  if (t <= 6) {
    return {
      acceleration: -1.6 + 0.5 * t,
      curvature: 0.32 * (t / 6) * (1 - t / 6),
    };
  }
  return {
    acceleration: 1.4 * Math.cos((t - 6) * 0.32),
    curvature: -0.08 * Math.sin((t - 6) / 1.5),
  };
}

// The dashboard replays one sampled pair per second, interpolated in time.
function controls(t) {
  const second = Math.floor(t);
  const fraction = t - second;
  const from = sampleControls(second);
  const to = sampleControls(second + 1);
  return {
    acceleration: from.acceleration + fraction * (to.acceleration - from.acceleration),
    curvature: from.curvature + fraction * (to.curvature - from.curvature),
  };
}

function initialDrive() {
  return { time: 0, x: 0, y: 0, heading: 0, speed: 7, trail: [[0, 0]], trailTimes: [0] };
}

function advance(drive, dt) {
  const { acceleration, curvature } = controls(drive.time + dt / 2);
  const speed = drive.speed + acceleration * dt;
  const distance = ((drive.speed + speed) / 2) * dt;
  const turn = curvature * distance;
  const x = drive.x + distance * Math.cos(drive.heading + turn / 2);
  const y = drive.y + distance * Math.sin(drive.heading + turn / 2);
  return {
    time: drive.time + dt,
    x,
    y,
    heading: drive.heading + turn,
    speed,
    trail: [...drive.trail.slice(-179), [x, y]],
    trailTimes: [...drive.trailTimes.slice(-179), drive.time + dt],
  };
}

const horizon = 3;
const rate = 24;
function drawDrive(ctx, colors, width, height, drive, forecast) {
  const scale = Math.min(8, width / 78, height / 76);
  const ox = width / 2 - drive.x * scale;
  const oy = height / 2 + drive.y * scale;
  drawBackdrop(ctx, colors, width, height, scale, ox, oy);
  ctx.translate(ox, oy);
  ctx.scale(scale, -scale);
  drawTrails(ctx, colors, { past: drive.trail });
  ctx.translate(drive.x, drive.y);
  ctx.rotate(drive.heading);
  drawTrails(ctx, colors, {
    future: forecast.points,
    paint: (i) => pedalColor(forecast.speeds[i] - drive.speed, colors.accent),
  });
  drawVehicle(ctx, 0, 0, 0, colors);
}

function PoseGauge({ x, y, heading }) {
  const degrees = (heading * 180) / Math.PI;
  return (
    <Card className="drive-pose highway-kpi" variant="muted" padding={2}>
      <svg className="highway-kpi-icon" viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="24" r="19" fill="white" stroke="var(--color-border)" strokeWidth="4" />
        <path d="M5 24H43 M24 5V43" stroke="var(--color-border)" />
        <path
          d="M40 24 13 16 18 24 13 32Z"
          fill="currentColor"
          transform={`rotate(${-degrees} 24 24)`}
        />
      </svg>
      <dl aria-label="Vehicle pose">
        <dt>x</dt>
        <dd>{x.toFixed(1)} m</dd>
        <dt>y</dt>
        <dd>{y.toFixed(1)} m</dd>
        <dt>Heading</dt>
        <dd>{Math.round(degrees)}°</dd>
      </dl>
    </Card>
  );
}

function Pedal({ label, value, kind, color }) {
  return (
    <div className={`drive-pedal drive-pedal-${kind}`}>
      <div className="drive-pedal-track" aria-hidden="true">
        <div
          className="drive-pedal-fill"
          style={{ backgroundColor: color, height: `${value * 100}%` }}
        />
      </div>
      <span>{label}</span>
      <strong>{Math.round(value * 100)}%</strong>
    </div>
  );
}

export default function ActionRepresentationFigure({
  autoplay,
  scene,
  onAdvance,
  startPhaseProgress,
}) {
  const driveRef = useRef(initialDrive());
  const [drive, setDrive] = useState(driveRef.current);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches && !autoplay) return;
    const start = now();
    const stop = autoplay ? startPhaseProgress('Representing motion', scene.duration, start) : null;
    let previous = start;
    let advanced = false;
    let frame = requestFrame(tick);
    function tick(stamp) {
      // Bound the integration step after a background tab resumes.
      const elapsed = Math.min(0.1, Math.max(0, (stamp - previous) / 1000));
      previous = stamp;
      const steps = Math.max(1, Math.ceil(elapsed / 0.025));
      for (let i = 0; i < steps; i++) driveRef.current = advance(driveRef.current, elapsed / steps);
      setDrive(driveRef.current);
      if (autoplay && !advanced && stamp - start >= scene.duration) {
        advanced = true;
        onAdvance();
      }
      frame = requestFrame(tick);
    }
    return () => {
      cancelFrame(frame);
      stop?.();
    };
  }, [autoplay, scene.duration, onAdvance, startPhaseProgress]);

  const { acceleration, curvature } = controls(drive.time);
  const throttle = Math.max(0, acceleration / 1.6);
  const brake = Math.max(0, -acceleration / 1.6);
  const steering = curvature / 0.08;
  const forecast = rollout(
    horizon * rate + 1,
    () => [acceleration, curvature],
    drive.speed,
    rate,
    Infinity,
    -Infinity,
  );
  const color = pedalColor(forecast.speeds.at(-1) - drive.speed);
  const canvas = useSceneCanvas((ctx, colors, width, height) =>
    drawDrive(ctx, colors, width, height, drive, forecast),
  );
  return (
    <figure className="action-turn drive-figure">
      <section className="drive-stage">
        <canvas
          ref={canvas}
          className="drive-road"
          role="img"
          aria-label="Grey shows the past path. The next three seconds assume constant steering and pedal inputs. Blue shows a speed gain and orange a speed loss relative to now."
        />
        <div className="drive-instruments">
          <PoseGauge x={drive.x} y={drive.y} heading={drive.heading} />
          <Card className="drive-speed highway-kpi" variant="muted" padding={2}>
            <SpeedGauge value={drive.speed} max={25} />
            <strong>
              {drive.speed.toFixed(1)} <span>m/s</span>
            </strong>
          </Card>
        </div>
        <section className="drive-legend" aria-label="Trajectory legend">
          <p>
            <span className="drive-legend-swatch drive-legend-past" aria-hidden="true" />
            Past Trajectory (3s)
          </p>
          <p>
            <span className="drive-legend-swatch drive-legend-future" aria-hidden="true" />
            Future Predicted Trajectory (3s)
          </p>
          <p>
            <span className="drive-legend-swatch drive-legend-blue" aria-hidden="true" />
            Faster than now
          </p>
          <p>
            <span className="drive-legend-swatch drive-legend-orange" aria-hidden="true" />
            Slower than now
          </p>
        </section>
        <section className="drive-hud" aria-label="Illustrative actuator positions">
          <section className="drive-wheel-wrap">
            <svg
              className="drive-wheel"
              viewBox="0 0 80 80"
              aria-hidden="true"
              style={{ transform: `rotate(${-steering * 120}deg)` }}
            >
              <circle cx="40" cy="40" r="32" />
              <circle cx="40" cy="40" r="8" />
              <path d="M9 34 L32 39 M71 34 L48 39 M40 48 L40 72" />
            </svg>

            <p>
              Curvature
              <strong>
                {curvature >= 0 ? '+' : ''}
                {curvature.toFixed(3)} 1/m
              </strong>
            </p>
          </section>
          <section className="drive-pedals">
            <Pedal label="Brake" value={brake} kind="brake" color={color} />
            <Pedal label="Throttle" value={throttle} kind="throttle" color={color} />
            <p>
              Acceleration
              <strong>
                {acceleration >= 0 ? '+' : ''}
                {acceleration.toFixed(2)} m/s²
              </strong>
            </p>
          </section>
        </section>
      </section>
    </figure>
  );
}
