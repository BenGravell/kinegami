import { upwardViewport } from './cartesianPlot.js';
import { ease, mix } from './trajectoryPose.js';

const tangent = Math.tan(Math.PI / 7.6);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function diveViewport(frame, width, height) {
  return upwardViewport(frame, width, height, 0.94);
}

export function cameraFor(poses, bounds, width, height, descent, playback, controls) {
  const aspect = width / height;
  const { min, max } = bounds;
  const mapCenter = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, 0];
  const groupCenter = [
    poses.reduce((sum, pose) => sum + pose[0], 0) / poses.length,
    poses.reduce((sum, pose) => sum + pose[1], 0) / poses.length,
    0.75,
  ];
  const target = mapCenter.map((value, i) => mix(value, groupCenter[i], descent));
  // Forward is +X and left is +Y in the shared starting coordinate system.
  const progress = ease(0, 1, playback);
  const turn = (Math.PI / 6) * progress;
  const azimuth = mix(Math.PI, Math.PI + turn + controls.orbit, descent);
  const pitch = Math.max(
    12,
    Math.min(82, mix(25, 36, playback) + 27 * Math.sin(Math.PI * progress) + controls.tilt),
  );
  const elevation = mix(Math.PI / 2, (pitch * Math.PI) / 180, descent);
  const x = Math.cos(azimuth);
  const y = Math.sin(azimuth);
  const rise = Math.sin(elevation);
  const run = Math.cos(elevation);
  const forward = [-x * run, -y * run, -rise];
  const right = [-y, x, 0];
  const up = [-x * rise, -y * rise, run];
  const lens = [1 / (tangent * aspect), 1 / tangent];
  const mapDistance = height / (2 * tangent * diveViewport(bounds, width, height).scale);

  // Enclose every car in a 2.6 m sphere and keep those spheres inside the frustum.
  // A p-norm upper bound eases zoom changes when the car at an edge changes.
  const fits = poses.flatMap(([px, py]) => {
    const offset = [px - target[0], py - target[1], 0.75 - target[2]];
    const depth = dot(offset, forward);
    return [right, up].map((axis, i) => {
      const zoom = lens[i] / 0.86;
      return Math.max(
        0,
        Math.hypot(dot(offset, axis), 0.1) * zoom + 2.6 * Math.hypot(1, zoom) - depth,
      );
    });
  });
  const fit = Math.hypot(...fits.map((distance) => distance ** 8)) ** 0.125;
  const orbitDistance = (14 ** 8 + fit ** 8) ** 0.125;
  const approach = mix(mapDistance, orbitDistance, descent);
  const shortfall = Math.max(...fits) - approach;
  const cushion = Math.max(0, 1 - Math.abs(shortfall) / 4) ** 2;
  const automaticDistance = approach + ease(0, 0.15, descent) * (Math.max(0, shortfall) + cushion);
  const distance =
    controls.distance == null ? automaticDistance : mix(mapDistance, controls.distance, descent);
  const eye = target.map((value, i) => value - forward[i] * distance);
  return { eye, forward, right, up, lens, distance };
}
