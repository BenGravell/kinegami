export const actionBeats = [
  {
    id: 'actions',
    title: 'What makes a car drive?',
    duration: 24000,
  },
  {
    id: 'representations',
    title: 'Two ways to describe a drive',
    introduction:
      'Follow the same five-second drive as in Finding Lagom. The dashed line joins XY positions sampled every 2.5 seconds. The solid line starts from the car’s initial state and follows cubic polynomials for acceleration and curvature. The vertical axis is enlarged to show the bend.',
    duration: 15000,
  },
  {
    id: 'polynomials',
    title: 'How much do we need to store?',
    introduction:
      'Each square represents one 32-bit float (4 bytes). On this five-second drive, XY samples win through 40 bytes. From 48 to 328 bytes, polynomial actions give less error at every size shown, including the cost of the starting state. How many coefficients are enough?',
    duration: 12000,
  },
];
