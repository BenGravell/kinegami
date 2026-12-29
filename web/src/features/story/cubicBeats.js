export const cubicBeats = [
  {
    id: 'simple',
    title: 'Too simple',
    degree: 3,
    model: 'Cubic positions',
    introduction:
      'With the starting position and velocity fixed, a cubic leaves two free coefficients per axis. The path is smooth, but it can miss a bend. Across all five-second windows the mean error is 7.46 cm.',
  },
  {
    id: 'complex',
    title: 'Too complex',
    degree: 21,
    model: 'Degree-21 positions',
    introduction:
      'With 40 free coefficients, 20 per axis, the curves follow even the smallest changes in position. The mean error drops below a millimetre, but the rapid changes in acceleration raise jerk.',
  },
  {
    id: 'just-right',
    title: 'Just Right',
    degree: 5,
    model: 'Quintic positions',
    introduction:
      'A quintic uses eight free coefficients. It brings the mean error down to 1.38 cm with less jerk than the degree-21 fit. We can also use its six coefficients per axis to match position, velocity and acceleration at both ends.',
  },
];

export function cubicSlots(activeId) {
  return cubicBeats.map((scene) => ({ ...scene, active: scene.id === activeId }));
}
