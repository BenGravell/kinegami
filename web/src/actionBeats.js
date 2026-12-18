import { defaultErrors, windowCount } from './trajectoryErrors.js';

export const actionBeats = [
  {
    id: 'actions',
    title: 'What Makes a Car Drive?',
    duration: 24000,
  },
  {
    id: 'representations',
    model: 'Position samples',
    title: 'Connect the dots',
    introduction:
      'Join the start and four stored positions with straight lines. Estimate the controls from the path. Why do acceleration and curvature spike at the joins?',
  },
  {
    id: 'xyPolynomial',
    model: 'Position polynomials',
    title: 'Fit the bend',
    introduction: `The known start fixes two terms per curve. Fit two quintics and estimate the controls from the path. Across ${windowCount} windows, mean error falls from ${(defaultErrors.positions * 100).toFixed(2)} cm to ${(defaultErrors.xyPolynomial * 100).toFixed(2)} cm.`,
  },
  {
    id: 'actionSamples',
    model: 'Action samples',
    title: 'Average the controls',
    introduction:
      'Each circle starts a segment. Hold its average acceleration and curvature constant until the next circle. The steps show when the controls change.',
  },
  {
    id: 'maneuver',
    model: 'Action polynomials',
    title: 'Describe the maneuver',
    introduction:
      'Fit a cubic to acceleration and another to curvature. Replay both from the known starting state. How closely does the car follow the bend?',
  },
  {
    id: 'polynomials',
    title: 'What makes a good representation?',
    introduction:
      'Position polynomials are Pareto-optimal here, yielding the lowest approximation error at every payload size. Action polynomials give us a different advantage. We can change how the driver brakes or turns and simulate where the car would go.',
    duration: 12000,
  },
];
