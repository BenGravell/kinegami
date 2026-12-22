export const carLength = 4.5;
export const carWidth = 1.8;
export const rearOverhang = 0.9;
// Kinematic poses locate the rear axle; the body centre is this far ahead.
export const carCenterOffset = carLength / 2 - rearOverhang;

export function carBodyCenter(x, y, heading) {
  return [x + carCenterOffset * Math.cos(heading), y + carCenterOffset * Math.sin(heading)];
}

// Top-down sports car, in metres relative to the body centre, with +x facing forward.
// Shared by the Canvas scenes and the SVG rollout dictionary.
export const carSprite = {
  body: `M -2.25 -0.45 Q -2.25 -0.9 -1.65 -0.9
    L 1.38 -0.9 C 1.93 -0.9 2.25 -0.54 2.25 0
    C 2.25 0.54 1.93 0.9 1.38 0.9 L -1.65 0.9
    Q -2.25 0.9 -2.25 0.45 Z`,
  // Broad curved windshield and tapering rear window.
  details: `M 0.25 -0.62 Q 0.65 0 0.25 0.62 L 0.74 0.68
    Q 1.55 0 0.74 -0.68 Z
    M -0.5 -0.58 Q -0.4 0 -0.5 0.58 C -0.96 0.55 -1.5 0.45 -1.7 0.24
    Q -1.83 0 -1.7 -0.24 C -1.5 -0.45 -0.96 -0.55 -0.5 -0.58 Z`,
};

// Shared world-space grid, one line every 40 units at the cover’s 7.5 units per metre.
export const sceneGridSpacing = 40 / 7.5;
