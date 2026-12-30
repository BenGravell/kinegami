export const sirenRange = 100;
export const sirenHalfAngle = Math.PI / 3;

export function inSirenSector(ego, actor) {
  const dx = actor.x - ego.x;
  const dy = actor.y - ego.y;
  const distance = Math.hypot(dx, dy);
  const forward = dx * Math.cos(ego.heading) + dy * Math.sin(ego.heading);
  return forward > 0 && distance <= sirenRange && forward >= distance * Math.cos(sirenHalfAngle);
}
