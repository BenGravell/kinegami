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

const minAcceleration = -1.6;
const maxAcceleration = 1.4;
const maxCurvature = 0.085;
const positionRange = 50;

function randomSpeed() {
  return 5 + 4 * Math.random();
}

// The higher harmonics add an S-bend at the crossing of the figure eight.
// Phase is an angle along the path, so its derivatives give the tangent and curvature.
function pathState(phase, direction) {
  const x = 41 * Math.sin(phase) - 9 * Math.sin(3 * phase);
  const y = direction * (17 * Math.sin(2 * phase) - 7 * Math.sin(4 * phase));
  const dx = 41 * Math.cos(phase) - 27 * Math.cos(3 * phase);
  const dy = direction * (34 * Math.cos(2 * phase) - 28 * Math.cos(4 * phase));
  const ddx = -41 * Math.sin(phase) + 81 * Math.sin(3 * phase);
  const ddy = direction * (-68 * Math.sin(2 * phase) + 112 * Math.sin(4 * phase));
  const metersPerRadian = Math.hypot(dx, dy);
  return {
    x,
    y,
    heading: Math.atan2(dy, dx),
    metersPerRadian,
    curvature: (dx * ddy - dy * ddx) / metersPerRadian ** 3,
  };
}

function controls({ speed, curvature, from, to, time }) {
  const targetSpeed = from + (time % 1) * (to - from);
  return {
    acceleration: Math.max(minAcceleration, Math.min(maxAcceleration, targetSpeed - speed)),
    curvature,
  };
}

function initialDrive() {
  const direction = Math.random() < 0.5 ? -1 : 1;
  return {
    time: 0,
    phase: 0,
    direction,
    ...pathState(0, direction),
    speed: 7,
    from: randomSpeed(),
    to: randomSpeed(),
    trail: [[0, 0]],
  };
}

function advance(drive, dt) {
  const { acceleration } = controls(drive);
  const speed = drive.speed + acceleration * dt;
  const distance = ((drive.speed + speed) / 2) * dt;
  // Use the midpoint tangent to advance by distance even as the path stretches.
  const midpoint = drive.phase + distance / (2 * drive.metersPerRadian);
  const { metersPerRadian } = pathState(midpoint, drive.direction);
  const phase = drive.phase + distance / metersPerRadian;
  const position = pathState(phase, drive.direction);
  const time = drive.time + dt;
  const nextSecond = Math.floor(time) !== Math.floor(drive.time);
  return {
    ...drive,
    from: nextSecond ? drive.to : drive.from,
    to: nextSecond ? randomSpeed() : drive.to,
    time,
    phase,
    ...position,
    speed,
    trail: [...drive.trail.slice(-179), [position.x, position.y]],
  };
}

const horizon = 3;
const rate = 24;
const fullColorSpeedDelta = 2;

function forecastSpeedColor(speedDelta, orange) {
  const fraction = Math.min(1, Math.abs(speedDelta) / fullColorSpeedDelta);
  const target = speedDelta < 0 ? orange : '#397af1';
  return `color-mix(in srgb, ${target} ${fraction * 100}%, #b4b4b4)`;
}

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
    paint: (i) => forecastSpeedColor(forecast.speeds[i] - drive.speed, colors.accent),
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

function PositionGauge({ value, vertical }) {
  return (
    <svg viewBox="0 0 48 48">
      <path d="M4 24H44 M24 4V44" stroke="var(--color-border)" strokeWidth="2" />
      <g transform={vertical ? 'rotate(-90 24 24)' : undefined}>
        <path d="M4 24H44 M39 19L44 24 39 29" fill="none" stroke="currentColor" strokeWidth="2" />
        <circle cx={24 + (18 * value) / positionRange} cy="24" r="5" fill="currentColor" />
      </g>
    </svg>
  );
}

function Instruments({ drive, acceleration, curvature }) {
  const degrees = (drive.heading * 180) / Math.PI;
  const steering = curvature / maxCurvature;
  return (
    <div className="drive-instruments">
      <Kinematics drive={drive} acceleration={acceleration} curvature={curvature} />
      <section className="drive-state">
        <Text as="h3" type="label" weight="bold">
          State
        </Text>
        <Instrument symbol="x" label="Position" value={drive.x.toFixed(1)} unit="m">
          <PositionGauge value={drive.x} />
        </Instrument>
        <Instrument symbol="y" label="Position" value={drive.y.toFixed(1)} unit="m">
          <PositionGauge value={drive.y} vertical />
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

function Kinematics({ drive: { speed, heading }, acceleration, curvature }) {
  const nowRates = {
    x: speed * Math.cos(heading),
    y: speed * Math.sin(heading),
    θ: speed * curvature,
    v: acceleration,
  };
  return (
    <section className="car-equations">
      <Text as="h3" type="label" weight="bold">
        Kinematics
      </Text>

      {equations.map(([symbol, expression, unit]) => {
        const value = nowRates[symbol];
        return (
          <Card className="drive-instrument car-rate" variant="muted" padding={2} key={symbol}>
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
                {value > 0 ? '+' : ''}
                {value.toFixed(2)} <small>{unit}</small>
              </strong>
            </section>
          </Card>
        );
      })}
    </section>
  );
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
    'm/s',
  ],
  [
    'θ',
    <mrow>
      <mi>v</mi>
      <mi>κ</mi>
    </mrow>,
    'rad/s',
  ],
  ['v', <mi>a</mi>, 'm/s²'],
];

export default function ActionRepresentationFigure({ children, playing }) {
  const [drive, setDrive] = useState(initialDrive);
  const driveRef = useRef(drive);

  useEffect(() => {
    if (!playing) return;
    let previous = now();
    let frame = requestFrame(tick);
    function tick(stamp) {
      // Bound the integration step after a background tab resumes.
      const elapsed = Math.min(0.1, Math.max(0, (stamp - previous) / 1000));
      previous = stamp;
      const steps = Math.max(1, Math.ceil(elapsed / 0.025));
      for (let i = 0; i < steps; i++) driveRef.current = advance(driveRef.current, elapsed / steps);
      setDrive(driveRef.current);
      frame = requestFrame(tick);
    }
    return () => {
      cancelFrame(frame);
    };
  }, [playing]);

  const { acceleration, curvature } = controls(drive);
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
          What if we knew what the driver did? A minimal kinematic model captures the essence of how
          cars drive. The state is the position (<var>x</var>, <var>y</var>) at the midpoint of the
          rear axle, the angle (<var>θ</var>) the body forward direction makes with the <var>x</var>
          -axis, and the signed speed (<var>v</var>) in the body forward direction.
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
              aria-label={`Grey shows the past path. The next three seconds assume constant steering and pedal inputs. Blue shows higher speed and orange lower speed than now. Full color marks a difference of ${fullColorSpeedDelta} m/s or more.`}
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
