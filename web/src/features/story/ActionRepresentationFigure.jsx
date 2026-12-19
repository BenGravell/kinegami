import {
  drawBackdrop,
  drawTrails,
  drawVehicle,
  pedalColor,
} from '../../visualization/trajectoryDrawing.js';
import { Card } from '@astryxdesign/core/Card';
import { Text } from '@astryxdesign/core/Text';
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
  return {
    time: 0,
    x: 0,
    y: 0,
    heading: 0,
    speed: 7,
    trail: [[0, 0]],
    history: [ratesAt(0, 7, 0)],
  };
}

function advance(drive, dt) {
  const { acceleration, curvature } = controls(drive.time + dt / 2);
  const speed = drive.speed + acceleration * dt;
  const distance = ((drive.speed + speed) / 2) * dt;
  const turn = curvature * distance;
  const x = drive.x + distance * Math.cos(drive.heading + turn / 2);
  const y = drive.y + distance * Math.sin(drive.heading + turn / 2);
  const time = drive.time + dt;
  const heading = drive.heading + turn;
  const history = drive.history;
  return {
    time,
    x,
    y,
    heading,
    speed,
    trail: [...drive.trail.slice(-179), [x, y]],
    history:
      time - history.at(-1).time >= 1 / rate
        ? [
            ...history.filter((sample) => sample.time >= time - horizon),
            ratesAt(time, speed, heading),
          ]
        : history,
  };
}

const horizon = 3;
const rate = 24;
function drawDrive(ctx, colors, width, height, drive, forecast) {
  // Leave the two-line legend clear of the forecast on short screens.
  const legendHeight = width < 550 && height < 200 ? Math.min(36, height / 3) : 0;
  const scale = Math.min(8, width / 78, (height - legendHeight) / 76);
  const ox = width / 2 - drive.x * scale;
  const oy = (height + legendHeight) / 2 + drive.y * scale;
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

function Instrument({ symbol, label, value, unit, children }) {
  return (
    <Card className="drive-instrument" variant="muted" padding={2}>
      <div className="drive-icon" aria-hidden="true">
        {children}
      </div>
      <div className="drive-reading">
        <div>
          <var>{symbol}</var> {label}
        </div>
        <strong>
          {value}
          <small>{unit}</small>
        </strong>
      </div>
    </Card>
  );
}

function PositionGauge({ value, range, vertical }) {
  return (
    <svg viewBox="0 0 48 48">
      <path d="M4 24H44 M24 4V44" stroke="var(--color-border)" strokeWidth="2" />
      <g transform={vertical ? 'rotate(-90 24 24)' : undefined}>
        <path d="M4 24H44 M39 19L44 24 39 29" fill="none" stroke="currentColor" strokeWidth="2" />
        <circle cx={24 + (18 * value) / range} cy="24" r="5" fill="currentColor" />
      </g>
    </svg>
  );
}

function Instruments({ drive, acceleration, curvature }) {
  const degrees = (drive.heading * 180) / Math.PI;
  // Expand both axes smoothly as the car moves away from the origin.
  const range = Math.hypot(35, drive.x, drive.y);
  const steering = curvature / 0.08;
  return (
    <div className="drive-instruments">
      <Kinematics drive={drive} />
      <section className="drive-state">
        <Text as="h3" type="label" weight="bold">
          State
        </Text>
        <Instrument symbol="x" label="Position" value={drive.x.toFixed(1)} unit="m">
          <PositionGauge value={drive.x} range={range} />
        </Instrument>
        <Instrument symbol="y" label="Position" value={drive.y.toFixed(1)} unit="m">
          <PositionGauge value={drive.y} range={range} vertical />
        </Instrument>
        <Instrument symbol="θ" label="Heading" value={Math.round(degrees)} unit="°">
          <svg viewBox="0 0 48 48" aria-hidden="true">
            <circle
              cx="24"
              cy="24"
              r="19"
              fill="white"
              stroke="var(--color-border)"
              strokeWidth="4"
            />
            <path d="M5 24H43 M24 5V43" stroke="var(--color-border)" />
            <path
              d="M40 24 13 16 18 24 13 32Z"
              fill="currentColor"
              transform={`rotate(${-degrees} 24 24)`}
            />
          </svg>
        </Instrument>
        <Instrument symbol="v" label="Velocity" value={drive.speed.toFixed(1)} unit="m/s">
          <SpeedGauge value={drive.speed} max={25} />
        </Instrument>
      </section>
      <section className="drive-action">
        <Text as="h3" type="label" weight="bold">
          Action
        </Text>
        <Instrument symbol="a" label="Acceleration" value={acceleration.toFixed(2)} unit="m/s²">
          <div className="drive-pedals">
            {[-1, 1].map((sign) => (
              <div key={sign} className="drive-pedal-track">
                <div
                  style={{
                    height: `${Math.max(0, (sign * acceleration) / 1.6) * 100}%`,
                    backgroundColor: pedalColor(sign),
                  }}
                />
              </div>
            ))}
          </div>
        </Instrument>
        <Instrument symbol="κ" label="Curvature" value={curvature.toFixed(3)} unit="1/m">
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
        </Instrument>
      </section>
    </div>
  );
}

function ratesAt(time, speed, heading) {
  const { acceleration, curvature } = controls(time);
  return {
    time,
    x: speed * Math.cos(heading),
    y: speed * Math.sin(heading),
    θ: speed * curvature,
    v: acceleration,
  };
}

const equations = [
  [
    'x',
    <mrow>
      <mi>v</mi>
      <mspace width="0.17em" />
      <mi mathvariant="normal">cos</mi>
      <mo>⁡</mo>
      <mi>θ</mi>
    </mrow>,
    12,
    'm/s',
  ],
  [
    'y',
    <mrow>
      <mi>v</mi>
      <mspace width="0.17em" />
      <mi mathvariant="normal">sin</mi>
      <mo>⁡</mo>
      <mi>θ</mi>
    </mrow>,
    12,
    'm/s',
  ],
  [
    'θ',
    <mrow>
      <mi>v</mi>
      <mi>κ</mi>
    </mrow>,
    1,
    'rad/s',
  ],
  ['v', <mi>a</mi>, 1.6, 'm/s²'],
];

function Kinematics({ drive }) {
  const nowRates = ratesAt(drive.time, drive.speed, drive.heading);
  return (
    <section className="car-equations">
      <Text as="h3" type="label" weight="bold">
        Kinematics
      </Text>

      {equations.map(([symbol, expression, scale, unit]) => {
        const value = nowRates[symbol];
        const y = (rateValue) => 20 - (16 * rateValue) / scale;
        const points = drive.history
          .map(
            (sample) =>
              `${100 - (100 * (drive.time - sample.time)) / horizon},${y(sample[symbol])}`,
          )
          .join(' ');
        return (
          <Card className="drive-instrument car-rate" variant="muted" padding={2} key={symbol}>
            <svg
              className="rate-trace"
              viewBox="0 0 100 40"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                d="M0 20H100"
                stroke="var(--color-border)"
                strokeDasharray="3 3"
                vectorEffect="non-scaling-stroke"
              />
              <polyline
                points={`${points} 100,${y(value)}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
              <line
                x1="100"
                x2="100"
                y1={y(value)}
                y2={y(value)}
                stroke="currentColor"
                strokeLinecap="round"
                strokeWidth="7"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <section className="drive-reading">
              <math>
                <mover>
                  <mi>{symbol}</mi>
                  <mo>˙</mo>
                </mover>
                <mo>=</mo>
                {expression}
              </math>
              <strong>
                ={' '}
                <bdi>
                  {value > 0 ? '+' : ''}
                  {value.toFixed(2)} <small>{unit}</small>
                </bdi>
              </strong>
            </section>
          </Card>
        );
      })}
    </section>
  );
}

export default function ActionRepresentationFigure({
  children,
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
  const forecast = rollout(
    horizon * rate + 1,
    () => [acceleration, curvature],
    drive.speed,
    rate,
    Infinity,
    -Infinity,
  );
  const canvas = useSceneCanvas((ctx, colors, width, height) =>
    drawDrive(ctx, colors, width, height, drive, forecast),
  );
  return (
    <>
      <header className="story-intro">
        {children}
        <p>
          What if we recorded what the driver did? Acceleration changes velocity. Curvature changes
          heading as the car travels. Kinematics shows how fast each part of the state is changing.
        </p>
      </header>
      <section className="story-evidence" aria-label="Trajectory representation interactive figure">
        <figure className="action-turn drive-figure">
          <Instruments drive={drive} acceleration={acceleration} curvature={curvature} />
          <section className="drive-stage">
            <canvas
              ref={canvas}
              className="drive-road"
              role="img"
              aria-label="Grey shows the past path. The next three seconds assume constant steering and pedal inputs. Blue shows a speed gain and orange a speed loss relative to now."
            />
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
          </section>
        </figure>
      </section>
    </>
  );
}
