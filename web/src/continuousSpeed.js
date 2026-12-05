export function speedConditioningGain(bank, speed) {
  if (!Number.isFinite(speed) || speed < 0) {
    throw new RangeError('Initial speed must be finite and nonnegative');
  }
  const { minimum_speed_mps: minimum, reference_speed_mps: reference } = bank.speed_model;
  return (reference / Math.max(minimum, speed)) ** 2;
}

export function rescaleSpeedCoefficients(bank, coefficients, fromSpeed, toSpeed) {
  const ratio = speedConditioningGain(bank, toSpeed) / speedConditioningGain(bank, fromSpeed);
  return coefficients.map((value, i) => (i < 4 ? value : value * ratio));
}

export function continuousSpeedCoefficients(bank, speed, count) {
  const gain = speedConditioningGain(bank, speed);
  const rows = bank.coefficients_by_size[count];
  if (!rows) throw new RangeError(`No dictionary fitted for ${count} candidates`);
  return rows.map((row) => [...row.slice(0, 4), ...row.slice(4).map((value) => gain * value)]);
}
