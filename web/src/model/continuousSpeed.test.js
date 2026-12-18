import assert from 'node:assert/strict';
import test from 'node:test';
import { continuousSpeedCoefficients, rescaleSpeedCoefficients } from './continuousSpeed.js';

test('switches between independently fitted batch sizes', () => {
  const first = [1, 0, 0, 0, 1, 0, 0, 0];
  const second = [2, 0, 0, 0, 2, 0, 0, 0];
  const third = [3, 0, 0, 0, -2, 0, 0, 0];
  const bank = {
    coefficients_by_size: { 1: [first], 2: [second, third] },
    speed_model: { reference_speed_mps: 8, minimum_speed_mps: 1 },
  };
  assert.deepEqual(continuousSpeedCoefficients(bank, 8, 1), [first]);
  assert.deepEqual(continuousSpeedCoefficients(bank, 8, 2), [second, third]);
  assert.throws(() => continuousSpeedCoefficients(bank, 8, 3), RangeError);
});

test('rescaling a conditioned action matches direct dictionary conditioning', () => {
  const bank = {
    coefficients_by_size: { 1: [[1, -2, 3, 4, 8, -4, 2, -1]] },
    speed_model: { reference_speed_mps: 8, minimum_speed_mps: 1 },
  };
  const [atReference] = continuousSpeedCoefficients(bank, 12, 1);
  for (const speed of [0, 1, 5, 12, 20]) {
    const [expected] = continuousSpeedCoefficients(bank, speed, 1);
    const actual = rescaleSpeedCoefficients(bank, atReference, 12, speed);
    actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-10));
  }
});

test('inverse-square conditioning scales curvature and floors the effective speed', () => {
  const row = [1, 2, 3, 4, 8, -4, 2, -1];
  const bank = {
    coefficients_by_size: { 1: [row] },
    speed_model: { reference_speed_mps: 8, minimum_speed_mps: 1 },
  };
  assert.deepEqual(continuousSpeedCoefficients(bank, 8, 1), [row]);
  assert.deepEqual(continuousSpeedCoefficients(bank, 16, 1), [[1, 2, 3, 4, 2, -1, 0.5, -0.25]]);
  assert.deepEqual(
    continuousSpeedCoefficients(bank, 0, 1),
    continuousSpeedCoefficients(bank, 1, 1),
  );
});
import { readFileSync } from 'node:fs';

test('corpus-derived cap bounds decoded curvature and rescaling agrees', () => {
  const bank = JSON.parse(
    readFileSync(new URL('../../../data/models/continuous-speed-bank.json', import.meta.url)),
  );
  const limit = bank.speed_model.curvature_limit_per_m;
  for (const speed of [0, 1, 3, 10, 20]) {
    const rows = continuousSpeedCoefficients(bank, speed, 32);
    for (const row of rows) {
      const bound =
        bank.decoder.scale[1] * row.slice(4).reduce((sum, value) => sum + Math.abs(value), 0);
      assert.ok(bound <= limit + 1e-12);
      for (let t = 0; t < bank.frames; t++) {
        const curvature = row.reduce(
          (sum, value, i) => sum + value * bank.decoder.modes[i][2 * t + 1],
          0,
        );
        assert.ok(Math.abs(curvature) <= limit + 1e-12);
      }
    }
    const reference = continuousSpeedCoefficients(bank, 10, 32);
    rows.forEach((row, i) => {
      const rescaled = rescaleSpeedCoefficients(bank, reference[i], 10, speed);
      row.forEach((value, j) => assert.ok(Math.abs(value - rescaled[j]) < 1e-9));
    });
  }
});
