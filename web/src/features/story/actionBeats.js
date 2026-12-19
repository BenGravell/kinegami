export const actionBeats = [
  {
    id: 'actions',
    title: 'What Makes a Car Drive?',
    duration: 15000,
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
    introduction:
      'Fit quintic polynomials to the recorded trajectory, anchored at the known start. Position error drops substantially.',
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
    title: 'What Makes a Good Representation?',
    introduction:
      'Position polynomials give the lowest position error at every payload size we tested. Differentiating the fitted path also gives us acceleration and curvature. Action polynomials let us vary them independently. We can brake harder by changing just the acceleration coefficients while preserving the same curvature profile.',
    duration: 12000,
  },
];
