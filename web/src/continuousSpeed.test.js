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
