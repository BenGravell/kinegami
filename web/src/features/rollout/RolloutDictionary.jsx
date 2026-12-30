import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Slider } from '@astryxdesign/core/Slider';
import { trajectoryPose } from '../../visualization/trajectoryPose.js';
import { carCenterOffset, carSprite } from '../../visualization/carSprite.js';
import { learnedTrajectories } from '../planner/quinticPlanner.js';
import { duration } from '../planner/quinticAxis.js';
import { laneWidth } from '../planner/roadPlanner.js';
import terminalStates from '../planner/terminalStates.json' with { type: 'json' };

function MovingCandidates({ paths, duration }) {
  const motionRef = useRef(null);
  const startRef = useRef();
  useLayoutEffect(() => {
    const element = motionRef.current;
    const motion = window.matchMedia('(prefers-reduced-motion: no-preference)');
    let frame;
    let visible = false;
    function render(now) {
      if (startRef.current === undefined) startRef.current = now;
      const progress = ((now - startRef.current) / (duration * 1000)) % 1;
      paths.forEach(({ points, headings }, index) => {
        const [x, y, angle] = trajectoryPose(points, headings, progress * (points.length - 1));
        element.children[index].setAttribute(
          'transform',
          `translate(${x} ${y}) rotate(${(angle * 180) / Math.PI})`,
        );
      });
    }
    function tick(now) {
      render(now);
      frame = requestAnimationFrame(tick);
    }
    function update() {
      cancelAnimationFrame(frame);
      if (visible && motion.matches) frame = requestAnimationFrame(tick);
    }
    if (startRef.current !== undefined && motion.matches) render(performance.now());
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(element.ownerSVGElement);
    motion.addEventListener('change', update);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener('change', update);
    };
  }, [paths, duration]);
  return (
    <g ref={motionRef}>
      {paths.map(({ points, headings }, index) => (
        <g
          key={index}
          transform={`translate(${points[0][0]} ${points[0][1]}) rotate(${(headings[0] * 180) / Math.PI})`}
        >
          <g transform={`translate(${carCenterOffset} 0)`}>
            <path d={carSprite.body} fill="var(--color-text-accent)" />
            <path d={carSprite.details} fill="var(--color-background-surface)" />
          </g>
        </g>
      ))}
    </g>
  );
}

export default function RolloutDictionary() {
  const [speed, setSpeed] = useState(12);
  const [lane, setLane] = useState(1);
  const grid = useId();
  const paths = useMemo(
    () =>
      learnedTrajectories(speed, [lane * laneWidth]).map(({ points, rollout, terminal, skew }) => ({
        points: points.map(([x, y]) => [x, -y]),
        headings: rollout.headings.map((heading) => -heading),
        terminal,
        skew,
      })),
    [speed, lane],
  );
  const distance = Math.max(20, ...paths.map(({ terminal }) => terminal.distance));
  const width = Math.ceil((distance + 6) / 10) * 10;
  const height = Math.max(16, width / 3);
  const y = -height / 2 - (lane * laneWidth) / 2;
  const timings = ['Later', 'Even', 'Earlier'];

  return (
    <section className="primitive-panel" aria-label="Skewed quintic trajectories">
      <section className="candidate-speed">
        <section className="playback-slider">
          <Slider
            label="Initial speed"
            min={2}
            max={20}
            step={2}
            marks={Array.from({ length: 10 }, (_, index) => ({ value: index * 2 + 2 }))}
            value={speed}
            onChange={setSpeed}
            valueDisplay="none"
            formatValue={(v) => v + ' m/s'}
          />
        </section>
        <output className="playback-time candidate-speed-value">{speed} m/s</output>
      </section>
      <section className="candidate-count">
        <section className="playback-slider">
          <Slider
            label="Lateral displacement"
            min={-1}
            max={1}
            step={1}
            marks={[-1, 0, 1].map((value) => ({ value }))}
            value={lane}
            onChange={setLane}
            valueDisplay="none"
            formatValue={(v) => (v === 0 ? 'Straight' : v > 0 ? 'Left' : 'Right')}
          />
        </section>
        <output className="playback-time candidate-speed-value">
          {lane === 0 ? 'Straight' : lane > 0 ? 'Left' : 'Right'}
        </output>
      </section>
      <figure className="bank-plot">
        <svg
          role="img"
          aria-label="Five-second candidate paths viewed from above"
          viewBox={[-5, y, width, height].join(' ')}
        >
          <defs>
            <pattern id={grid} width="10" height={laneWidth} patternUnits="userSpaceOnUse">
              <path
                d={`M 0 ${laneWidth / 2} H 10 M 0 0 V ${laneWidth}`}
                fill="none"
                stroke="var(--color-border)"
                vectorEffect="non-scaling-stroke"
              />
            </pattern>
          </defs>
          <rect x="-5" y={y} width={width} height={height} fill={`url(#${grid})`} />
          {paths.map(({ points, terminal, skew }, i) => (
            <polyline
              key={i}
              points={points.map((point) => point.join(',')).join(' ')}
              stroke="var(--color-text-secondary)"
              opacity={0.55}
              fill="none"
              vectorEffect="non-scaling-stroke"
            >
              <title>
                {terminal.distance.toFixed(1)} m at {terminal.speed.toFixed(1)} m/s, skew {skew}
              </title>
            </polyline>
          ))}
          <circle cx="0" cy="0" r=".45" fill="currentColor" />
          <g className="bank-motion">
            <MovingCandidates paths={paths} duration={duration} />
          </g>
        </svg>
        <figcaption>
          {paths.length} feasible paths over {duration} seconds. Grid spacing {laneWidth} m across
          lanes and 10 m along the road. <a href="#dictionary/coverage">See coverage</a>
        </figcaption>
      </figure>
      {lane !== 0 && (
        <section className="timing-plot" aria-label="Lane change timings">
          {terminalStates.skew.map((skew, i) => {
            const path = paths.find((candidate) => candidate.skew === skew);
            if (!path) return null;
            return (
              <figure key={skew}>
                <figcaption>
                  {timings[i]} ({skew})
                </figcaption>
                <svg
                  role="img"
                  aria-label={timings[i] + ' lane change over five seconds'}
                  viewBox="0 0 50 20"
                  preserveAspectRatio="none"
                >
                  <path
                    d="M 0 1 H 50 M 0 19 H 50 M 25 1 V 19"
                    stroke="var(--color-border)"
                    fill="none"
                    vectorEffect="non-scaling-stroke"
                  />
                  <polyline
                    points={path.points
                      .map(([, lateral], t) => `${t},${19 + (18 * lateral) / (lane * laneWidth)}`)
                      .join(' ')}
                    fill="none"
                    stroke="var(--color-text-accent)"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              </figure>
            );
          })}
        </section>
      )}
    </section>
  );
}
