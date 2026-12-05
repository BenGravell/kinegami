import { loadStoryJson } from './preloadStory.js';
import { useLayoutEffect, useRef } from 'react';
import continuousUrl from '../../data/models/continuous-speed-bank.json?url';
import { continuousSpeedCoefficients } from './continuousSpeed.js';
import { rolloutCoefficients } from './rollout.js';
import { concaveHull } from './concaveHull.js';

const width = 960;
const height = 1040;
const origin = [90, 420];
const speed = 12;
const scale = 7.5;
const transitionDuration = 4500;
const tourSize = 32;
const streamCount = 32;
// Reversed CMasher guppy (Ellert van der Velden, BSD-3-Clause), sampled from
// https://cmap-docs.readthedocs.io/en/stable/catalog/diverging/cmasher:guppy/
const guppy =
  '1ECCBF 27C0C2 2AB4C5 28A9C8 259ECC 2293D1 2387D8 2C79E1 3A69EA 4A56F1 5941EF 622EE0 6422C9 631AAF 5F1396 5A0C7E 5E0F70 6B176D 791C6A 871F67 972062 A71E5C B81B55 C9154B D90A40 EA0131 F7131F FD3613 FE521B FE692B FC7E3D FA914F'
    .split(' ')
    .map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)));
// The selected cover trajectories' 10th–90th percentile terminal changes are
// approximately -2.3 to +4.4 m/s. Keep a symmetric, fixed scale across frames.
const speedDeltaRange = 4.5;

function speedColor(value, initialSpeed) {
  const position =
    Math.max(0, Math.min(1, 0.5 + (value - initialSpeed) / (2 * speedDeltaRange))) *
    (guppy.length - 1);
  const index = Math.floor(position);
  const fraction = position - index;
  const next = guppy[Math.min(index + 1, guppy.length - 1)];
  return `rgb(${guppy[index].map((channel, i) => Math.round(channel + (next[i] - channel) * fraction)).join(', ')})`;
}

// Use the decoded action, not coefficient magnitude: the decoder has an offset.
function actionMagnitude(bank, coefficients) {
  const { offset, modes } = bank.decoder;
  let sum = 0;
  for (let t = 0; t < bank.frames; t++) {
    let [acceleration, curvature] = offset[t];
    for (let i = 0; i < coefficients.length; i++) {
      acceleration += coefficients[i] * modes[i][2 * t];
      curvature += coefficients[i] * modes[i][2 * t + 1];
    }
    sum += (acceleration / 2) ** 2 + (curvature / 0.03) ** 2;
  }
  return sum;
}

// Farthest-first selection maximizes the distance from the closest already
// selected member. Sample positions and speed throughout each rollout, and
// normalize each feature so the metric represents the full motion.
function makeTour(bank, dictionary) {
  const features = dictionary.map((row) => {
    const { points, speeds } = rolloutCoefficients(bank, row, speed);
    const samples = [0.25, 0.5, 0.75, 1].flatMap((fraction) => {
      const index = Math.round((points.length - 1) * fraction);
      return [...points[index], speeds[index]];
    });
    const [x, y] = points.at(-1);
    const [previousX, previousY] = points.at(-2);
    const heading = Math.atan2(y - previousY, x - previousX);
    return [...samples, Math.cos(heading), Math.sin(heading)];
  });
  const scales = features[0].map((_, d) => {
    const values = features.map((row) => row[d]);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return (
      Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length) || 1
    );
  });
  function distanceBetween(a, b) {
    let distance = 0;
    for (let d = 0; d < scales.length; d++) {
      const weight = d >= 9 ? 2 : 1;
      distance += weight * ((features[a][d] - features[b][d]) / scales[d]) ** 2;
    }
    return distance;
  }
  const magnitudes = dictionary.map((row) => actionMagnitude(bank, row));
  let next = magnitudes.indexOf(Math.min(...magnitudes));
  const nearest = new Float64Array(dictionary.length).fill(Infinity);
  const chosen = new Uint8Array(dictionary.length);
  const tour = [];
  while (tour.length < Math.min(tourSize, dictionary.length)) {
    chosen[next] = 1;
    tour.push(next);
    let greatest = -1;
    let candidate = -1;
    for (let i = 0; i < dictionary.length; i++) {
      if (chosen[i]) continue;
      nearest[i] = Math.min(nearest[i], distanceBetween(i, next));
      if (nearest[i] > greatest) {
        greatest = nearest[i];
        candidate = i;
      }
    }
    next = candidate;
  }
  // Order by endpoint angle, then step almost halfway around the ring on
  // each transition. The odd stride visits every representative exactly once.
  const poses = tour.map((index) => {
    const { points } = rolloutCoefficients(bank, dictionary[index], speed);
    const [x, y] = points.at(-1);
    return { index, x, y };
  });
  const centerX = poses.reduce((sum, pose) => sum + pose.x, 0) / poses.length;
  const centerY = poses.reduce((sum, pose) => sum + pose.y, 0) / poses.length;
  poses.sort(
    (a, b) => Math.atan2(a.y - centerY, a.x - centerX) - Math.atan2(b.y - centerY, b.x - centerX),
  );
  const start = poses.findIndex((pose) => pose.index === tour[0]);
  // Find a large coprime stride, including for dictionaries smaller than 32.
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  let stride = Math.max(1, Math.floor(poses.length / 2));
  while (gcd(stride, poses.length) !== 1) stride--;
  const ordered = Array.from(
    { length: poses.length },
    (_, i) => poses[(start + i * stride) % poses.length],
  );
  const groups = ordered.map(({ index }) => ({ index, row: dictionary[index], associates: [] }));
  for (let i = 0; i < dictionary.length; i++) {
    if (chosen[i]) continue;
    let best = 0;
    let bestDistance = Infinity;
    groups.forEach((group, j) => {
      const distance = distanceBetween(i, group.index);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = j;
      }
    });
    groups[best].associates.push({ row: dictionary[i], distance: bestDistance });
  }
  for (const group of groups) {
    group.associates.sort((a, b) => a.distance - b.distance);
    group.associates = group.associates.map(({ row }) => row);
    // Isolated representatives can have no assigned neighbors. Use the nearest
    // non-selected entry so the grey paths still accompany the highlight.
    if (!group.associates.length) {
      let best = -1;
      let bestDistance = Infinity;
      for (let i = 0; i < dictionary.length; i++) {
        if (chosen[i]) continue;
        const distance = distanceBetween(i, group.index);
        if (distance < bestDistance) {
          best = i;
          bestDistance = distance;
        }
      }
      if (best >= 0) group.associates.push(dictionary[best]);
    }
    group.spread = group.row.map((value, d) => {
      const local = Math.sqrt(
        group.associates.reduce((sum, row) => sum + (row[d] - value) ** 2, 0) /
          group.associates.length,
      );
      return local;
    });
  }
  return groups;
}

// A cyclic Catmull�Rom spline passes through every member with matching
// velocity on either side of each keyframe, including the loop boundary.
function coefficientsAt(tour, stream, time) {
  const position = time / transitionDuration;
  const step = Math.floor(position);
  const t = position - step;
  const member = (offset) => {
    const group = tour[(((step + offset) % tour.length) + tour.length) % tour.length];
    return group.row;
  };
  const [previous, from, to, next] = [-1, 0, 1, 2].map(member);
  const center = from.map((value, i) => {
    const tangentFrom = (to[i] - previous[i]) / 2;
    const tangentTo = (next[i] - value) / 2;
    return (
      (2 * t ** 3 - 3 * t ** 2 + 1) * value +
      (t ** 3 - 2 * t ** 2 + t) * tangentFrom +
      (-2 * t ** 3 + 3 * t ** 2) * to[i] +
      (t ** 3 - t ** 2) * tangentTo
    );
  });
  if (stream === 0) return center;

  // Four rotating coordinate planes create continuous orbits in normalized
  // coefficient space. Each stream has its own phase and radius.
  const fromSpread = tour[step % tour.length].spread;
  const toSpread = tour[(step + 1) % tour.length].spread;
  const blend = t * t * (3 - 2 * t);
  const radius = 0.35 + 0.55 * Math.sqrt((stream - 0.5) / (streamCount - 1));
  const seconds = time / 1000;
  return center.map((value, d) => {
    const pair = Math.floor(d / 2);
    const angle = seconds * (0.18 + pair * 0.037) + stream * 2.399 + pair * 1.71;
    const coordinate = d % 2 ? Math.sin(angle) : Math.cos(angle);
    const spread = fromSpread[d] + (toSpread[d] - fromSpread[d]) * blend;
    return value + (radius * spread * coordinate) / 2;
  });
}

// Include the full dictionary and samples from the interpolated tour.
function rangeHull(bank, dictionary, tour) {
  const points = [];
  for (const initialSpeed of [0, 10, 20]) {
    for (const row of dictionary) {
      points.push(...rolloutCoefficients(bank, row, initialSpeed).points);
    }
    for (let i = 0; i < tour.length; i++) {
      for (const blend of [0.25, 0.5, 0.75]) {
        const row = coefficientsAt(tour, 0, (i + blend) * transitionDuration);
        points.push(...rolloutCoefficients(bank, row, initialSpeed).points);
      }
    }
  }
  return concaveHull(points, 20);
}

function rollout(bank, coefficients, initialSpeed) {
  const path = new Path2D();
  path.moveTo(...origin);
  const { points, speeds } = rolloutCoefficients(bank, coefficients, initialSpeed);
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
    let tour;
    function draw(time) {
      context.drawImage(backdrop, 0, 0);
      if (!bank) return;
      const initialSpeed = 10 + 10 * Math.sin((2 * Math.PI * time) / 60000);
      const coefficients = Array.from({ length: streamCount }, (_, i) =>
        coefficientsAt(tour, i, time),
      );
      const featuredCoefficients = coefficients[0];
      featuredCoefficients.forEach((value, i) => {
        if (coefficientCells.current[i]) {
          const rounded = Math.abs(value).toFixed(2);
          coefficientCells.current[i].textContent =
            `${value < 0 && rounded !== '0.00' ? '−' : '+'}${rounded}`;
        }
      });
      context.lineCap = 'round';
      context.lineJoin = 'round';
      for (let order = 0; order < streamCount; order++) {
        const stream = (order + 1) % streamCount;
        const streamCoefficients = coefficients[stream];
        const featured = stream === 0;
        context.strokeStyle = featured ? colors.orange : colors.trace;
        context.globalAlpha = featured ? 0.95 : 0.6;
        context.lineWidth = featured ? 5 : 1.8;
        const { path, points, speeds, end } = rollout(bank, streamCoefficients, initialSpeed);
        const terminalColor = speedColor(speeds.at(-1), initialSpeed);
        if (featured) {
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
            gradient.addColorStop(0, speedColor(speeds[i - 1], initialSpeed));
            gradient.addColorStop(1, speedColor(speeds[i], initialSpeed));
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
        context.fillStyle = featured ? terminalColor : colors.trace;
        context.beginPath();
        context.arc(...end, featured ? context.lineWidth / 2 : 2.5, 0, 2 * Math.PI);
        context.fill();
      }
      context.globalAlpha = 1;
      context.fillStyle = colors.panel;
      context.strokeStyle = speedColor(initialSpeed, initialSpeed);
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
    loadStoryJson(continuousUrl)
      .then((data) => {
        if (controller.signal.aborted) return;
        bank = data;
        const dictionary = continuousSpeedCoefficients(bank, speed, 1024);
        tour = makeTour(bank, dictionary);
        drawBackdrop(backdrop.getContext('2d'), colors, rangeHull(bank, dictionary, tour));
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
        aria-label="A highlighted trajectory cycles through diverse action dictionary representatives while thin grey trajectories swirl around it. Their starting speed varies smoothly between 0 and 20 metres per second. A grey envelope shows sampled trajectories across that speed range. The highlighted trajectory changes color with speed relative to its starting speed, from blue for slower to orange for faster."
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
