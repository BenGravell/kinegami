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
      "A degree-twenty polynomial follows even tiny fluctuations in the recorded actions. Each quick change in braking or cornering increases jerk. A gut check tells us that we probably don't need 42 numbers to represent 5 seconds of driving.",
  },
  {
    id: 'just-right',
    title: 'Just Right',
    model: 'Cubic actions',
    introduction:
      'Cubic actions strike a balance between fidelity and simplicity. They stay close to the recorded path, produce smooth motion, and keep the representation compact.',
  },
];

export function cubicSlots(activeId) {
  return cubicBeats.map((scene) => ({ ...scene, active: scene.id === activeId }));
}
