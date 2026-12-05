import { useLayoutEffect, useRef } from 'react';
import continuousUrl from '../../data/models/continuous-speed-bank.json?url';
import { continuousSpeedCoefficients } from './continuousSpeed.js';
import { rolloutCoefficients } from './rollout.js';
import { concaveHull } from './concaveHull.js';

const width = 960;
const height = 1040;
const origin = [90, 420];
const speed = 12;
const scale = 10;
const simulationStep = 40;
const streamCount = 16;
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

// Each coordinate is a phase on a circle. Shortest wrapped differences keep
// flock interactions continuous across the seam; cosine maps phases to ranges.
const tau = 2 * Math.PI;
const wrap = (value) => ((value % tau) + tau) % tau;
const difference = (a, b) => ((a - b + 3 * Math.PI) % tau) - Math.PI;

function makeFlock(seed) {
  return Array.from({ length: streamCount }, (_, i) => ({
    phase: Array.from({ length: 4 }, (_, d) => wrap((i + 1) * (d + 2) * 2.399 + seed)),
    velocity: Array.from({ length: 4 }, (_, d) => 0.12 * Math.sin(i * 3.1 + d * 1.7 + seed)),
  }));
}

function advanceFlock(flock, dt, pace) {
  const next = flock.map((boid, i) => {
    const force = [0, 0, 0, 0];
    for (let j = 0; j < flock.length; j++) {
      if (i === j) continue;
      const other = flock[j];
      const delta = boid.phase.map((value, d) => difference(other.phase[d], value));
      const distance = Math.hypot(...delta);
      for (let d = 0; d < 4; d++) {
        // Cohesion and alignment are local; separation prevents overlapping streams.
        if (distance < 3.5) {
          force[d] += 0.07 * delta[d] + 0.12 * (other.velocity[d] - boid.velocity[d]);
        }
        if (distance < 1.8 && distance > 0.001) {
          force[d] -= (0.32 * delta[d]) / (distance * distance);
        }
      }
    }
    const velocity = boid.velocity.map((value, d) => value + force[d] * dt);
    const magnitude = Math.hypot(...velocity);
    const target = Math.max(0.1 * pace, Math.min(0.34 * pace, magnitude));
    return {
      velocity: velocity.map((value) => (magnitude ? (value * target) / magnitude : 0)),
      phase: boid.phase,
    };
  });
  next.forEach((boid, i) => {
    flock[i] = {
      ...boid,
      phase: boid.phase.map((value, d) => wrap(value + boid.velocity[d] * dt)),
    };
  });
}

// Map each flock's phase to a smooth, distance-weighted blend of actual
// four-coefficient dictionary vectors. This preserves within-group correlations.
function dictionaryGroups(dictionary) {
  const mirrored = dictionary.map((row) => [...row.slice(0, 4), ...row.slice(4).map((v) => -v)]);
  return [0, 1].map((group) => {
    const rows = [...dictionary, ...mirrored].map((row) => row.slice(group * 4, group * 4 + 4));
    const bounds = Array.from({ length: 4 }, (_, d) => {
      const sorted = rows.map((row) => row[d]).sort((a, b) => a - b);
      return [
        sorted[Math.floor((sorted.length - 1) * 0.02)],
        sorted[Math.floor((sorted.length - 1) * 0.98)],
      ];
    });
    const normalized = rows.map((row) =>
      row.map((value, d) => {
        const [min, max] = bounds[d];
        return (value - min) / (max - min || 1);
      }),
    );
    return { rows, normalized };
  });
}

function blendGroup(phases, group) {
  const target = phases.map((phase) => (1 + Math.cos(phase)) / 2);
  const result = [0, 0, 0, 0];
  const distances = group.normalized.map((row) =>
    row.reduce((sum, value, d) => sum + (value - target[d]) ** 2, 0),
  );
  const nearest = Math.min(...distances);
  let total = 0;
  for (let i = 0; i < group.rows.length; i++) {
    // Subtracting the nearest distance keeps the weights stable even when the
    // phase target lies well outside the populated part of coefficient space.
    const weight = Math.exp(-(distances[i] - nearest) / 0.025);
    total += weight;
    for (let d = 0; d < 4; d++) result[d] += weight * group.rows[i][d];
  }
  return result.map((value) => value / total);
}

function flockCoefficients(flocks, groups) {
  return Array.from({ length: streamCount }, (_, i) =>
    flocks.flatMap((flock, group) => blendGroup(flock[i].phase, groups[group])),
  );
}

// Sample the same phase-to-dictionary mapping used by the flocks. This is a
// sampled envelope, not an exact boundary of every possible rollout.
function rangeHull(bank, groups) {
  const primes = [2, 3, 5, 7, 11, 13, 17, 19];
  function radicalInverse(index, base) {
    let value = 0;
    for (let factor = 1 / base; index; factor /= base) {
      value += (index % base) * factor;
      index = Math.floor(index / base);
    }
    return value;
  }
  const points = [];
  for (let sample = 1; sample <= 1024; sample++) {
    const phases = primes.map((base) => tau * radicalInverse(sample, base));
    const coefficients = groups.flatMap((group, i) =>
      blendGroup(phases.slice(i * 4, i * 4 + 4), group),
    );
    points.push(...rolloutCoefficients(bank, coefficients, speed).points);
  }
  return concaveHull(points, 20);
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
    {
      context.beginPath();
      hull.forEach(([x, y], i) => {
        const point = [origin[0] + x * scale, origin[1] - y * scale];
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
  context.lineTo(origin[0] + 0.5, height - 40);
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
    let lastFrame;
    let bank;
    let groups;
    let flocks;
    let history = [];
    let simulatedTime = 0;
    function draw(time) {
      context.drawImage(backdrop, 0, 0);
      if (!bank) return;
      while (simulatedTime + simulationStep <= time) {
        advanceFlock(flocks[0], simulationStep / 1000, 0.7);
        advanceFlock(flocks[1], simulationStep / 1000, 1);
        simulatedTime += simulationStep;
        history.push(flockCoefficients(flocks, groups));
        if (history.length > 50) history.shift();
      }
      const featuredCoefficients = history.at(-1)[0];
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
          const coefficients =
            history[Math.max(0, history.length - 1 - Math.round((trail * 260) / simulationStep))][
              stream
            ];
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
            context.lineWidth = 12;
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
      if (lastFrame !== undefined) elapsed.current += Math.min(now - lastFrame, 100);
      lastFrame = now;
      draw(elapsed.current);
      request = requestAnimationFrame(tick);
    }
    function syncMotion() {
      cancelAnimationFrame(request);
      lastFrame = undefined;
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
        groups = dictionaryGroups(dictionary);
        drawBackdrop(backdrop.getContext('2d'), colors, rangeHull(bank, groups));
        flocks = [makeFlock(0.8), makeFlock(3.2)];
        history = [flockCoefficients(flocks, groups)];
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
        aria-label="A fan of vehicle trajectories changes shape as two flocks steer acceleration and curvature coefficients. A grey sampled envelope shows positions generated from blends of dictionary coefficients. The highlighted trajectory changes color with speed relative to its starting speed, from blue for slower to orange for faster."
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
