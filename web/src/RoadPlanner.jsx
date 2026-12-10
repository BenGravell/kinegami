import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Grid } from '@astryxdesign/core/Grid';
import { Pause, Play, RotateCcw, Route } from 'lucide-react';
import bankUrl from '../../data/models/continuous-speed-bank.json?url';
import { loadStoryJson } from './preloadStory.js';
import { oceanColor } from './ocean.js';
import { carLength, carSprite, carWidth, sceneGridSpacing } from './carSprite.js';
import {
  initialHighway,
  randomHighway,
  roadCenter,
  roadHalfWidth,
  speedLimit,
  stepHighway,
  trafficPose,
} from './roadPlanner.js';

function Car({ pose, highlighted = false }) {
  const sx = carLength / carSprite.width;
  const sy = carWidth / carSprite.height;
  return (
    <g transform={`translate(${pose.x} ${pose.y}) rotate(${(pose.heading * 180) / Math.PI})`}>
      <rect
        x={-carLength / 2}
        y={-carWidth / 2}
        width={carLength}
        height={carWidth}
        rx={carSprite.bodyRadius * sx}
        fill={highlighted ? 'var(--color-text-accent)' : 'var(--color-text-secondary)'}
      />
      <rect
        x={-carLength / 2 + carSprite.windowX * sx}
        y={-carWidth / 2 + carSprite.windowY * sy}
        width={carSprite.windowWidth * sx}
        height={carSprite.windowHeight * sy}
        rx={carSprite.windowRadius * sx}
        fill="white"
        fillOpacity="0.65"
      />
    </g>
  );
}

function Simulation({ bank, introduction }) {
  const [state, setState] = useState(initialHighway);
  const [viewWidth, setViewWidth] = useState(80);
  const figure = useRef(null);
  const [running, setRunning] = useState(
    () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => setState((current) => stepHighway(bank, current)), 100);
    return () => window.clearInterval(timer);
  }, [bank, running]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setViewWidth((110 * width) / height);
    });
    observer.observe(figure.current);
    return () => observer.disconnect();
  }, []);

  const { ego, traffic, plan, road } = state;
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
  const roadY = roadCenter(ego.x, road);
  const roadPoints = Array.from({ length: 151 }, (_, index) => {
    const x = left + index;
    return `${x},${roadCenter(x, road)}`;
  }).join(' ');
  const firstDash = Math.floor(left / 4) * 4;
  const laneDashes = Array.from({ length: 29 }, (_, index) => {
    const start = firstDash + index * 4;
    return Array.from({ length: 5 }, (_, point) => {
      const x = start + point * 0.5;
      return `${x},${roadCenter(x, road)}`;
    }).join(' ');
  });
  const gridSpacing = sceneGridSpacing;
  const gridX = Math.floor(left / gridSpacing) * gridSpacing;
  const gridY = Math.floor((roadY - viewWidth / 2) / gridSpacing) * gridSpacing;
  function reset() {
    setState(randomHighway());
    setRunning(true);
  }
  return (
    <section className="highway-panel" aria-label="Neighborhood driving simulation">
      <header className="highway-controls">
        <Grid className="highway-metrics" columns={{ minWidth: 130, max: 4 }} gap={2} width="100%">
          <Card className="highway-kpi" variant="muted" padding={2}>
            <svg className="highway-speed-gauge" viewBox="0 0 48 48" aria-hidden="true">
              <circle className="highway-speed-track" cx="24" cy="24" r="19" pathLength="100" />
              <circle
                className="highway-speed-fill"
                cx="24"
                cy="24"
                r="19"
                pathLength="100"
                strokeDasharray={`${Math.max(0, Math.min(1, ego.speed / speedLimit)) * 75} 100`}
              />
              <circle cx="24" cy="24" r="2" fill="currentColor" />
            </svg>
            <div className="highway-kpi-copy">
              <span className="highway-kpi-label">Speed</span>
              <strong>
                {Math.round(ego.speed)} <small>m/s</small>
              </strong>
              <span className="highway-kpi-note">Limit {speedLimit} m/s</span>
            </div>
          </Card>
          <Card className="highway-kpi" variant="muted" padding={2}>
            <span className="highway-kpi-icon" aria-hidden="true">
              <Route size={21} />
            </span>
            <div className="highway-kpi-copy">
              <span className="highway-kpi-label">Distance</span>
              <strong>
                {Math.round(state.distance).toLocaleString()} <small>m</small>
              </strong>
              <span className="highway-kpi-note">Travelled</span>
            </div>
          </Card>
          <div className="highway-buttons">
            <Button
              label={running ? 'Pause' : 'Play'}
              icon={running ? <Pause size={18} /> : <Play size={18} />}
              onClick={() => setRunning(!running)}
            />
          </div>
          <div className="highway-buttons">
            <Button label="Restart" icon={<RotateCcw size={18} />} onClick={reset} />
          </div>
        </Grid>
        <span className="highway-collision-status" role="status">
          {state.collision ? 'Collision' : ''}
        </span>
      </header>
      <figure className="highway-figure" ref={figure}>
        <svg
          viewBox={`${roadY - viewWidth / 2} ${-left - 110} ${viewWidth} 110`}
          role="img"
          aria-label="Top-down curving neighborhood street with candidate trajectories, selected trajectory and moving traffic"
        >
          <g transform="rotate(-90)">
            <rect
              x={left}
              y={roadY - viewWidth / 2}
              width="110"
              height={viewWidth}
              fill="var(--color-background-muted)"
            />
            <g stroke="var(--color-text-secondary)" strokeWidth="0.06" opacity="0.18">
              {Array.from({ length: Math.ceil(110 / gridSpacing) + 2 }, (_, index) => (
                <line
                  key={`x${index}`}
                  x1={gridX + index * gridSpacing}
                  x2={gridX + index * gridSpacing}
                  y1={roadY - viewWidth / 2}
                  y2={roadY + viewWidth / 2}
                />
              ))}
              {Array.from({ length: Math.ceil(viewWidth / gridSpacing) + 2 }, (_, index) => (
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
            {traffic.map((actor, index) => (
              <Car key={index} pose={trafficPose(actor, road)} />
            ))}
            <Car pose={ego} highlighted />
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
          </g>
        </svg>
      </figure>
      <Collapsible trigger="About the simulation" defaultIsOpen={false} className="highway-details">
        <p>{introduction}</p>
        <p>
          Orange car and line: ego and selected path. The 64 best candidates and six weighted
          hybrids use the Ocean color scale, from dark blue for lower cost to pale green for higher
          cost. Colors blend cost percentile and log-scaled cost distance from the best candidate.
          Dashed lines predict traffic, including lane changes already underway. Red circles mark
          current collisions.
        </p>
        <p>
          Dictionary actions and braking options are added to a road-following baseline for each
          lane and scored. The best candidate, six weighted combinations and the elite average are
          scored again; the highest-scoring action is selected. Traffic actors use the Intelligent
          Driver Model to follow vehicles and return to their desired speeds when the road clears.
        </p>
      </Collapsible>
    </section>
  );
}

export default function HighwayPlanner({ introduction }) {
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
  return <Simulation bank={bank} introduction={introduction} />;
}
