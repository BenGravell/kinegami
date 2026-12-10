import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import bankUrl from '../../data/models/continuous-speed-bank.json?url';
import { loadStoryJson } from './preloadStory.js';
import { oceanColor } from './ocean.js';
import {
  initialHighway,
  roadCenter,
  roadHalfWidth,
  speedLimit,
  stepHighway,
  trafficPose,
} from './roadPlanner.js';

function Simulation({ bank }) {
  const [state, setState] = useState(initialHighway);
  const [running, setRunning] = useState(
    () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => setState((current) => stepHighway(bank, current)), 100);
    return () => window.clearInterval(timer);
  }, [bank, running]);

  const { ego, traffic, plan } = state;
  const visiblePaths = plan ? [...plan.elites, ...plan.hybrids] : [];
  const costColors = new Map();
  if (visiblePaths.length) {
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
  }
  const left = ego.x - 20;
  const roadY = roadCenter(ego.x);
  const roadPoints = Array.from({ length: 151 }, (_, index) => {
    const x = left + index;
    return `${x},${roadCenter(x)}`;
  }).join(' ');
  const firstDash = Math.floor(left / 4) * 4;
  const laneDashes = Array.from({ length: 29 }, (_, index) => {
    const start = firstDash + index * 4;
    return Array.from({ length: 5 }, (_, point) => {
      const x = start + point * 0.5;
      return `${x},${roadCenter(x)}`;
    }).join(' ');
  });
  const gridSpacing = 10;
  const gridX = Math.floor(left / gridSpacing) * gridSpacing;
  const gridY = Math.floor((roadY - 30) / gridSpacing) * gridSpacing;
  function reset() {
    setState(initialHighway());
    setRunning(true);
  }
  return (
    <section className="highway-panel" aria-label="Neighborhood driving simulation">
      <header className="highway-controls">
        <Button label={running ? 'Pause' : 'Play'} onClick={() => setRunning(!running)} />
        <Button label="Restart" onClick={reset} />
        <output aria-live="polite">
          {`${Math.round(ego.speed)} m/s · ${Math.round(state.distance)} m travelled · limit ${speedLimit} m/s${state.collision ? ' · collision' : ''}`}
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
          <g stroke="var(--color-text-secondary)" strokeWidth="0.06" opacity="0.18">
            {Array.from({ length: 13 }, (_, index) => (
              <line
                key={`x${index}`}
                x1={gridX + index * gridSpacing}
                x2={gridX + index * gridSpacing}
                y1={roadY - 30}
                y2={roadY + 30}
              />
            ))}
            {Array.from({ length: 8 }, (_, index) => (
              <line
                key={`y${index}`}
                x1={left}
                x2={left + 110}
                y1={gridY + index * gridSpacing}
                y2={gridY + index * gridSpacing}
              />
            ))}
          </g>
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
          {laneDashes.map((points, index) => (
            <polyline
              key={firstDash + index * 4}
              points={points}
              fill="none"
              stroke="var(--color-text-secondary)"
              strokeWidth="0.12"
            />
          ))}
          {visiblePaths.map((path, index) => (
            <polyline
              key={index}
              points={path.points.map((point) => point.join(',')).join(' ')}
              fill="none"
              stroke={costColors.get(path.score)}
              strokeWidth="0.1"
              opacity="0.65"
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
          {state.collisions?.map((collision, index) => (
            <circle
              key={index}
              cx={collision.x}
              cy={collision.y}
              r="2"
              fill="#e00000"
              fillOpacity="0.35"
              stroke="#e00000"
              strokeWidth="0.3"
            />
          ))}
        </svg>
        <figcaption>
          Orange car and line: ego and selected path. The 64 best candidates and six weighted
          hybrids use the Ocean color scale, from dark blue for lower cost to pale green for higher
          cost. Colors blend cost percentile and log-scaled cost distance from the best candidate.
          Dashed lines predict traffic using constant acceleration and curvature. Red circles mark
          current collisions.
        </figcaption>
      </figure>
      <p className="highway-cost">
        Dictionary actions and braking options are added to a road-following baseline for each lane
        and scored. The best candidate, six weighted combinations and the elite average are scored
        again; the highest-scoring action is selected.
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
