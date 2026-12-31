import { carLength } from '../../visualization/carGeometry.js';
import { upwardViewport } from '../../visualization/cartesianPlot.js';
import { mix } from '../../visualization/trajectoryPose.js';

export const peakZoomProgress = 0.25;
const maxZoom = 2.3;

// Two polynomial segments with zero velocity at the turn and matching
// acceleration after accounting for the 1:3 ratio of their durations.
function zoomWeight(progress) {
  if (progress <= peakZoomProgress) {
    const t = progress / peakZoomProgress;
    return t ** 3 * (10 - 15 * t + 6 * t ** 2 - (10 / 6) * (1 - t) ** 2);
  }
  const t = (progress - peakZoomProgress) / (1 - peakZoomProgress);
  return (1 - t) ** 5 * (1 + 5 * t);
}

export function prepareStoryCamera(bounds, tracks) {
  const last = tracks[0].path.length - 1;
  const min = [Infinity, Infinity];
  const max = [-Infinity, -Infinity];
  // Solve the framing constraints once for the closest view. Each straight
  // path segment must fit at its highest zoom, including both endpoints.
  for (let i = 0; i < last; i++) {
    const nearest = Math.min((i + 1) / last, Math.max(i / last, peakZoomProgress));
    // Convert the screen-space blend to a world-space fraction at maximum zoom.
    // A smaller zoom only increases the available room.
    const blend = zoomWeight(nearest);
    const weight = (blend * maxZoom) / (1 + blend * (maxZoom - 1));
    for (const { path } of tracks) {
      for (let axis = 0; axis < 2; axis++) {
        const a = path[i][axis];
        const b = path[i + 1][axis];
        const low = Math.min(a, b) - carLength;
        const high = Math.max(a, b) + carLength;
        min[axis] = Math.min(
          min[axis],
          mix(bounds.min[axis], Math.max(low, bounds.min[axis]), 1 / weight),
        );
        max[axis] = Math.max(
          max[axis],
          mix(bounds.max[axis], Math.min(high, bounds.max[axis]), 1 / weight),
        );
      }
    }
  }

  return (width, height, progress) => {
    const full = upwardViewport(bounds, width, height, 0.94);
    if (progress <= 0 || progress >= 1) return full;
    const fitted = upwardViewport({ min, max }, width, height, 0.94);
    const scale = Math.min(fitted.scale, full.scale * maxZoom);
    const weight = zoomWeight(progress);
    return {
      x0: mix(full.x0, (width + (min[1] + max[1]) * scale) / 2, weight),
      y0: mix(full.y0, (height + (min[0] + max[0]) * scale) / 2, weight),
      scale: mix(full.scale, scale, weight),
      upward: true,
    };
  };
}
