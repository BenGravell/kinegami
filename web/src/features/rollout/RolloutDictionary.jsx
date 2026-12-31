import { useId, useLayoutEffect, useRef } from 'react';
import { trajectoryPose } from '../../visualization/trajectoryPose.js';
import { learnedTrajectories } from '../planner/quinticPlanner.js';
import { duration } from '../planner/quinticAxis.js';
import { laneWidth } from '../planner/roadGeometry.js';
import DictionaryCoverage from './DictionaryCoverage.jsx';

const initialSpeed = 10;
const travelMs = duration * 1000;
const terminalHoldMs = 1000;
const spacing = Math.round(laneWidth / 2);
const offsets = [0, 1, -1, 2, -2].map((step) => step * spacing);
const paths = learnedTrajectories(initialSpeed, offsets, { checkFeasibility: false }).map(
  ({ points, rollout, terminal }) => ({
    points: points.map(([x, y]) => [x, -y]),
    headings: rollout.headings.map((heading) => -heading),
    terminal,
  }),
);

function MovingCandidates() {
  const motionRef = useRef(null);
  useLayoutEffect(() => {
    const element = motionRef.current;
    const motion = window.matchMedia('(prefers-reduced-motion: no-preference)');
    let frame;
    let start;
    let visible = false;
    function tick(now) {
      start ??= now;
      const elapsed = (now - start) % (travelMs + terminalHoldMs);
      const progress = Math.min(elapsed / travelMs, 1);
      paths.forEach(({ points, headings }, index) => {
        const [x, y, angle] = trajectoryPose(points, headings, progress * (points.length - 1));
        element.children[index].setAttribute(
          'transform',
          `translate(${x} ${y}) rotate(${(angle * 180) / Math.PI})`,
        );
      });
      frame = requestAnimationFrame(tick);
    }
    function update() {
      cancelAnimationFrame(frame);
      if (visible && motion.matches) frame = requestAnimationFrame(tick);
    }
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
  }, []);
  return (
    <g ref={motionRef} className="bank-motion">
      {paths.map(({ points, headings }, index) => (
        <path
          key={index}
          transform={`translate(${points[0][0]} ${points[0][1]}) rotate(${(headings[0] * 180) / Math.PI})`}
          d="M -0.6 -0.7 H 0 L 0.65 0 L 0 0.7 H -0.6 L 0.05 0 Z"
          fill="var(--color-text-accent)"
          stroke="black"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );
}

export default function RolloutDictionary() {
  const grid = useId();
  const distance = Math.max(...paths.map(({ terminal }) => terminal.distance));
  const width = Math.ceil(distance / spacing) * spacing + 2 * spacing;
  const height = 2 * (Math.max(...offsets) + spacing);

  return (
    <section className="primitive-panel" aria-label="Motion dictionary">
      <figure className="bank-plot">
        <svg
          role="img"
          aria-label={`All ${paths.length} paths over ${duration} seconds from ${initialSpeed} m/s, on a ${spacing} m grid`}
          viewBox={[-spacing, -height / 2, width, height].join(' ')}
        >
          <defs>
            <pattern id={grid} width={spacing} height={spacing} patternUnits="userSpaceOnUse">
              <path
                d={`M 0 ${spacing} V 0 H ${spacing}`}
                fill="none"
                stroke="var(--color-border)"
                vectorEffect="non-scaling-stroke"
              />
            </pattern>
          </defs>
          <rect x={-spacing} y={-height / 2} width={width} height={height} fill={`url(#${grid})`} />
          {paths.map(({ points, terminal }, i) => (
            <polyline
              key={i}
              points={points.map((point) => point.join(',')).join(' ')}
              stroke={
                terminal.lateral === 0 ? 'var(--color-text-primary)' : 'var(--color-text-accent)'
              }
              opacity={0.6}
              fill="none"
              vectorEffect="non-scaling-stroke"
            >
              <title>
                {terminal.lateral === 0 ? 'Straight' : terminal.lateral > 0 ? 'Left' : 'Right'},{' '}
                {Math.abs(terminal.lateral)} m lateral, {terminal.distance.toFixed(1)} m at{' '}
                {terminal.speed.toFixed(1)} m/s
              </title>
            </polyline>
          ))}
          <circle cx="0" cy="0" r=".45" fill="currentColor" />
          <MovingCandidates />
        </svg>
      </figure>
      <DictionaryCoverage />
    </section>
  );
}
