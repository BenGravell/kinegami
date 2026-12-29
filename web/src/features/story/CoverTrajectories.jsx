import {
  drawBackdrop,
  drawVehicle,
  sceneColors,
  strokePath,
} from '../../visualization/trajectoryDrawing.js';
import { prepareCanvas } from '../../visualization/useSceneCanvas.js';
import { useLayoutEffect, useRef } from 'react';
import { learnedTrajectories, frames } from '../planner/quinticPlanner.js';
import { duration } from '../planner/quinticAxis.js';
import { carBodyCenter, carLength, carWidth, rearOverhang } from '../../visualization/carSprite.js';
import { trajectoryPose } from '../../visualization/trajectoryPose.js';

const width = 960;
const height = 1040;
const origin = [480, 900];
const scale = 7.5;
const tourSize = 32;
const trajectoryDuration = duration * 1000;

function makeCandidates() {
  const offsets = [-10.2, -6.8, -3.4, 0, 3.4, 6.8, 10.2];
  return [2, 5, 8, 11, 14, 17, 19].flatMap((speed) =>
    learnedTrajectories(speed, offsets).map(({ points, rollout }) => ({
      points,
      headings: rollout.headings,
    })),
  );
}

// Deterministic pseudo-random samples keep each particle stable for its lifetime.
function randomUnit(seed) {
  const value = Math.sin(seed * 127.1 + 31.7) * 43758.5453;
  return value - Math.floor(value);
}

// Cache the shared actor geometry for the hundreds of background cars.
function makeActorSprite(colors) {
  const sprite = document.createElement('canvas');
  const resolution = 20;
  sprite.width = carLength * resolution;
  sprite.height = carWidth * resolution;
  const ctx = sprite.getContext('2d');
  ctx.scale(resolution, resolution);
  drawVehicle(ctx, rearOverhang, carWidth / 2, 0, colors, { actor: true, details: false });
  return sprite;
}

function drawParticles(context, candidates, time, particles, sprite) {
  context.save();
  context.lineCap = 'round';
  for (let band = 0; band < 3; band++) {
    for (let i = 0; i < tourSize; i++) {
      for (let particle = 0; particle < 3; particle++) {
        const length = 2 + (2.5 * ((i + particle) % 4)) / 3;
        const last = frames - 1;
        const cycleLength = 1 + length / last;
        const elapsed = time / trajectoryDuration + i * 0.618034 + particle / 3 + band * 0.13;
        const cycle = Math.floor(elapsed / cycleLength);
        const slot = (band * tourSize + i) * 3 + particle;
        if (!particles[slot] || particles[slot].cycle !== cycle) {
          const index = Math.floor(randomUnit(slot * 101 + cycle * 3571 + 17) * candidates.length);
          particles[slot] = { cycle, ...candidates[index] };
        }
        const { points, headings } = particles[slot];
        const head = (elapsed - cycle * cycleLength) * last;
        const end = Math.min(last, head);
        const start = Math.max(0, head - length);
        if (start >= end) continue;
        const [forward, lateral, heading] = trajectoryPose(points, headings, end);
        const visible = Math.min(1, (end - start) / length);
        const x = origin[0] - lateral * scale;
        const y = origin[1] - forward * scale;
        const angle = -Math.PI / 2 - heading;
        context.save();
        context.translate(x, y);
        context.rotate(angle);
        context.globalAlpha = [0.35, 0.3, 0.25][band] * visible;
        const lengthPixels = carLength * scale * visible;
        const widthPixels = carWidth * scale * visible;
        context.drawImage(
          sprite,
          -rearOverhang * scale * visible,
          -widthPixels / 2,
          lengthPixels,
          widthPixels,
        );
        context.restore();
      }
    }
  }
  context.restore();
}

export default function CoverTrajectories() {
  const canvas = useRef(null);
  const elapsed = useRef(0);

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
    const candidates = makeCandidates();
    const tour = candidates.filter(({ points }) => Math.abs(points.at(-1)[1]) >= 3.4);
    const actorSprite = makeActorSprite(colors);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let request;
    let lastFrame;
    function draw(time) {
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
      const index = Math.floor(randomUnit(cycle + 7) * tour.length);
      const { points, headings } = tour[index];
      context.clearRect(0, 0, width, height);
      marksContext.clearRect(0, 0, width, height);
      drawParticles(marksContext, candidates, time, particles, actorSprite);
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
      const [x, y, heading] = trajectoryPose(points, headings, position);
      const [bodyX, bodyY] = carBodyCenter(x, y, heading);
      const focusX = origin[0] - bodyY * scale;
      const focusY = origin[1] - bodyX * scale;
      function drawFocus(ctx, originX, originY, pixelsPerMeter) {
        ctx.save();
        ctx.translate(originX, originY);
        ctx.transform(0, -pixelsPerMeter, -pixelsPerMeter, 0, 0, 0);
        const pathWidth = carWidth * 1.4;
        strokePath(ctx, points, colors.ink, pathWidth + 0.32);
        strokePath(ctx, points, colors.surface, pathWidth);
        drawVehicle(ctx, x, y, heading, colors, {
          body: colors.accent,
          opacity: motion.matches ? 1 : highlightOpacity,
        });
        ctx.restore();
      }
      const zoom = 1 + 1.25 * emphasis;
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
        const originX = x + origin[0] * size;
        const originY = y + origin[1] * size;
        drawBackdrop(display, colors, w, h, scale * size, originX, originY);
        display.save();
        if (blur) {
          // Blur the car and path together with the background outside the lens.
          drawFocus(context, ...origin, scale);
          display.filter = `blur(${blur}px)`;
        }
        display.drawImage(scene, x, y, width * size, height * size);
        display.restore();
        if (!blur) drawFocus(display, originX, originY, scale * size);
      }
      paintScene(1, 6 * emphasis * fit * window.devicePixelRatio);
      if (emphasis > 0) {
        display.save();
        display.beginPath();
        display.arc(lensX, lensY, radius, 0, 2 * Math.PI);
        display.clip();
        display.clearRect(0, 0, w, h);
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
      if (!motion.matches) request = requestAnimationFrame(tick);
    }
    const observer = new ResizeObserver(() => draw(elapsed.current));
    observer.observe(surface);
    motion.addEventListener('change', syncMotion);
    syncMotion();
    return () => {
      observer.disconnect();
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
        aria-label="A magnifying glass follows an orange car among grey cars along a white path outlined in black."
      />
    </figure>
  );
}
