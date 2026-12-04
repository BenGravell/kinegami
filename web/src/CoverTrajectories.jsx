import { useLayoutEffect, useRef } from 'react';
import continuousUrl from '../../data/models/continuous-speed-bank.json?url';
import { continuousSpeedCoefficients } from './continuousSpeed.js';
import { rolloutCoefficients } from './rollout.js';
import coverIndices from './cover-action-indices.json';

const width = 960;
const height = 840;
const origin = [90, 420];
const speed = 12;
const scale = 10;
const transitionDuration = 6000;
const streamCount = 9;
const trailCount = 7;

// A stable random selection for each stream and transition keeps the animation
// continuous when paused, resumed, or sampled at an earlier trail position.
function selection(stream, transition, count) {
  const value = Math.sin((stream + 1) * 127.1 + transition * 311.7) * 43758.5453;
  return Math.floor((value - Math.floor(value)) * count);
}

function coefficientsAt(rows, featuredRows, stream, time) {
  const position = time / transitionDuration + stream * 0.37;
  const step = Math.floor(position);
  const fraction = position - step;
  const blend = fraction * fraction * (3 - 2 * fraction);
  const candidates = stream === 0 ? featuredRows : rows;
  const index = (transition) => selection(stream, transition, candidates.length);
  const from = candidates[index(step)];
  const to = candidates[index(step + 1)];
  return from.map((value, i) => value + (to[i] - value) * blend);
}

function rollout(bank, coefficients) {
  const path = new Path2D();
  path.moveTo(...origin);
  const { points } = rolloutCoefficients(bank, coefficients, speed);
  for (const [x, y] of points.slice(1)) {
    path.lineTo(origin[0] + x * scale, origin[1] - y * scale);
  }
  const [x, y] = points.at(-1);
  return { path, end: [origin[0] + x * scale, origin[1] - y * scale] };
}

function drawBackdrop(context, colors) {
  context.fillStyle = colors.panel;
  context.fillRect(0, 0, width, height);
  context.strokeStyle = colors.grid;
  context.lineWidth = 1;
  context.globalAlpha = 0.2;
  context.beginPath();
  for (let x = 0; x < width; x += 40) {
    context.moveTo(x + 0.5, 0);
    context.lineTo(x + 0.5, height);
  }
  for (let y = 0; y < height; y += 40) {
    context.moveTo(0, y + 0.5);
    context.lineTo(width, y + 0.5);
  }
  context.stroke();
  context.globalAlpha = 0.5;
  context.beginPath();
  context.moveTo(40, origin[1] + 0.5);
  context.lineTo(920, origin[1] + 0.5);
  context.moveTo(origin[0] + 0.5, 40);
  context.lineTo(origin[0] + 0.5, 800);
  context.stroke();
  context.globalAlpha = 1;
}

export default function CoverTrajectories() {
  const canvas = useRef(null);
  const elapsed = useRef(0);
  const coefficientCells = useRef([]);

  useLayoutEffect(() => {
    const surface = canvas.current;
    const context = surface.getContext('2d');
    if (!context) return;
    const style = getComputedStyle(surface);
    const colors = {
      panel: style.getPropertyValue('--color-background-surface'),
      grid: style.getPropertyValue('--color-text-secondary'),
      trace: style.getPropertyValue('--color-border'),
      orange: style.getPropertyValue('--color-text-accent'),
      core: style.getPropertyValue('--color-background-surface'),
    };
    const backdrop = document.createElement('canvas');
    backdrop.width = width;
    backdrop.height = height;
    drawBackdrop(backdrop.getContext('2d'), colors);
    context.drawImage(backdrop, 0, 0);

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const controller = new AbortController();
    let request;
    let started;
    let bank;
    let rows;
    let featuredRows;
    function draw(time) {
      context.drawImage(backdrop, 0, 0);
      if (!bank) return;
      const featuredCoefficients = coefficientsAt(rows, featuredRows, 0, time);
      featuredCoefficients.forEach((value, i) => {
        if (coefficientCells.current[i]) {
          const rounded = Math.abs(value).toFixed(2);
          coefficientCells.current[i].textContent =
            `${value < 0 && rounded !== '0.00' ? '−' : '+'}${rounded}`;
        }
      });
      context.lineCap = 'round';
      context.lineJoin = 'round';
      // Each ghost is a previous coefficient blend, not a shortened path.
      for (let trail = trailCount; trail >= 0; trail--) {
        for (let order = 0; order < streamCount; order++) {
          const stream = (order + 1) % streamCount;
          const coefficients = coefficientsAt(rows, featuredRows, stream, time - trail * 260);
          const featured = stream === 0;
          context.strokeStyle = featured && trail === 0 ? colors.orange : colors.trace;
          context.globalAlpha =
            trail === 0
              ? featured
                ? 0.95
                : 0.6
              : (1 - trail / (trailCount + 1)) * (featured ? 0.19 : 0.1);
          context.lineWidth = trail === 0 ? (featured ? 5 : 1.8) : 1.5;
          if (trail === 0 && featured) {
            context.shadowColor = colors.orange;
            context.shadowBlur = 14;
          }
          const { path, end } = rollout(bank, coefficients);
          context.stroke(path);
          context.shadowBlur = 0;
          if (trail === 0) {
            context.fillStyle = featured ? colors.orange : colors.trace;
            context.beginPath();
            context.arc(...end, featured ? 4 : 2.5, 0, 2 * Math.PI);
            context.fill();
          }
        }
      }
      context.globalAlpha = 1;
      context.fillStyle = colors.panel;
      context.strokeStyle = colors.orange;
      context.lineWidth = 2;
      context.beginPath();
      context.arc(...origin, 6, 0, 2 * Math.PI);
      context.fill();
      context.stroke();
    }
    function tick(now) {
      started ??= now - elapsed.current;
      elapsed.current = now - started;
      draw(elapsed.current);
      request = requestAnimationFrame(tick);
    }
    function syncMotion() {
      cancelAnimationFrame(request);
      started = undefined;
      draw(elapsed.current);
      if (bank && !motion.matches) request = requestAnimationFrame(tick);
    }
    motion.addEventListener('change', syncMotion);
    fetch(continuousUrl, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Could not load trajectory dictionary');
        return response.json();
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        bank = data;
        const dictionary = continuousSpeedCoefficients(bank, speed, 1024);
        const selectedRows = coverIndices.map((index) => dictionary[index]);
        // The last four coefficients control curvature in this cover dictionary.
        rows = [
          ...selectedRows,
          ...selectedRows.map((row) => [...row.slice(0, 4), ...row.slice(4).map((v) => -v)]),
        ];
        featuredRows = [...rows].sort(
          (a, b) => Math.hypot(...b.slice(4)) - Math.hypot(...a.slice(4)),
        );
        syncMotion();
      })
      .catch((error) => {
        if (!controller.signal.aborted) console.error(error);
      });
    return () => {
      controller.abort();
      cancelAnimationFrame(request);
      motion.removeEventListener('change', syncMotion);
    };
  }, []);

  return (
    <figure className="story-cover-art">
      <canvas
        ref={canvas}
        width={width}
        height={height}
        role="img"
        aria-label="A fan of generated vehicle trajectories continuously changes shape, with one orange highlighted trajectory and grey traces."
      />
      <figcaption className="story-cover-coefficients">
        <table aria-label="Highlighted trajectory polynomial coefficients">
          <thead>
            <tr>
              <td />
              {[0, 1, 2, 3].map((column) => (
                <th scope="col" key={column}>
                  c<sub>{column}</sub>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[0, 1].map((row) => (
              <tr key={row}>
                <th scope="row">{row === 0 ? 'Acceleration' : 'Curvature'}</th>
                {[0, 1, 2, 3].map((column) => {
                  const index = row * 4 + column;
                  return (
                    <td
                      key={index}
                      ref={(cell) => {
                        coefficientCells.current[index] = cell;
                      }}
                    >
                      {'+0.00'}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </figcaption>
    </figure>
  );
}
