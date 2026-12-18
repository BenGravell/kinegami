import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadColumnarCatalog, readColumnarRows } from './columnarCorpus.js';

const base = new URL('https://example.test/kinegami/');
const url = new URL('catalog.parquet', base);
const bytes = await readFile(new URL('../../../../data/corpus/catalog.parquet', import.meta.url));
const readRows = (byteLength) =>
  readColumnarRows(url, [0], new AbortController().signal, ['version'], byteLength);
const assertCatalogRow = ([row]) => assert.equal(Number(row.version), 2);

test('reads the decoded catalog in a single GET even when the size header is compressed', async (t) => {
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    () =>
      new Response(bytes, {
        headers: { 'Content-Encoding': 'gzip', 'Content-Length': String(bytes.length - 100) },
      }),
  );
  const catalog = await loadColumnarCatalog(base, new AbortController().signal);
  assert.equal(catalog.version, 2);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0].arguments[1].method, undefined);
  assert.equal(fetch.mock.calls[0].arguments[1].headers, undefined);
});

test('keeps valid range reads when a cross-origin server hides Content-Range', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', (_, { headers }) => {
    const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range);
    return new Response(bytes.subarray(Number(start), Number(end) + 1), { status: 206 });
  });
  assertCatalogRow(await readRows(bytes.length));
  assert.ok(fetch.mock.callCount() > 0);
});

test('reuses a complete response from a server that ignores Range', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => new Response(bytes));
  assertCatalogRow(await readRows(bytes.length - 100));
  assert.equal(fetch.mock.callCount(), 1);
  assert.ok(fetch.mock.calls[0].arguments[1].headers.Range);
});

test('recovers from unusable partial responses with one whole-file GET', async (t) => {
  const staleSize = bytes.length - 100;
  const partialResponses = [
    new Response(bytes.subarray(0, staleSize), {
      status: 206,
      headers: { 'Content-Range': `bytes 0-${staleSize - 1}/${bytes.length}` },
    }),
    new Response(bytes.subarray(0, staleSize), { status: 206 }),
    new Response(bytes.subarray(0, 1), { status: 206 }),
    new Response(bytes.subarray(0, staleSize), {
      status: 206,
      headers: { 'Content-Encoding': 'gzip' },
    }),
    new Response(null, { status: 416 }),
  ];
  for (const partial of partialResponses) {
    const fetch = t.mock.method(globalThis, 'fetch', (_, { headers }) =>
      headers?.Range ? partial : new Response(bytes),
    );
    assertCatalogRow(await readRows(staleSize));
    assert.equal(fetch.mock.callCount(), 2);
    assert.equal(fetch.mock.calls[1].arguments[1].headers, undefined);
    fetch.mock.restore();
  }
});

test('reports HTTP errors without retrying a missing file', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => new Response(null, { status: 404 }));
  await assert.rejects(readRows(bytes.length), /catalog\.parquet.*HTTP 404/);
  assert.equal(fetch.mock.callCount(), 1);
});
