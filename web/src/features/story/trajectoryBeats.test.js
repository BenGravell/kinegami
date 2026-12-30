import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trajectoryBeats, trajectorySlots } from './trajectoryBeats.js';

test('every trajectory page reserves the same content slots with one active scene', () => {
  for (const beat of trajectoryBeats) {
    const slots = trajectorySlots(beat.id);
    assert.deepEqual(
      slots.map(({ id }) => id),
      trajectoryBeats.map(({ id }) => id),
    );
    assert.deepEqual(
      slots.filter(({ active }) => active).map(({ id }) => id),
      [beat.id],
    );
    assert.deepEqual(
      slots.map(({ introduction, title, model }) => ({ introduction, title, model })),
      trajectoryBeats.map(({ introduction, title, model }) => ({ introduction, title, model })),
    );
  }
});
