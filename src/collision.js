export function segmentSphereHitTime(start, end, center, radius) {
  const dx = end.x - start.x, dy = end.y - start.y, dz = end.z - start.z;
  const ox = start.x - center.x, oy = start.y - center.y, oz = start.z - center.z;
  const c = ox * ox + oy * oy + oz * oz - radius * radius;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy + dz * dz;
  if (a === 0) return null;
  const b = ox * dx + oy * dy + oz * dz;
  const discriminant = b * b - a * c;
  if (discriminant < 0) return null;
  const time = (-b - Math.sqrt(discriminant)) / a;
  return time >= 0 && time <= 1 ? time : null;
}

// A fighter's body is three stacked spheres (hips/chest/head) so hits follow the model, not one point
export const FIGHTER_HURT_RADIUS = 0.5;
export const FIGHTER_HURT_HEIGHTS = [0.4, 0.85, 1.3];

const hurtCenter = { x: 0, y: 0, z: 0 };

// `scale` must match the rendered fighter's scale so the hurtbox sits on the visible body
export function segmentHitsFighterHurtbox(start, end, fighter, radius, scale = 1) {
  let earliest = null;
  for (const height of FIGHTER_HURT_HEIGHTS) {
    hurtCenter.x = fighter.x;
    hurtCenter.y = fighter.y + height * scale;
    hurtCenter.z = fighter.z;
    const time = segmentSphereHitTime(start, end, hurtCenter, radius + FIGHTER_HURT_RADIUS * scale);
    if (time !== null && (earliest === null || time < earliest)) earliest = time;
  }
  return earliest;
}

export function pointInFighterHurtbox(point, fighter, radius, scale = 1) {
  const reach = radius + FIGHTER_HURT_RADIUS * scale;
  for (const height of FIGHTER_HURT_HEIGHTS) {
    const dx = point.x - fighter.x;
    const dy = point.y - (fighter.y + height * scale);
    const dz = point.z - fighter.z;
    if (dx * dx + dy * dy + dz * dz <= reach * reach) return true;
  }
  return false;
}

export function segmentHitsSphere(start, end, center, radius) {
  return segmentSphereHitTime(start, end, center, radius) !== null;
}

export function segmentCrossesGate(start, end, center, normal, radius) {
  const startSide = (start.x - center.x) * normal.x + (start.y - center.y) * normal.y + (start.z - center.z) * normal.z;
  const endSide = (end.x - center.x) * normal.x + (end.y - center.y) * normal.y + (end.z - center.z) * normal.z;
  if ((startSide < 0 && endSide < 0) || (startSide > 0 && endSide > 0) || startSide === endSide) return false;
  const t = startSide / (startSide - endSide);
  const x = start.x + (end.x - start.x) * t - center.x;
  const y = start.y + (end.y - start.y) * t - center.y;
  const z = start.z + (end.z - start.z) * t - center.z;
  return x * x + y * y + z * z <= radius * radius;
}
