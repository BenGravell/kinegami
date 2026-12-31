export const carLength = 4.5;
export const carWidth = 1.8;
export const rearOverhang = 0.9;
// Kinematic poses locate the rear axle; the body centre is this far ahead.
export const carCenterOffset = carLength / 2 - rearOverhang;

export function carBodyCenter(x, y, heading) {
  return [x + carCenterOffset * Math.cos(heading), y + carCenterOffset * Math.sin(heading)];
}
