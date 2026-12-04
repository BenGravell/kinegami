import { decompress } from 'fzstd';
import { parquetReadObjects } from 'hyparquet';

class UnusableRange extends Error {
  constructor(fullResponse) {
    super('Server did not return the requested Parquet bytes');
    this.fullResponse = fullResponse;
  }
}

async function fetchParquet(url, signal, range) {
  const response = await fetch(url, { signal, headers: range ? { Range: range } : undefined });
  if (response.status === 416 && range) throw new UnusableRange();
  if (!response.ok) {
    throw new Error(`Could not load ${url.pathname} (HTTP ${response.status})`);
  }
  return response;
}

function rangedParquet(url, signal, byteLength) {
  return {
    byteLength,
    async slice(start, end = byteLength) {
      const response = await fetchParquet(url, signal, `bytes=${start}-${end - 1}`);
      // A server can ignore Range and send the full file. Reuse that response.
      if (response.status === 200) throw new UnusableRange(response);
      const contentRange = response.headers.get('Content-Range');
      const encoding = response.headers.get('Content-Encoding');
      if (
        response.status !== 206 ||
        (encoding && encoding.toLowerCase() !== 'identity') ||
        (contentRange && contentRange.toLowerCase() !== `bytes ${start}-${end - 1}/${byteLength}`)
      ) {
        await response.body?.cancel();
        throw new UnusableRange();
      }
      const bytes = await response.arrayBuffer();
      // Cross-origin servers may hide Content-Range. Check the body and the footer too.
      if (
        bytes.byteLength !== end - start ||
        (end === byteLength &&
          (bytes.byteLength < 4 ||
            new DataView(bytes).getUint32(bytes.byteLength - 4, true) !== 0x31524150))
      ) {
        throw new UnusableRange();
      }
      return bytes;
    },
  };
}

export async function readParquetSelection(file, indices, columns) {
  const rowStart = indices[0];
  const records = await parquetReadObjects({
    file,
    columns,
    compressors: { ZSTD: (bytes) => decompress(bytes) },
    rowStart,
    rowEnd: indices.at(-1) + 1,
  });
  return indices.map((index) => records[index - rowStart]);
}

export async function readColumnarRows(url, indices, signal, columns, byteLength) {
  let records;
  let response;
  if (Number.isSafeInteger(byteLength) && byteLength >= 8) {
    try {
      records = await readParquetSelection(
        rangedParquet(url, signal, byteLength),
        indices,
        columns,
      );
    } catch (error) {
      if (!(error instanceof UnusableRange)) throw error;
      response = error.fullResponse;
    }
  }
  if (records === undefined) {
    // The decoded body gives us the real file size, independent of HTTP compression.
    response ??= await fetchParquet(url, signal);
    if (response.status !== 200) {
      throw new Error(
        `Expected a complete Parquet file at ${url.pathname} (HTTP ${response.status})`,
      );
    }
    const file = await response.arrayBuffer();
    if (file.byteLength < 8) throw new Error(`Incomplete Parquet file at ${url.pathname}`);
    records = await readParquetSelection(file, indices, columns);
  }
  signal.throwIfAborted();
  return records;
}

export async function loadColumnarCatalog(base, signal) {
  const [row] = await readColumnarRows(new URL('catalog.parquet', base), [0], signal);
  return parseCatalog(row);
}

export function parseCatalog(row) {
  // Parquet int64 fields can be returned as BigInt.
  const catalog = JSON.parse(
    JSON.stringify(row, (_, value) => (typeof value === 'bigint' ? Number(value) : value)),
  );
  if (
    catalog.version !== 2 ||
    !Array.isArray(catalog.groups) ||
    !Array.isArray(catalog.footprint)
  ) {
    throw Error('Invalid columnar corpus catalog');
  }
  catalog.groups = Object.fromEntries(catalog.groups.map((group) => [group.cluster, group]));
  return catalog;
}
