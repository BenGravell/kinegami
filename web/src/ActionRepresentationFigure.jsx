import { useEffect, useRef, useState } from 'react';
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
  const speed = Math.max(0, drive.speed + acceleration * dt);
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

function Pedal({ label, value, kind }) {
  return (
    <div className={`drive-pedal drive-pedal-${kind}`}>
      <div className="drive-pedal-track" aria-hidden="true">
        <div className="drive-pedal-fill" style={{ height: `${value * 100}%` }} />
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
  const project = ([x, y]) => [320 + (x - drive.x) * 5, 150 - (y - drive.y) * 5];
  const trail = drive.trail
    .map((point, i) => `${i ? 'L' : 'M'}${project(point).join(' ')}`)
    .join(' ');
  const angle = (-drive.heading * 180) / Math.PI;

  return (
    <figure className="action-turn drive-figure">
      <div className="drive-stage">
        <svg
          className="drive-road"
          viewBox="0 0 640 300"
          role="img"
          aria-label="A car follows a continuously generated path as acceleration and curvature change."
        >
          <defs>
            <pattern
              id="drive-grid"
              width="40"
              height="40"
              patternUnits="userSpaceOnUse"
              patternTransform={`translate(${(320 - drive.x * 5) % 40} ${(150 + drive.y * 5) % 40})`}
            >
              <path d="M40 0H0V40" fill="none" stroke="currentColor" strokeOpacity="0.12" />
            </pattern>
          </defs>
          <rect width="640" height="300" fill="url(#drive-grid)" />
          <path className="drive-trail-outer" d={trail} />
          <path className="drive-trail" d={trail} />
          <g transform={`translate(320 150) rotate(${angle})`} className="drive-car">
            <rect x="-14" y="-7" width="28" height="14" rx="5" />
            <path d="M4 -5 L8 -4 L8 4 L4 5 Z" />
          </g>
        </svg>
        <div className="drive-speed">
          <strong>{Math.round(drive.speed * 3.6)}</strong>
          <span>km/h</span>
        </div>
        <div className="drive-hud" aria-label="Illustrative actuator positions">
          <div className="drive-wheel-wrap">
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
            <span>Steering</span>
          </div>
          <Pedal label="Brake" value={brake} kind="brake" />
          <Pedal label="Throttle" value={throttle} kind="throttle" />
        </div>
      </div>
      <div className="drive-readouts">
        <p>
          <span>Throttle / brake →</span> <strong>Acceleration</strong>{' '}
          {acceleration >= 0 ? '+' : ''}
          {acceleration.toFixed(2)} m/s²
        </p>
        <p>
          <span>Steering →</span> <strong>Curvature</strong> {curvature >= 0 ? '+' : ''}
          {curvature.toFixed(3)} 1/m
        </p>
      </div>
      <p className="drive-explanation">
        <strong>The essential rule of car motion</strong> is that the car moves in the direction it
        faces. Acceleration changes speed over time. Curvature changes heading per metre, so turning
        the wheel while stopped leaves the car facing the same way.
      </p>
    </figure>
  );
}
