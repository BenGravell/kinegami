import {
  drawBackdrop,
  drawTrails,
  drawVehicle,
  sceneColors,
  speedColor,
  speedColorChannels,
} from '../../visualization/trajectoryDrawing.js';
import { prepareCanvas } from '../../visualization/useSceneCanvas.js';
import { loadStoryJson } from '../../story/preloadStory.js';
import { useLayoutEffect, useRef } from 'react';
import continuousUrl from '../../../../data/models/continuous-speed-bank.json?url';
import {
  continuousSpeedCoefficients,
  rescaleSpeedCoefficients,
} from '../../model/continuousSpeed.js';
import { rolloutCoefficients } from '../../model/rollout.js';
import { carLength, carWidth } from '../../visualization/carSprite.js';

const width = 960;
const height = 1040;
const origin = [480, 900];
const speed = 12;
const scale = 7.5;
const transitionDuration = 4500;
const tourSize = 32;
const trajectoryDuration = 5000;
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
  return ordered.map(({ index }) => ({ row: dictionary[index] }));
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

// Deterministic pseudo-random samples keep each particle stable for its lifetime.
function randomUnit(seed) {
  const value = Math.sin(seed * 127.1 + 31.7) * 43758.5453;
  return value - Math.floor(value);
}

function highlightSpeed(time) {
  const position = time / 12000;
  const index = Math.floor(position);
  const t = position - index;
  const smooth = t * t * (3 - 2 * t);
  return 1 + 19 * (randomUnit(index + 900) * (1 - smooth) + randomUnit(index + 901) * smooth);
}

// Cache the shared actor geometry for the hundreds of background cars.
function makeActorSprite(colors) {
  const sprite = document.createElement('canvas');
  const resolution = 20;
  sprite.width = carLength * resolution;
  sprite.height = carWidth * resolution;
  const ctx = sprite.getContext('2d');
  ctx.scale(resolution, resolution);
  drawVehicle(ctx, carLength / 2, carWidth / 2, 0, colors, { actor: true });
  return sprite;
}

// Weight dictionary entries by the inverse density of their sampled positions.
// This spreads cars across occupied cells of the full (left and right) path range.
function spatialDictionaryWeights(bank, dictionary) {
  const paths = dictionary.map((row) => rolloutCoefficients(bank, row, speed).points);
  const samples = paths.map((path) =>
    Array.from({ length: 10 }, (_, i) => path[Math.round(((i + 1) * (path.length - 1)) / 10)]),
  );
  const maxX = Math.max(1, ...samples.flat().map(([x]) => Math.abs(x)));
  const maxY = Math.max(1, ...samples.flat().map(([, y]) => Math.abs(y)));
  const cell = (x, y) =>
    `${Math.min(15, Math.floor((Math.max(0, x) / maxX) * 16))},${Math.min(31, Math.max(0, Math.floor(((y / maxY + 1) / 2) * 32)))}`;
  const counts = new Map();
  for (const path of samples) {
    for (const [x, y] of path) {
      for (const sign of [-1, 1]) {
        const key = cell(x, y * sign);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
  }
  let total = 0;
  return samples.map((path) => {
    for (const [x, y] of path) {
      for (const sign of [-1, 1]) total += 1 / counts.get(cell(x, y * sign));
    }
    return total;
  });
}

function drawParticles(context, bank, dictionary, weights, time, particles, sprite) {
  context.save();
  context.lineCap = 'round';
  for (let band = 0; band < 3; band++) {
    for (let i = 0; i < tourSize; i++) {
      for (let particle = 0; particle < 3; particle++) {
        const length = 2 + (2.5 * ((i + particle) % 4)) / 3;
        const last = bank.frames - 1;
        const cycleLength = 1 + length / last;
        const elapsed = time / trajectoryDuration + i * 0.618034 + particle / 3 + band * 0.13;
        const cycle = Math.floor(elapsed / cycleLength);
        const slot = (band * tourSize + i) * 3 + particle;
        if (!particles[slot] || particles[slot].cycle !== cycle) {
          // Freeze the complete geometry at launch. Later changes to the
          // highlighted path or the dictionary rollouts cannot move this pulse.
          const launchSpeed = 1 + 19 * randomUnit(slot * 37 + cycle * 7919);
          const selection = randomUnit(slot * 101 + cycle * 3571 + 17);
          const index =
            randomUnit(slot * 43 + cycle * 613 + 29) < 0.5
              ? Math.floor(selection * dictionary.length)
              : weights.findIndex((weight) => selection * weights.at(-1) < weight);
          const coefficients = dictionary[index];
          const conditioned = rescaleSpeedCoefficients(bank, coefficients, speed, launchSpeed);
          const direction = Math.random() < 0.5 ? -1 : 1;
          particles[slot] = {
            cycle,
            points: rolloutCoefficients(bank, conditioned, launchSpeed).points.map(([x, y]) => [
              x,
              y * direction,
            ]),
          };
        }
        const path = particles[slot].points;
        const head = (elapsed - cycle * cycleLength) * last;
        const end = Math.min(last, head);
        const start = Math.max(0, head - length);
        if (start >= end) continue;
        const pointAt = (position) => {
          const index = Math.floor(position);
          const fraction = position - index;
          const next = Math.min(index + 1, last);
          return [0, 1].map(
            (axis) => path[index][axis] + (path[next][axis] - path[index][axis]) * fraction,
          );
        };
        const from = pointAt(start);
        const to = pointAt(end);
        let dx = from[1] - to[1];
        let dy = from[0] - to[0];
        // A stopped rollout can have identical points. Keep the last moving
        // direction instead of letting atan2(0, 0) point the car sideways.
        if (dx === 0 && dy === 0) {
          for (let j = Math.min(last, Math.ceil(end)); j > 0; j--) {
            dx = path[j - 1][1] - path[j][1];
            dy = path[j - 1][0] - path[j][0];
            if (dx !== 0 || dy !== 0) break;
          }
          if (dx === 0 && dy === 0) dy = -1;
        }
        const visible = Math.min(1, (end - start) / length);
        const x = origin[0] - to[1] * scale;
        const y = origin[1] - to[0] * scale;
        const angle = Math.atan2(dy, dx);
        context.save();
        context.translate(x, y);
        context.rotate(angle);
        context.globalAlpha = [0.7, 0.6, 0.5][band] * visible;
        const lengthPixels = carLength * scale * visible;
        const widthPixels = carWidth * scale * visible;
        context.drawImage(sprite, -lengthPixels, -widthPixels / 2, lengthPixels, widthPixels);
        context.restore();
      }
    }
  }
  context.restore();
}

export default function CoverTrajectories() {
  const canvas = useRef(null);
  const elapsed = useRef(0);
  const coefficientCells = useRef([]);
  const coefficientTable = useRef(null);
  const profileLines = useRef([]);

  useLayoutEffect(() => {
    const surface = canvas.current;
    const scene = document.createElement('canvas');
    scene.width = width;
    scene.height = height;
    const sceneContext = scene.getContext('2d');
    const colors = sceneColors(surface);
    const marks = document.createElement('canvas');
    marks.width = width;
    marks.height = height;
    const marksContext = marks.getContext('2d');
    // Each low-resolution snapshot has its own age and is recycled only after
    // it has faded away, avoiding a synchronized clear of the whole trail.
    const trails = [];
    let lastTrailCapture = -Infinity;
    const particles = [];
    let dictionary;
    let spatialWeights;
    const actorSprite = makeActorSprite(colors);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const controller = new AbortController();
    let request;
    let lastFrame;
    let bank;
    let tour;
    let focus;
    let displayedFocus;
    let tableValues;
    let tableProfiles;
    let tableTransition;
    let tableColor;
    let displayedInitialSpeed;
    function draw(time) {
      if (!bank || !tour) return;
      const context = sceneContext;
      const focusDuration = trajectoryDuration;
      const zoomDuration = 1200;
      const standbyDuration = 2000;
      const previewDuration = 1000;
      const cycleDuration = focusDuration + 2 * zoomDuration + standbyDuration + previewDuration;
      // Start with a full preview of the first highlighted path.
      const sequenceTime = time + focusDuration + zoomDuration + standbyDuration;
      const phase = sequenceTime % cycleDuration;
      const baseCycle = Math.floor(sequenceTime / cycleDuration);
      const previewStart = focusDuration + zoomDuration + standbyDuration;
      const zoomInStart = previewStart + previewDuration;
      const cycle = baseCycle + (phase >= previewStart ? 1 : 0);
      const ease = (value) => {
        const t = Math.max(0, Math.min(1, value));
        return t * t * (3 - 2 * t);
      };
      const emphasis = motion.matches
        ? 0
        : phase < focusDuration
          ? 1
          : phase < focusDuration + zoomDuration
            ? 1 - ease((phase - focusDuration) / zoomDuration)
            : phase < zoomInStart
              ? 0
              : ease((phase - zoomInStart) / zoomDuration);
      const highlightOpacity = motion.matches
        ? 0
        : phase >= previewStart && phase < zoomInStart
          ? ease((phase - previewStart) / previewDuration)
          : phase >= zoomInStart
            ? 1
            : emphasis;
      if (!focus || focus.cycle !== cycle) {
        const initialSpeed = highlightSpeed(time);
        const base = coefficientsAt(tour, time);
        const direction = Math.random() < 0.5 ? -1 : 1;
        const coefficients = rescaleSpeedCoefficients(bank, base, speed, initialSpeed).map(
          (value, index) => (index < 4 ? value : value * direction),
        );
        const rollout = rolloutCoefficients(bank, coefficients, initialSpeed);
        focus = {
          cycle,
          direction,
          initialSpeed,
          base,
          coefficients,
          ...rollout,
        };
      }
      if (displayedFocus !== focus) {
        displayedFocus = focus;
        const { coefficients } = focus;
        const profiles = [[], []];
        for (let t = 0; t < bank.frames; t++) {
          const action = [...bank.decoder.offset[t]];
          coefficients.forEach((value, i) => {
            action[0] += value * bank.decoder.modes[i][2 * t];
            action[1] += value * bank.decoder.modes[i][2 * t + 1];
          });
          action.forEach((value, i) => profiles[i].push(value));
        }
        const normalizedProfiles = profiles.map((values) => {
          const extent = Math.max(...values.map(Math.abs), 1e-9);
          return values.map((value) => 10 - (value / extent) * 9);
        });
        tableTransition = {
          start: time,
          fromValues: tableValues || coefficients,
          toValues: coefficients,
          fromProfiles: tableProfiles || normalizedProfiles,
          toProfiles: normalizedProfiles,
          fromColor: tableColor,
          fromSpeed: displayedInitialSpeed ?? focus.initialSpeed,
        };
      }
      let tableProgress = 1;
      if (tableTransition) {
        const progress = motion.matches ? 1 : ease((time - tableTransition.start) / 850);
        tableProgress = progress;
        tableValues = tableTransition.toValues.map(
          (value, i) =>
            tableTransition.fromValues[i] + (value - tableTransition.fromValues[i]) * progress,
        );
        tableProfiles = tableTransition.toProfiles.map((values, i) =>
          values.map(
            (value, t) =>
              tableTransition.fromProfiles[i][t] +
              (value - tableTransition.fromProfiles[i][t]) * progress,
          ),
        );
        tableProfiles.forEach((values, i) => {
          profileLines.current[i]?.setAttribute(
            'points',
            values.map((value, t) => `${(t / (values.length - 1)) * 100},${value}`).join(' '),
          );
        });
        tableValues.forEach((value, i) => {
          if (coefficientCells.current[i]) {
            const rounded = Math.abs(value).toFixed(2);
            coefficientCells.current[i].textContent =
              `${value < 0 && rounded !== '0.00' ? '−' : '+'}${rounded}`;
          }
        });
      }
      displayedInitialSpeed = tableTransition
        ? tableTransition.fromSpeed +
          (focus.initialSpeed - tableTransition.fromSpeed) * tableProgress
        : focus.initialSpeed;
      const initialSpeed = displayedInitialSpeed;
      const { points, speeds } = rolloutCoefficients(bank, tableValues, initialSpeed);
      context.clearRect(0, 0, width, height);
      marksContext.clearRect(0, 0, width, height);
      drawParticles(marksContext, bank, dictionary, spatialWeights, time, particles, actorSprite);
      if (!motion.matches) {
        const lifetime = 3200;
        while (trails.length && time - trails[0].time >= lifetime) trails.shift();
        for (const trail of trails) {
          const age = time - trail.time;
          context.globalAlpha = 0.17 * Math.exp(-age / 900) * Math.max(0, 1 - age / lifetime);
          context.filter = `saturate(${Math.exp(-age / 700)})`;
          context.drawImage(trail.surface, 0, 0, width, height);
        }
        context.filter = 'none';
        if (time - lastTrailCapture >= 200 || time < lastTrailCapture) {
          const snapshot = document.createElement('canvas');
          snapshot.width = width / 4;
          snapshot.height = height / 4;
          snapshot.getContext('2d').drawImage(marks, 0, 0, snapshot.width, snapshot.height);
          trails.push({ surface: snapshot, time });
          lastTrailCapture = time;
        }
      }
      context.globalAlpha = 1;
      context.drawImage(marks, 0, 0);
      const progress = motion.matches
        ? 0.4
        : phase < focusDuration
          ? phase / focusDuration
          : phase < previewStart
            ? 1
            : 0;
      const position = progress * (points.length - 1);
      const index = Math.min(points.length - 2, Math.floor(position));
      const fraction = position - index;
      const from = points[index];
      const to = points[index + 1];
      const center = from.map((value, i) => value + (to[i] - value) * fraction);
      const focusX = origin[0] - center[1] * scale;
      const focusY = origin[1] - center[0] * scale;
      const heading = Math.atan2(to[1] - from[1], to[0] - from[0]);
      const currentSpeed = speeds[index] + (speeds[index + 1] - speeds[index]) * fraction;
      context.save();
      context.translate(...origin);
      context.transform(0, -scale, -scale, 0, 0, 0);
      drawTrails(context, colors, {
        past: [...points.slice(0, index + 1), center],
        future: [center, ...points.slice(index + 1)],
        paint: (i) => speedColor(i === 0 ? currentSpeed : speeds[index + i], initialSpeed),
      });
      drawVehicle(context, ...center, heading, colors, {
        opacity: motion.matches ? 1 : highlightOpacity,
      });
      context.restore();
      const focusColorChannels = speedColorChannels(currentSpeed, initialSpeed);
      const fromColor = tableTransition?.fromColor || focusColorChannels;
      tableColor = focusColorChannels.map(
        (channel, i) => fromColor[i] + (channel - fromColor[i]) * tableProgress,
      );
      coefficientTable.current.style.color = `rgb(${tableColor.map(Math.round).join(', ')})`;
      if (tableProgress === 1) tableTransition = null;
      const zoom = 1 + 0.35 * emphasis;
      const centerX = width / 2 + (focusX - width / 2) * emphasis;
      const centerY = height / 2 + (focusY - height / 2) * emphasis;
      const w = surface.clientWidth;
      const h = surface.clientHeight;
      if (!w || !h) return;
      const display = prepareCanvas(surface, w, h);
      const fit = Math.min(w / width, h / height);
      const factor = zoom * fit;
      const lensX = w / 2 + (focusX - centerX) * factor;
      const lensY = h / 2 + (focusY - centerY) * factor;
      const radius = 105 * emphasis * fit;
      function paintScene(magnification, blur) {
        const size = factor * magnification;
        const x = lensX - focusX * size;
        const y = lensY - focusY * size;
        drawBackdrop(
          display,
          colors,
          w,
          h,
          scale * size,
          x + origin[0] * size,
          y + origin[1] * size,
        );
        display.save();
        if (blur) display.filter = `blur(${blur}px)`;
        display.drawImage(scene, x, y, width * size, height * size);
        display.restore();
      }
      paintScene(1, 6 * emphasis * fit * window.devicePixelRatio);
      if (emphasis > 0) {
        display.save();
        display.beginPath();
        display.arc(lensX, lensY, radius, 0, 2 * Math.PI);
        display.clip();
        paintScene(1 + 0.2 * emphasis, 0);
        display.restore();
        display.beginPath();
        display.arc(lensX, lensY, radius, 0, 2 * Math.PI);
        display.strokeStyle = colors.border;
        display.lineWidth = 1;
        display.stroke();
      }
    }
    function tick(now) {
      if (lastFrame !== undefined) elapsed.current += now - lastFrame;
      lastFrame = now;
      draw(elapsed.current);
      request = requestAnimationFrame(tick);
    }
    function syncMotion() {
      cancelAnimationFrame(request);
      lastFrame = undefined;
      trails.length = 0;
      lastTrailCapture = -Infinity;
      draw(elapsed.current);
      if (bank && !motion.matches) request = requestAnimationFrame(tick);
    }
    const observer = new ResizeObserver(() => draw(elapsed.current));
    observer.observe(surface);
    motion.addEventListener('change', syncMotion);
    loadStoryJson(continuousUrl)
      .then((data) => {
        if (controller.signal.aborted) return;
        bank = data;
        dictionary = continuousSpeedCoefficients(bank, speed, 1024);
        spatialWeights = spatialDictionaryWeights(bank, dictionary);
        tour = makeTour(bank, dictionary);
        syncMotion();
      })
      .catch((error) => {
        if (!controller.signal.aborted) console.error(error);
      });
    return () => {
      observer.disconnect();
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
        aria-label="A magnifying glass follows a white car among grey cars. Its past path is grey. The future path is colored by speed relative to the starting speed, from blue for slower to orange for faster. The table shows its trajectory coefficients."
      />
      <figcaption className="story-cover-coefficients" ref={coefficientTable}>
        <table aria-label="Highlighted trajectory polynomial coefficients">
          <colgroup>
            <col className="story-cover-label-column" />
            <col className="story-cover-profile-column" />
            {[0, 1, 2, 3].map((column) => (
              <col className="story-cover-value-column" key={column} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <td />
              <th scope="col">Profile</th>
              <th scope="col">
                c<sub>0</sub>
              </th>
              {[1, 2, 3].map((column) => (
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
                <td className="story-cover-profile">
                  <svg
                    viewBox="0 0 100 20"
                    role="img"
                    aria-label={`${row === 0 ? 'Acceleration' : 'Curvature'} profile over time`}
                    preserveAspectRatio="none"
                  >
                    <path d="M 0 10 H 100" className="story-cover-profile-zero" />
                    <polyline
                      ref={(line) => {
                        profileLines.current[row] = line;
                      }}
                    />
                  </svg>
                </td>
                {[0, 1, 2, 3].map((column) => {
                  const index = row * 4 + column;
                  return (
                    <td
                      key={index}
                      ref={(cell) => {
                        coefficientCells.current[index] = cell;
                      }}
                    />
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
