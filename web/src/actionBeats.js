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
      'Fit a cubic to each coordinate. We aligned the x-axis with the car’s starting heading, so the y curve must start with zero slope. With that constraint, mean error drops from 9.76 cm for four positions to 8.70 cm.',
    duration: 12000,
  },
  {
    id: 'actions',
    title: 'What makes a car drive?',
    duration: 24000,
  },
  {
    id: 'actionSamples',
    title: 'Average the controls',
    introduction:
      'Split the drive into four segments. Each circle marks the start of a segment. Replay it with the average acceleration and curvature for that segment, holding both constant until the next one.',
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
