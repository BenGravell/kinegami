import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionBundleFiles } from './actionBundle.js';

const bank = JSON.parse(
  readFileSync(new URL('../../../../data/models/continuous-speed-bank.json', import.meta.url)),
);

test('download separates dictionaries, schema and diagnostics without losing data', () => {
  const files = actionBundleFiles(bank);
  const schema = JSON.parse(files['schema.json']);
  const metadata = JSON.parse(files['metadata.json']);
  const dictionaries = Object.fromEntries(
    bank.levels.map((size) => [String(size), JSON.parse(files[`dictionary-${size}.json`])]),
  );
  assert.deepEqual(
    { ...metadata, ...schema, coefficients_by_size: dictionaries },
    JSON.parse(JSON.stringify(bank)),
  );
  assert.equal(Object.keys(files).length, bank.levels.length + 2);
});
