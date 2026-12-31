export const trajectoryBeats = [
  {
    id: 'samples',
    model: 'Position Samples',
    title: 'Lose-Lose',
    introduction:
      'We know where the car starts. Store four more positions and connect the five points with straight lines. Approximation accuracy is poor, and the joins produce excessive jerk.',
  },
  {
    id: 'cubic',
    title: 'Too simple',
    degree: 3,
    model: 'Cubic positions',
    introduction:
      'Fit one cubic for forward position and another for lateral position. A known initial state leaves two free coefficients per axis. The path is smooth with low jerk, but can miss compound bend movements, resulting in high position error.',
  },
  {
    id: 'degree-21',
    title: 'Too complex',
    degree: 21,
    model: 'Degree-21 positions',
    introduction:
      'With 40 free coefficients, the curves follow even the smallest changes in position. The mean error drops below a millimetre, but the rapid changes in actions raise jerk.',
  },
  {
    id: 'quintic',
    title: 'Just Right',
    degree: 5,
    model: 'Quintic positions',
    introduction:
      'A quintic uses eight free coefficients, the same 8 numbers as the position samples. It brings the mean error down to 1.38 cm with less jerk than the degree-21 fit. Its six coefficients per axis can match position, velocity and acceleration at both ends.',
  },
];

export function trajectorySlots(activeId) {
  return trajectoryBeats.map((scene) => ({ ...scene, active: scene.id === activeId }));
}
