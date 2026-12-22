export const actionBeats = [
  {
    id: 'actions',
    title: 'What Makes a Car Drive?',
    duration: 15000,
  },
  {
    id: 'representations',
    model: 'Position Samples',
    title: 'Connect the dots',
    introduction:
      'The simplest representation is to connect position samples with straight lines. Actions can be inferred from the position sequence using differential flatness of the kinematics. Notice how much position error and jerk we incur, especially due to the action spikes at the joins. Can we do better with xy positions?',
  },
  {
    id: 'xyPolynomial',
    model: 'Position Polynomials',
    title: 'Fit the bend',
    introduction:
      'A naturally smooth representation is to fit polynomials to the recorded trajectory, anchored at the known start. Notice that position error and jerk drop substantially for the same payload size. But what if we want to directly edit the actions?',
  },
  {
    id: 'actionSamples',
    model: 'Action Samples',
    title: 'Average the controls',
    introduction:
      'We can apply sample-and-hold to the actions instead of the xy positions. This gives us direct expression of the actions, but position error suffers and jerk is high due to the step changes in the actions. What if we combined polynomials and an action space representation?',
  },
  {
    id: 'maneuver',
    model: 'Action Polynomials',
    title: 'Describe the maneuver',
    introduction:
      'Fit a polynomial to acceleration and another to curvature. Rollout the kinematics from the known starting state. We now achieved low position error, very low jerk, and direct expression of actions. So far we held the payload size constant at 32 bytes - but is that the best choice?',
  },
  {
    id: 'polynomials',
    title: 'What Makes a Good Representation?',
    introduction:
      'Position polynomials give the lowest position error at every payload size we tested. Action polynomials give the lowest jerk. Polynomial representations were uniformly better on both metrics than their sample counterparts, both in position and action space. Action polynomials seem the best all-around choice. But we still need to choose the payload size!',
    duration: 12000,
  },
];
