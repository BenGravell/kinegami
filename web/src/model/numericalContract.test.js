import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { continuousSpeedCoefficients } from './continuousSpeed.js';
import { rolloutActions, rolloutCoefficients } from './rollout.js';

const cases = JSON.parse(
  readFileSync(new URL('../../../tests/numerical_contract_cases.json', import.meta.url)),
);
function close(actual, expected) {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, i) => {
    if (Array.isArray(value)) close(value, expected[i]);
    else assert.ok(Math.abs(value - expected[i]) <= 1e-12 * Math.max(1, Math.abs(expected[i])));
  });
}

test('shared rollout examples, including decoder layout', () => {
  for (const example of cases.rollouts) {
    close(rolloutActions(example.actions, example.speed, example.rate), example.path);
    const bank = {
      frames: example.actions.length,
      sample_rate_hz: example.rate,
      decoder: { offset: example.actions, modes: [example.actions.flat().map(() => 0)] },
    };
    close(rolloutCoefficients(bank, [1], example.speed).points, example.path);
  }
});

test('shared speed conditioning examples', () => {
  for (const example of cases.conditioning.cases) {
    close(
      continuousSpeedCoefficients(cases.conditioning.bank, example.speed, 1)[0],
      example.expected,
    );
  }
});

test('decoder applies time-major modes and offset before rollout', () => {
  const bank = {
    frames: 3,
    sample_rate_hz: 1,
    decoder: {
      offset: [
        [1, 0],
        [0, 0],
        [0, 0],
      ],
      modes: [[1, 0, -1, 0, 0, 0]],
    },
  };
  close(
    rolloutCoefficients(bank, [2], 0).points,
    rolloutActions(
      [
        [3, 0],
        [-2, 0],
        [0, 0],
      ],
      0,
      1,
    ),
  );
});
