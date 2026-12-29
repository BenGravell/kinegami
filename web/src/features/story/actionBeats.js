export const actionBeats = [
  {
    id: 'actions',
    title: 'What Makes a Car Drive?',
  },
  {
    id: 'representations',
    showPayload: true,
    model: 'Position Samples',
    title: 'Connect the dots',
    introduction:
      'We know where the car starts. Store four more positions and connect the five points with straight lines. The path follows the drive, but the sudden changes in direction at the joins produce high jerk.',
  },
  {
    id: 'xyPolynomial',
    degree: 5,
    showPayload: true,
    model: 'Position Polynomials',
    title: 'Fit the bend',
    introduction:
      'Use the same 32 bytes to fit two smooth curves, one for forward position and one for lateral position. With the starting position and velocity fixed, each curve needs four free coefficients. How many do we really need?',
  },
];
