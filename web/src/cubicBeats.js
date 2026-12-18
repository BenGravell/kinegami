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
      'A degree-twenty fit follows even tiny fluctuations in the recorded actions. Each quick change in braking or cornering increases jerk, the rate at which acceleration changes.',
  },
  {
    id: 'just-right',
    title: 'Just right',
    model: 'Action polynomials',
    introduction:
      'The cubic fit stays close to the recorded path. It produces less jerk than the degree-twenty fit in 97.5% of 482,970 five-second windows. Its eight coefficients take 32 bytes.',
  },
];

export function cubicSlots(activeId) {
  return cubicBeats.map((scene) => ({ ...scene, active: scene.id === activeId }));
}
