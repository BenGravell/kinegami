import { drawFocusCar, pedalColor } from './trajectoryDrawing.js';
import { Card } from '@astryxdesign/core/Card';
import SpeedGauge from './SpeedGauge.jsx';
import { carLength, carWidth, sceneGridSpacing } from './carSprite.js';
import { rollout } from './rollout.js';
import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { now, requestFrame, cancelFrame } from './storyClock.js';

// Illustrative controls: acceleration is the net longitudinal action, while
// curvature is the change in heading per metre travelled.
function controls(t) {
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

function initialDrive() {
  return { time: 0, x: 0, y: 0, heading: 0, speed: 7, trail: [[0, 0]] };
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
  };
}

const horizon = 3;
const rate = 24;
function drawDrive(canvas, drive, forecast) {
  const ctx = canvas.getContext('2d');
  const width = canvas.clientWidth,
    height = canvas.clientHeight;
  const ratio = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const scale = Math.min(8, width / 78, height / 76);
  ctx.translate(width / 2, height / 2);
  const grid = sceneGridSpacing * scale;
  const theme = getComputedStyle(canvas);
  const orange = theme.getPropertyValue('--color-text-accent').trim();
  ctx.strokeStyle = theme.getPropertyValue('--color-border').trim();
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (
    let x = ((-drive.x * scale) % grid) - Math.ceil(width / 2 / grid) * grid;
    x < width / 2;
    x += grid
  ) {
    ctx.moveTo(x, -height / 2);
    ctx.lineTo(x, height / 2);
  }
  for (
    let y = ((drive.y * scale) % grid) - Math.ceil(height / 2 / grid) * grid;
    y < height / 2;
    y += grid
  ) {
    ctx.moveTo(-width / 2, y);
    ctx.lineTo(width / 2, y);
  }
  ctx.stroke();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = carWidth * scale * 1.4;
  ctx.strokeStyle = 'rgba(120,120,120,0.35)';
  ctx.beginPath();
  for (const [x, y] of drive.trail) ctx.lineTo((x - drive.x) * scale, (drive.y - y) * scale);
  ctx.stroke();
  ctx.rotate(-drive.heading);
  const { points, speeds } = forecast;
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1],
      [u, v] = points[i];
    if (x === u && y === v) continue;
    const gradient = ctx.createLinearGradient(x * scale, -y * scale, u * scale, -v * scale);
    gradient.addColorStop(0, pedalColor(speeds[i - 1] - drive.speed, orange));
    gradient.addColorStop(1, pedalColor(speeds[i] - drive.speed, orange));
    ctx.strokeStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(x * scale, -y * scale);
    ctx.lineTo(u * scale, -v * scale);
    ctx.stroke();
  }
  drawFocusCar(ctx, (carLength * scale) / 2, 0, 0, scale);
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
  const canvas = useRef(null);
  const forecast = rollout(
    horizon * rate + 1,
    () => [acceleration, curvature],
    drive.speed,
    rate,
    Infinity,
    -Infinity,
  );
  const color = pedalColor(forecast.speeds.at(-1) - drive.speed);
  const repaint = useRef(null);
  useLayoutEffect(() => {
    const surface = canvas.current;
    repaint.current = () => drawDrive(surface, drive, forecast);
    repaint.current();
  }, [drive, forecast]);
  useLayoutEffect(() => {
    const resize = new ResizeObserver(() => repaint.current());
    resize.observe(canvas.current);
    return () => resize.disconnect();
  }, []);
  return (
    <figure className="action-turn drive-figure">
      <section className="drive-stage">
        <canvas
          ref={canvas}
          className="drive-road"
          role="img"
          aria-label="Grey shows the past path. The next three seconds assume constant steering and pedal inputs. Blue shows a speed gain and orange a speed loss relative to now."
        />
        <Card className="drive-speed highway-kpi" variant="muted" padding={2}>
          <SpeedGauge value={drive.speed} max={25} />
          <strong>
            {drive.speed.toFixed(1)} <span>m/s</span>
          </strong>
        </Card>
        <section className="drive-legend" aria-label="Trajectory legend">
          <p>
            <span className="drive-legend-swatch drive-legend-past" aria-hidden="true" />
            Past path
          </p>
          <p>
            <span className="drive-legend-swatch drive-legend-future" aria-hidden="true" />
            Next 3 s with actions held constant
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
