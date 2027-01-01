import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dictionary, duration, sampleRate } from 'journey/motion';
import exported from './terminalStates.json' with { type: 'json' };

test('Journey uses the story’s learned terminal states and five-second horizon', () => {
  assert.deepEqual(dictionary, exported);
  assert.equal(duration, 5);
  assert.equal(sampleRate, 10);
});
