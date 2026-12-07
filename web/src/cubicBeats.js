export const cubicBeats = [
  {
    id: 'simple',
    title: 'Too simple',
    model: 'Linear actions',
    introduction:
      'A straight line keeps the trend but can miss a driver easing off the brake or straightening out after a turn.',
  },
  {
    id: 'complex',
    title: 'Too complex',
    model: 'Degree-twenty actions',
    introduction:
      'A degree-twenty fit follows small fluctuations yet still leaves gaps at some recorded samples. Its many coefficients also raise the cost of sampling and simulating candidate maneuvers.',
  },
  {
    id: 'just-right',
    title: 'Just right',
    model: 'Cubic actions',
    introduction:
      'Eight coefficients give the fitted curves room to bend: four each for acceleration and curvature. Both rollouts start from the same pose and speed to isolate the effect of the fit.',
  },
];

export function cubicSlots(activeId) {
  return cubicBeats.map((scene) => ({ ...scene, active: scene.id === activeId }));
}
