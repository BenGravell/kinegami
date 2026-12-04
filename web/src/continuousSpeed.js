export function continuousSpeedCoefficients(bank, speed, count) {
  if (!Number.isFinite(speed) || speed < 0) {
    throw new RangeError('Initial speed must be finite and nonnegative');
  }
  const rows = bank.coefficients_by_size[count];
  if (!rows) throw new RangeError(`No dictionary fitted for ${count} candidates`);
  const { minimum_speed_mps: minimum, reference_speed_mps: reference } = bank.speed_model;
  const gain = (reference / Math.max(minimum, speed)) ** 2;
  return rows.map((row) => [...row.slice(0, 4), ...row.slice(4).map((value) => gain * value)]);
}
