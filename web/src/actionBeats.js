export const actionBeats = [
  {
    id: 'samples',
    title: 'Where was the car at 3 seconds?',
    introduction:
      'We recorded its position every two seconds. Look between the middle two dots. Which way was the car pointing halfway between them?',
    duration: 7500,
  },
  {
    id: 'actions',
    title: 'What makes the car turn?',
    introduction:
      'From a starting position, heading and speed, two curves generate the whole drive. Acceleration changes speed. Curvature turns the car a little with each metre it travels.',
    duration: 14500,
  },
  {
    id: 'polynomials',
    title: 'How much do we need to store?',
    introduction:
      'For this turn, acceleration is a straight line in time and curvature is a parabola. Two coefficients describe the line and three describe the parabola. Sample the turn more often and watch the counts.',
    duration: 8500,
  },
];
