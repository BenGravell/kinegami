export const actionBeats = [
  {
    id: 'representations',
    title: 'Connect the dots',
    introduction:
      'Where was the car during these five seconds? Keep four positions and join them with straight lines. Scrub through the bend to see where the car slips away from our estimate. The vertical scale exaggerates the bend.',
    duration: 12000,
  },
  {
    id: 'xyPolynomial',
    title: 'Fit the bend',
    introduction:
      'What else could we store in eight numbers? Fit one cubic polynomial to x and another to y across all 51 frames. Four coefficients per curve bring the mean error down from 9.76 cm to 3.49 cm.',
    duration: 12000,
  },
  {
    id: 'actions',
    title: 'What makes a car drive?',
    duration: 24000,
  },
  {
    id: 'actionSamples',
    title: 'Sample the controls',
    introduction:
      'Keep acceleration and curvature at four moments, marked by circles. Interpolate between those samples and replay the drive from the same position, heading and speed. Watch how the gap grows through the bend.',
    duration: 15000,
  },
  {
    id: 'maneuver',
    title: 'Describe the maneuver',
    introduction:
      'Fit one cubic polynomial to acceleration and another to curvature. Start from the car’s recorded position, heading and speed, then replay those fitted actions. How closely does the car follow the bend?',
    duration: 15000,
  },
  {
    id: 'polynomials',
    title: 'What makes a good representation?',
    introduction:
      'With eight coefficients, cubic actions fit this drive best. At 48 bytes, XY curves can use twelve coefficients because they need no starting state. They now fit best. But what if we want to imagine a new drive? With actions, we can change how the driver brakes or turns and simulate the result.',
    duration: 12000,
  },
];
