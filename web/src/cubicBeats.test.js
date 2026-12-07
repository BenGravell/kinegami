import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cubicBeats, cubicSlots } from './cubicBeats.js';

test('every cubic page reserves the same content slots with one active scene', () => {
  for (const beat of cubicBeats) {
    const slots = cubicSlots(beat.id);
    assert.deepEqual(
      slots.map(({ id }) => id),
      cubicBeats.map(({ id }) => id),
    );
    assert.deepEqual(
      slots.filter(({ active }) => active).map(({ id }) => id),
      [beat.id],
    );
    assert.deepEqual(
      slots.map(({ introduction, title, model }) => ({ introduction, title, model })),
      cubicBeats.map(({ introduction, title, model }) => ({ introduction, title, model })),
    );
  }
});
