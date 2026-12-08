import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import bankUrl from '../../data/models/continuous-speed-bank.json?url';
import { loadStoryJson } from './preloadStory.js';
import {
  initialHighway,
  roadCenter,
  roadHalfWidth,
  speedLimit,
  stepHighway,
  targetSpeed,
  trafficPose,
} from './highwayPlanner.js';

function Simulation({ bank }) {
  const [state, setState] = useState(initialHighway);
  const [running, setRunning] = useState(
    () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    if (!running || state.collision || state.noFeasiblePath) return undefined;
    const timer = window.setInterval(() => setState((current) => stepHighway(bank, current)), 100);
    return () => window.clearInterval(timer);
  }, [bank, running, state.collision, state.noFeasiblePath]);

  const { ego, traffic, plan } = state;
  const left = ego.x - 20;
  const roadY = roadCenter(ego.x);
  const roadPoints = Array.from({ length: 151 }, (_, index) => {
    const x = left + index;
    return `${x},${roadCenter(x)}`;
  }).join(' ');
  function reset() {
    setState(initialHighway());
    setRunning(true);
  }
  return (
    <section className="highway-panel" aria-label="Neighborhood driving simulation">
      <header className="highway-controls">
        <Button
          label={running && !state.collision && !state.noFeasiblePath ? 'Pause' : 'Play'}
          onClick={() => setRunning(!running)}
          isDisabled={state.collision || state.noFeasiblePath}
        />
        <Button label="Restart" onClick={reset} />
        <output aria-live="polite">
          {state.collision
            ? `Collision with ${state.collisionReason} · restart to try again`
            : state.noFeasiblePath
              ? 'No feasible trajectory · restart to try again'
              : `${Math.round(ego.speed)} m/s · ${Math.round(state.distance)} m travelled · limit ${speedLimit} m/s · target ${targetSpeed} m/s`}
        </output>
      </header>
      <figure className="highway-figure">
        <svg
          viewBox={`${left} ${roadY - 30} 110 60`}
          role="img"
          aria-label="Top-down curving neighborhood street with candidate trajectories, selected trajectory and moving traffic"
        >
          <rect
            x={left}
            y={roadY - 30}
            width="110"
            height="60"
            fill="var(--color-background-muted)"
          />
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
          <polyline
            points={roadPoints}
            fill="none"
            stroke="var(--color-text-secondary)"
            strokeWidth="0.12"
            strokeDasharray="2 2"
          />
          {plan?.paths.map((path, index) => (
            <polyline
              key={index}
              points={path.points.map((point) => point.join(',')).join(' ')}
              fill="none"
              stroke="var(--color-text-secondary)"
              strokeWidth="0.08"
              opacity="0.13"
            />
          ))}
          {plan?.best && (
            <polyline
              points={plan.best.points.map((point) => point.join(',')).join(' ')}
              fill="none"
              stroke="var(--color-text-accent)"
              strokeWidth="0.3"
            />
          )}
          {plan?.predictions.map((points, index) => (
            <polyline
              key={index}
              points={points.map((point) => point.join(',')).join(' ')}
              fill="none"
              stroke="var(--color-text-secondary)"
              strokeWidth="0.25"
              strokeDasharray="1 1"
            />
          ))}
          {traffic.map((actor, index) => {
            const car = trafficPose(actor);
            return (
              <rect
                key={index}
                x={car.x - 2.2}
                y={car.y - 0.9}
                width="4.4"
                height="1.8"
                rx="0.5"
                fill="var(--color-text-secondary)"
                transform={`rotate(${(car.heading * 180) / Math.PI} ${car.x} ${car.y})`}
              />
            );
          })}
          <rect
            x={ego.x - 2.2}
            y={ego.y - 0.9}
            width="4.4"
            height="1.8"
            rx="0.5"
            fill="var(--color-text-accent)"
            transform={`rotate(${(ego.heading * 180) / Math.PI} ${ego.x} ${ego.y})`}
          />
        </svg>
        <figcaption>
          Colored car and line: ego and selected path. Gray lines: feasible candidate rollouts from
          512 actions, including mirrored actions. Dashed lines predict traffic using constant
          acceleration and curvature.
        </figcaption>
      </figure>
      <p className="highway-cost">
        Candidates crossing the road edge or predicted to collide are filtered out before scoring.
        Score = progress − following-gap, lane and target-speed costs
      </p>
    </section>
  );
}

export default function HighwayPlanner() {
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
  return <Simulation bank={bank} />;
}
