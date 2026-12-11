import { Button } from '@astryxdesign/core/Button';
import { useLayoutEffect, useRef, useState } from 'react';
import { cartesianViewport, plotPoint } from './cartesianPlot.js';
import { rollout } from './rollout.js';

const duration = 6;
const rate = 120;
const intervals = [2, 1, 0.5];
const width = 280;
const height = 216;
const { points: path } = rollout(
  duration * rate + 1,
  (step) => {
    const time = (step + 0.5) / rate;
    const u = time / duration;
    return [-1.6 + 0.5 * time, 0.32 * u * (1 - u)];
  },
  7,
  rate,
);
const viewport = cartesianViewport({ min: path[0], max: path.at(-1) }, width, height, {
  heightFraction: 0.78,
});

function largestHeadingJump(samples) {
  let index = 1;
  let angle = 0;
  for (let i = 1; i < samples.length - 1; i++) {
    const [[ax, ay], [bx, by], [cx, cy]] = samples.slice(i - 1, i + 2);
    const dx = bx - ax;
    const dy = by - ay;
    const ex = cx - bx;
    const ey = cy - by;
    const turn = Math.abs(Math.atan2(dx * ey - dy * ex, dx * ex + dy * ey));
    if (turn > angle) {
      angle = turn;
      index = i;
    }
  }
  return { index, degrees: Math.round((angle * 180) / Math.PI) };
}

function TurnPlot({ samples, corner }) {
  const canvas = useRef(null);
  useLayoutEffect(() => {
    const element = canvas.current;
    const context = element.getContext('2d');
    if (!context) return;
    const style = getComputedStyle(element);
    const ink = style.getPropertyValue('--color-text-primary').trim();
    const accent = style.getPropertyValue('--color-story-action').trim();
    const paper = style.getPropertyValue('--color-background-surface').trim();
    const guide = style.getPropertyValue('--color-text-secondary').trim();
    const sampled = corner != null;

    function stroke(points, color, lineWidth, dash = []) {
      context.beginPath();
      for (const [x, y] of points) context.lineTo(...plotPoint(x, y, viewport));
      context.strokeStyle = color;
      context.lineWidth = lineWidth;
      context.setLineDash(dash);
      context.stroke();
    }

    context.setTransform(2, 0, 0, 2, 0, 0);
    context.clearRect(0, 0, width, height);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    if (sampled) stroke(path, guide, 1.25, [4, 5]);
    stroke(sampled ? samples : path, sampled ? ink : accent, 3);

    samples.forEach(([x, y], index) => {
      const [px, py] = plotPoint(x, y, viewport);
      context.beginPath();
      context.arc(px, py, 3.5, 0, 2 * Math.PI);
      context.fillStyle = paper;
      context.fill();
      context.strokeStyle = sampled ? ink : accent;
      context.lineWidth = 1.5;
      context.stroke();
      if (index === corner) {
        context.beginPath();
        context.arc(px, py, 10, 0, 2 * Math.PI);
        context.strokeStyle = accent;
        context.stroke();
      }
    });
  }, [samples, corner]);

  return <canvas ref={canvas} width={2 * width} height={2 * height} aria-hidden="true" />;
}

export default function ActionRepresentationFigure() {
  const [interval, setInterval] = useState(intervals[0]);
  const samples = path.filter((_, index) => index % (interval * rate) === 0);
  const { index, degrees } = largestHeadingJump(samples);

  return (
    <figure className="action-turn" aria-labelledby="action-turn-title">
      <header>
        <h2 id="action-turn-title">One turn, two representations</h2>
        <p>Each dot marks the same place and time in both views.</p>
      </header>
      <section className="action-turn-controls" role="group" aria-label="Sample interval">
        <p>Sample every</p>
        {intervals.map((seconds) => (
          <Button
            key={seconds}
            label={`${seconds} s`}
            size="sm"
            variant={seconds === interval ? 'primary' : 'secondary'}
            aria-pressed={seconds === interval}
            onClick={() => setInterval(seconds)}
          />
        ))}
      </section>
      <section className="action-turn-plots" aria-label="Comparison">
        <section>
          <h3>Sampled positions</h3>
          <TurnPlot samples={samples} corner={index} />
          <p aria-live="polite">
            <strong>{degrees}° heading jump</strong> at the circled join
          </p>
        </section>
        <section>
          <h3>Polynomial actions</h3>
          <TurnPlot samples={samples} />
          <p>
            <strong>Continuous heading</strong> through the turn
          </p>
        </section>
      </section>
      <figcaption>
        The straight-line path changes with the sample interval. The dashed reference shows the same
        polynomial rollout at every setting.
      </figcaption>
    </figure>
  );
}
