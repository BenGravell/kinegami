export const trajectoryBeats = [
  {
    id: 'samples',
    showPayload: true,
    model: 'Position Samples',
    title: 'Lose-Lose',
    introduction:
      'We know where the car starts. Store four more positions and connect the five points with straight lines. The joins produce spikes in acceleration and curvature. The carets mark spikes beyond the chart limits.',
  },
  {
    id: 'cubic',
    title: 'Too simple',
    degree: 3,
    model: 'Cubic positions',
    introduction:
      'Fit one cubic for forward position and another for lateral position. Fixing the starting position and velocity leaves two free coefficients per axis. The path is smooth, but it can miss a bend. The mean error is 7.46 cm.',
  },
  {
    id: 'degree-21',
    title: 'Too complex',
    degree: 21,
    model: 'Degree-21 positions',
    introduction:
      'With 40 free coefficients, 20 per axis, the curves follow even the smallest changes in position. The mean error drops below a millimetre, but the rapid changes in acceleration raise jerk.',
  },
  {
    id: 'quintic',
    title: 'Just Right',
    degree: 5,
    model: 'Quintic positions',
    introduction:
      'A quintic uses eight free coefficients, the same 32 bytes as the position samples. It brings the mean error down to 1.38 cm with less jerk than the degree-21 fit. Its six coefficients per axis can match position, velocity and acceleration at both ends.',
  },
];

export function trajectorySlots(activeId) {
  return trajectoryBeats.map((scene) => ({ ...scene, active: scene.id === activeId }));
}
