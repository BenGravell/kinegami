import { useLayoutEffect, useRef } from 'react';
import continuousUrl from '../../data/models/continuous-speed-bank.json?url';
import { continuousSpeedCoefficients } from './continuousSpeed.js';
import { rolloutCoefficients } from './rollout.js';
import coverIndices from './cover-action-indices.json';
import { concaveHull } from './concaveHull.js';

const width = 960;
const height = 840;
const origin = [90, 420];
const speed = 12;
const scale = 10;
const transitionDuration = 6000;
const streamCount = 9;
const trailCount = 7;
// Reversed CMasher guppy (Ellert van der Velden, BSD-3-Clause), sampled from
// https://cmap-docs.readthedocs.io/en/stable/catalog/diverging/cmasher:guppy/
const guppy =
  '1ECCBF 27C0C2 2AB4C5 28A9C8 259ECC 2293D1 2387D8 2C79E1 3A69EA 4A56F1 5941EF 622EE0 6422C9 631AAF 5F1396 5A0C7E 5E0F70 6B176D 791C6A 871F67 972062 A71E5C B81B55 C9154B D90A40 EA0131 F7131F FD3613 FE521B FE692B FC7E3D FA914F'
    .split(' ')
    .map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)));
// The selected cover trajectories' 10th–90th percentile terminal changes are
// approximately -2.3 to +4.4 m/s. Keep a symmetric, fixed scale across frames.
const speedDeltaRange = 4.5;

function speedColor(value) {
  const position =
    Math.max(0, Math.min(1, 0.5 + (value - speed) / (2 * speedDeltaRange))) * (guppy.length - 1);
  const index = Math.floor(position);
  const fraction = position - index;
  const next = guppy[Math.min(index + 1, guppy.length - 1)];
  return `rgb(${guppy[index].map((channel, i) => Math.round(channel + (next[i] - channel) * fraction)).join(', ')})`;
}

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
  const { points, speeds } = rolloutCoefficients(bank, coefficients, speed);
  for (const [x, y] of points.slice(1)) {
    path.lineTo(origin[0] + x * scale, origin[1] - y * scale);
  }
  const [x, y] = points.at(-1);
  return { path, points, speeds, end: [origin[0] + x * scale, origin[1] - y * scale] };
}

function drawBackdrop(context, colors, hull = []) {
  context.fillStyle = colors.panel;
  context.fillRect(0, 0, width, height);
  if (hull.length >= 3) {
    context.fillStyle = '#e3e3e3';
    // Include each side's reachable area on both sides of the centerline.
    for (const direction of [1, -1]) {
      context.beginPath();
      hull.forEach(([x, y], i) => {
        const point = [origin[0] + x * scale, origin[1] - direction * y * scale];
        if (i === 0) context.moveTo(...point);
        else context.lineTo(...point);
      });
      context.closePath();
      context.fill();
    }
  }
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
  const coefficientTable = useRef(null);

  useLayoutEffect(() => {
    const surface = canvas.current;
    const context = surface.getContext('2d');
    if (!context) return;
    const style = getComputedStyle(surface);
    const colors = {
      panel: style.getPropertyValue('--color-background-surface'),
      grid: style.getPropertyValue('--color-text-secondary'),
      trace: '#666666',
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
          const { path, points, speeds, end } = rollout(bank, coefficients);
          const terminalColor = speedColor(speeds.at(-1));
          if (featured && trail === 0) {
            coefficientTable.current.style.color = terminalColor;
            context.shadowBlur = 0;
            for (let i = 1; i < points.length; i++) {
              const [x0, y0] = points[i - 1];
              const [x1, y1] = points[i];
              const gradient = context.createLinearGradient(
                origin[0] + x0 * scale,
                origin[1] - y0 * scale,
                origin[0] + x1 * scale,
                origin[1] - y1 * scale,
              );
              gradient.addColorStop(0, speedColor(speeds[i - 1]));
              gradient.addColorStop(1, speedColor(speeds[i]));
              context.strokeStyle = gradient;
              // A constant phase follows rollout time, so the pulse advances
              // with the simulated flow even as the vehicle changes speed.
              const sampleTime = (i - 0.5) / bank.sample_rate_hz;
              const phase = (2 * Math.PI * (time / 1000 - sampleTime)) / 1.5;
              context.lineWidth = 12 + 4 * Math.sin(phase);
              context.beginPath();
              context.moveTo(origin[0] + x0 * scale, origin[1] - y0 * scale);
              context.lineTo(origin[0] + x1 * scale, origin[1] - y1 * scale);
              context.stroke();
            }
          } else {
            context.stroke(path);
          }
          context.shadowBlur = 0;
          if (trail === 0) {
            context.fillStyle = featured ? terminalColor : colors.trace;
            context.beginPath();
            context.arc(...end, featured ? context.lineWidth / 2 : 2.5, 0, 2 * Math.PI);
            context.fill();
          }
        }
      }
      context.globalAlpha = 1;
      context.fillStyle = colors.panel;
      context.strokeStyle = speedColor(speed);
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
        const points = new Map();
        for (const coefficients of dictionary) {
          for (const point of rolloutCoefficients(bank, coefficients, speed).points) {
            points.set(`${point[0]},${point[1]}`, point);
          }
        }
        drawBackdrop(backdrop.getContext('2d'), colors, concaveHull([...points.values()], 20));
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
        aria-label="A fan of generated vehicle trajectories continuously changes shape over a grey hull of the action dictionary's reachable positions. The highlighted trajectory changes color with speed relative to its starting speed, from blue for slower to orange for faster."
      />
      <figcaption className="story-cover-coefficients" ref={coefficientTable}>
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
