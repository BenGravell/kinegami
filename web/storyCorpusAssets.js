import { open } from 'node:fs/promises';
import { URL, fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { parseCatalog, readParquetSelection } from './src/columnarCorpus.js';
import { packStoryPaths } from './src/packedStoryPaths.js';
import { fittingWindowCatalog, samplePathGroups } from './src/storyPathSample.js';
import { HULL_RADIUS_METRES } from './src/concaveHull.js';

const moduleId = 'virtual:story-corpus';

async function readRows(directory, name, indices, columns) {
  const handle = await open(new URL(name, directory));
  try {
    const { size: byteLength } = await handle.stat();
    return await readParquetSelection(
      {
        byteLength,
        async slice(start, end = byteLength) {
          const bytes = new ArrayBuffer(end - start);
          const { bytesRead } = await handle.read(
            new Uint8Array(bytes),
            0,
            bytes.byteLength,
            start,
          );
          if (bytesRead !== bytes.byteLength) throw Error(`Incomplete corpus file: ${name}`);
          return bytes;
        },
      },
      indices,
      columns,
    );
  } finally {
    await handle.close();
  }
}

export function storyCorpusAssets(directory) {
  let pathsAsset;
  return {
    name: 'story-corpus-assets',
    resolveId(id) {
      if (id === moduleId) return '\0' + id;
    },
    async buildStart() {
      pathsAsset = undefined;
      if (!directory) return;
      this.addWatchFile(fileURLToPath(new URL('catalog.parquet', directory)));
      const [row] = await readRows(directory, 'catalog.parquet', [0]);
      const source = parseCatalog(row);
      const readGroup = (key, indices, columns) => {
        const name = `group-${key}.parquet`;
        this.addWatchFile(fileURLToPath(new URL(name, directory)));
        return readRows(directory, name, indices, columns);
      };
      const groups = await samplePathGroups(source, (key, indices) =>
        readGroup(key, indices, ['positions_q', 'actions']),
      );

      const { count, frames, sampleRate, timeStart, positionScale, bounds, footprint } = source;
      const catalog = fittingWindowCatalog(
        {
          count,
          frames: Math.round(5 * sampleRate) + 1,
          sampleRate,
          timeStart: 0,
          positionScale,
          bounds,
          footprint,
        },
        groups,
        HULL_RADIUS_METRES,
      );
      if (groups.length) {
        pathsAsset = this.emitFile({
          type: 'asset',
          name: 'story-paths.bin.gz',
          source: gzipSync(
            packStoryPaths(catalog, groups, { full: process.env.STORY_RASTER === '1' }),
          ),
        });
      }
    },
    load(id) {
      if (id === '\0' + moduleId) {
        const fileUrl = (asset) => (asset ? `import.meta.ROLLUP_FILE_URL_${asset}` : 'null');
        return `export const pathsUrl = ${fileUrl(pathsAsset)};`;
      }
    },
  };
}
