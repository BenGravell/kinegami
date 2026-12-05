export function speedConditioningGain(bank, speed) {
  if (!Number.isFinite(speed) || speed < 0) {
    throw new RangeError('Initial speed must be finite and nonnegative');
  }
  const { minimum_speed_mps: minimum, reference_speed_mps: reference } = bank.speed_model;
  return (reference / Math.max(minimum, speed)) ** 2;
}

// The absolute value of every Legendre polynomial is at most one on [-1, 1].
function curvatureBound(bank, coefficients) {
  return (
    bank.decoder.scale[1] * coefficients.slice(4).reduce((sum, value) => sum + Math.abs(value), 0)
  );
}

function conditionRow(bank, row, speed) {
  let gain = speedConditioningGain(bank, speed);
  const limit = bank.speed_model.curvature_limit_per_m;
  if (limit !== undefined) {
    const ratio = (gain * curvatureBound(bank, row)) / limit;
    gain /= (1 + ratio ** 4) ** 0.25;
  }
  return row.map((value, i) => (i < 4 ? value : value * gain));
}

export function rescaleSpeedCoefficients(bank, coefficients, fromSpeed, toSpeed) {
  const gain = speedConditioningGain(bank, fromSpeed);
  const limit = bank.speed_model.curvature_limit_per_m;
  let inverse = 1 / gain;
  if (limit !== undefined) {
    const ratio = curvatureBound(bank, coefficients) / limit;
    inverse /= Math.max(Number.EPSILON, 1 - ratio ** 4) ** 0.25;
  }
  const reference = coefficients.map((value, i) => (i < 4 ? value : value * inverse));
  return conditionRow(bank, reference, toSpeed);
}

export function continuousSpeedCoefficients(bank, speed, count) {
  const rows = bank.coefficients_by_size[count];
  if (!rows) throw new RangeError(`No dictionary fitted for ${count} candidates`);
  return rows.map((row) => conditionRow(bank, row, speed));
}
