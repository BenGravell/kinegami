export const cubicBeats = [
  {
    id: 'simple',
    title: 'Too simple',
    model: 'Linear actions',
    introduction:
      'Let’s replay the same drive. With two coefficients per action, a straight line can miss the moment a driver eases off the brake or straightens out after a turn.',
  },
  {
    id: 'complex',
    title: 'Too complex',
    model: 'Degree-twenty actions',
    introduction:
      'A degree-twenty fit follows small fluctuations yet still leaves gaps at some recorded samples. Its many coefficients also raise the cost of sampling and simulating candidate maneuvers.',
  },
  {
    id: 'just-right',
    title: 'Just right',
    model: 'Action polynomials',
    introduction:
      'With the starting state known, eight coefficients take 32 bytes. Action polynomials give us two curves we can vary to explore new maneuvers.',
  },
];

export function cubicSlots(activeId) {
  return cubicBeats.map((scene) => ({ ...scene, active: scene.id === activeId }));
}
