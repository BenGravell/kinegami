import { loadColumnarCatalog, readColumnarRows } from './columnarCorpus.js';
import { samplePathGroups } from './storyPathSample.js';

const base = new URL(
  import.meta.env.VITE_CORPUS_BASE_URL || import.meta.env.BASE_URL,
  document.baseURI,
);

export function loadCorpus(signal) {
  return loadColumnarCatalog(base, signal);
}

export function loadClusterPaths(catalog, signal) {
  return samplePathGroups(catalog, (key, indices, byteLength) =>
    readColumnarRows(
      new URL(`group-${key}.parquet`, base),
      indices,
      signal,
      ['positions_q', 'actions'],
      byteLength,
    ),
  );
}
