import { carLength } from '../../visualization/carSprite.js';
import { upwardViewport } from '../../visualization/cartesianPlot.js';
import { ease, mix } from '../../visualization/trajectoryPose.js';

export function storyPathViewport(bounds, poses, width, height, progress) {
  const full = upwardViewport(bounds, width, height, 0.94);
  // Ease into the moving cars, then restore the opening composition before playback ends.
  const playback = ease(0, 0.2, progress) * (1 - ease(0.72, 1, progress));
  if (!playback) return full;

  const padding = carLength * 2.5;
  const min = [0, 1].map((axis) => Math.min(...poses.map((pose) => pose[axis])) - padding);
  const max = [0, 1].map((axis) => Math.max(...poses.map((pose) => pose[axis])) + padding);
  const fitted = upwardViewport({ min, max }, width, height, 0.94);
  const follow = playback * ease(1, 1.15, fitted.scale / full.scale);

  return {
    ...full,
    scale: mix(full.scale, fitted.scale, follow),
    x0: mix(full.x0, fitted.x0, follow),
    y0: mix(full.y0, fitted.y0, follow),
  };
}
