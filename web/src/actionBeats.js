export const actionBeats = [
  {
    id: 'representations',
    title: 'Connect the dots',
    introduction:
      'Where was the car during these five seconds? Keep four positions and join them with straight lines. Scrub through the bend to see where the car slips away from our estimate. The vertical scale exaggerates the bend.',
    duration: 12000,
  },
  {
    id: 'splines',
    title: 'Bend the lines',
    introduction:
      'Keep the same four dots. Fit a smooth curve through each coordinate over time. On this drive, cubic splines cut the average error from 9.76 cm to 4.08 cm without storing another number.',
    duration: 12000,
  },
  {
    id: 'actions',
    title: 'What makes a car drive?',
    duration: 24000,
  },
  {
    id: 'maneuver',
    title: 'Describe the maneuver',
    introduction:
      'Fit one cubic polynomial to acceleration and another to curvature. Eight numbers now describe how the driver moves through the bend. What if they steered a little more? Change the constant term of the curvature polynomial to try a different path.',
    duration: 15000,
  },
  {
    id: 'polynomials',
    title: 'What makes a good representation?',
    introduction:
      'At 48 bytes, XY splines remember this drive best. But how do we imagine a drive we’ve never seen? With actions, we can vary how the driver brakes or turns, then simulate each choice from the same starting state. How many coefficients do we need?',
    duration: 12000,
  },
];
