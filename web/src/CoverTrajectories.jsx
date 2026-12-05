import { loadStoryJson } from './preloadStory.js';
import { useLayoutEffect, useRef } from 'react';
import continuousUrl from '../../data/models/continuous-speed-bank.json?url';
import { continuousSpeedCoefficients, rescaleSpeedCoefficients } from './continuousSpeed.js';
import { rolloutCoefficients } from './rollout.js';

const width = 960;
const height = 1040;
const origin = [90, 420];
const speed = 12;
const scale = 7.5;
const orbitRadius = 8; // metres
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
  }
  return groups;
}

// A cyclic Catmull�Rom spline passes through every member with matching
// velocity on either side of each keyframe, including the loop boundary.
function coefficientsAt(tour, time) {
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
  return center;
}

// Every endpoint stays within the same spatial radius of the highlight.
function cloudPath(points, speeds, heading, rate, stream, time, fiber = 0, path = new Path2D()) {
  const random = (seed) => {
    const value = Math.sin(stream * 127.1 + seed * 311.7) * 43758.5453;
    return value - Math.floor(value);
  };
  const seconds = time / 1000;
  const radius = orbitRadius * scale * (0.55 + 0.45 * random(1));
  const aspect = 0.3 + random(2) * (Math.PI / 2 - 0.6);
  const frequency = 0.12 + 0.24 * random(3);
  const phase = 2 * Math.PI * random(4);
  const ratio = stream % 3 === 0 ? 2 : stream % 3 === 1 ? 3 : 1;
  const orbitX = radius * Math.cos(aspect) * Math.sin(frequency * seconds + phase);
  const orbitY =
    radius * Math.sin(aspect) * Math.sin(ratio * frequency * seconds + phase + Math.PI / 2);
  // Fibers share an orbit but breathe and twist apart along its length. Their
  // endpoints remain inside the original eight-metre disk.
  const twist = seconds * 0.22 + phase + fiber * 1.8;
  const spread = (0.25 + 0.15 * Math.sin(seconds * 0.16 + phase)) * fiber;
  const fiberX = Math.cos(twist) * spread * radius;
  const fiberY = Math.sin(twist) * spread * radius;
  const dx = orbitX + fiberX;
  const dy = orbitY + fiberY;
  const limit = orbitRadius * scale;
  const fit = Math.min(1, limit / (Math.hypot(dx, dy) || 1));
  const last = points.at(-1);
  const duration = (points.length - 1) / rate;
  const startVelocity = [speeds[0] * duration * scale, 0];
  const endMagnitude = speeds.at(-1) * duration * scale;
  const endVelocity = [endMagnitude * Math.cos(heading), -endMagnitude * Math.sin(heading)];
  const end = [origin[0] + last[0] * scale + dx * fit, origin[1] - last[1] * scale + dy * fit];
  path.moveTo(...origin);
  // Hermite boundary conditions expressed as cubic Bezier control points.
  path.bezierCurveTo(
    origin[0] + startVelocity[0] / 3,
    origin[1] + startVelocity[1] / 3,
    end[0] - endVelocity[0] / 3 + fiberY * 0.7,
    end[1] - endVelocity[1] / 3 - fiberX * 0.7,
    ...end,
  );
  return { path, end };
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
    // Two half-resolution histories separate the brief color from the long
    // grey afterimage. Rotating each pair prevents low-alpha pixel buildup.
    const makeWake = (duration, fade) => ({
      duration,
      fade,
      active: 0,
      started: undefined,
      buffers: Array.from({ length: 2 }, () => {
        const surface = document.createElement('canvas');
        surface.width = width / 2;
        surface.height = height / 2;
        const drawing = surface.getContext('2d');
        drawing.scale(0.5, 0.5);
        return { surface, drawing };
      }),
    });
    const colorWake = makeWake(1600, 400);
    const greyWake = makeWake(8000, 2000);
    let wakeTime;
    context.drawImage(backdrop, 0, 0);

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const controller = new AbortController();
    let request;
    let lastFrame;
    let bank;
    let tour;
    function draw(time) {
      if (!bank || !tour) return;
      const initialSpeed = 10 + 10 * Math.sin((2 * Math.PI * time) / 60000);
      context.drawImage(backdrop, 0, 0);
      const featuredCoefficients = rescaleSpeedCoefficients(
        bank,
        coefficientsAt(tour, time),
        speed,
        initialSpeed,
      );
      const { points, speeds, heading } = rolloutCoefficients(
        bank,
        featuredCoefficients,
        initialSpeed,
      );
      const endPoint = [origin[0] + points.at(-1)[0] * scale, origin[1] - points.at(-1)[1] * scale];
      const delta = wakeTime === undefined ? 16.7 : Math.min(time - wakeTime, 100);
      wakeTime = time;
      for (const layer of [colorWake, greyWake]) {
        if (layer.started === undefined) layer.started = time;
        if (time - layer.started >= layer.duration) {
          layer.active = 1 - layer.active;
          layer.buffers[layer.active].drawing.clearRect(0, 0, width, height);
          layer.started = time;
        }
        const drawing = layer.buffers[layer.active].drawing;
        drawing.globalCompositeOperation = 'destination-out';
        drawing.fillStyle = `rgba(0, 0, 0, ${motion.matches ? 1 : 1 - Math.exp(-delta / layer.fade)})`;
        drawing.fillRect(0, 0, width, height);
        drawing.globalCompositeOperation = 'source-over';
        drawing.lineCap = 'round';
        drawing.lineWidth = 1.6;
      }
      const colorContext = colorWake.buffers[colorWake.active].drawing;
      const greyContext = greyWake.buffers[greyWake.active].drawing;
      const fiberColors = ['#89aaa7', '#8c9da8', '#998fa5', '#ad9196', '#b59a8f'];
      for (let band = 0; band < fiberColors.length; band++) {
        const fibers = new Path2D();
        for (let stream = 1; stream < streamCount; stream++) {
          cloudPath(
            points,
            speeds,
            heading,
            bank.sample_rate_hz,
            stream,
            time,
            (band - 2) / 2,
            fibers,
          );
        }
        const gradient = colorContext.createLinearGradient(...origin, ...endPoint);
        gradient.addColorStop(0, 'rgba(150, 150, 150, 0)');
        gradient.addColorStop(0.35, fiberColors[band]);
        gradient.addColorStop(1, fiberColors[band]);
        colorContext.strokeStyle = gradient;
        colorContext.globalAlpha = motion.matches ? 0.12 : 1 - Math.exp(-delta / 350);
        colorContext.stroke(fibers);
        greyContext.strokeStyle = '#888888';
        greyContext.globalAlpha = motion.matches ? 0.06 : 1 - Math.exp(-delta / 2200);
        greyContext.stroke(fibers);
      }
      for (const layer of [greyWake, colorWake]) {
        layer.buffers[layer.active].drawing.globalAlpha = 1;
        const previousOpacity = Math.max(0, 1 - (time - layer.started) / layer.fade);
        if (previousOpacity > 0) {
          context.globalAlpha = previousOpacity;
          context.drawImage(layer.buffers[1 - layer.active].surface, 0, 0, width, height);
        }
        context.globalAlpha = 1;
        context.drawImage(layer.buffers[layer.active].surface, 0, 0, width, height);
      }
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
        const featured = stream === 0;
        context.strokeStyle = featured ? colors.orange : colors.trace;
        context.globalAlpha = featured ? 0.95 : 0.28;
        context.lineWidth = featured ? 5 : 0.8;
        const { path, end } = featured
          ? { end: [origin[0] + points.at(-1)[0] * scale, origin[1] - points.at(-1)[1] * scale] }
          : cloudPath(points, speeds, heading, bank.sample_rate_hz, stream, time);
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
      wakeTime = undefined;
      for (const layer of [colorWake, greyWake]) {
        layer.started = undefined;
        for (const { drawing } of layer.buffers) drawing.clearRect(0, 0, width, height);
      }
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
        aria-label="A highlighted trajectory cycles through diverse action dictionary representatives while muted fibers orbit within eight metres of its endpoint, leaving fading grey trails. Starting speed varies smoothly between 0 and 20 metres per second. The highlighted trajectory changes color with speed relative to its starting speed, from blue for slower to orange for faster."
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
