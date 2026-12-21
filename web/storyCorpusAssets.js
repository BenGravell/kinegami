import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { URL, fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { parseCatalog, readParquetSelection } from './src/features/corpus/columnarCorpus.js';
import { packStoryPaths } from './src/features/corpus/packedStoryPaths.js';
import { fittingWindowCatalog, sampleWindows } from './src/features/corpus/storyPathSample.js';
import { selectRepresentatives } from './src/features/corpus/selectRepresentatives.js';
import { HULL_RADIUS_METRES } from './src/math/concaveHull.js';

const moduleId = 'virtual:story-corpus';
const cacheDirectory = new URL('../.tools/story-corpus', import.meta.url);
const digestLength = 32;

const digest = (bytes) => createHash('sha256').update(bytes).digest();

async function cacheKey(files, full, catalogBytes) {
  const hash = createHash('sha256');
  hash.update(JSON.stringify([full, process.platform, process.arch, process.versions]));
  hash.update(digest(catalogBytes));
  for (const file of files) {
    const fileHash = createHash('sha256');
    for await (const chunk of createReadStream(file)) fileHash.update(chunk);
    hash.update(fileHash.digest());
  }
  return hash.digest('hex');
}

async function readCachedAsset(file) {
  const entry = await readFile(file).catch(() => null);
  if (!entry || entry.length <= digestLength) return null;
  const asset = entry.subarray(digestLength);
  return digest(asset).equals(entry.subarray(0, digestLength)) ? asset : null;
}

async function writeCachedAsset(file, asset) {
  await mkdir(cacheDirectory, { recursive: true });
  const temporary = new URL(`${randomUUID()}.tmp`, cacheDirectory);
  try {
    await writeFile(temporary, Buffer.concat([digest(asset), asset]));
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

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
  let config;
  return {
    name: 'story-corpus-assets',
    configResolved(resolved) {
      config = resolved;
    },
    resolveId(id) {
      if (id === moduleId) return '\0' + id;
    },
    async buildStart() {
      pathsAsset = undefined;
      if (!directory) return;
      const catalogFile = fileURLToPath(new URL('catalog.parquet', directory));
      this.addWatchFile(catalogFile);
      const catalogBytes = await readFile(catalogFile);
      const [row] = await readParquetSelection(Uint8Array.from(catalogBytes).buffer, [0]);
      const source = parseCatalog(row);
      const groupFiles = Object.keys(source.groups)
        .filter((key) => source.groups[key].count > 0)
        .map((key) => fileURLToPath(new URL(`group-${key}.parquet`, directory)));
      for (const file of groupFiles) this.addWatchFile(file);

      const full = process.env.STORY_RASTER === '1';
      // Vite's bundled config tracks the generator's transitive local imports.
      const configFiles = config.configFileDependencies;
      const inputs = [
        ...configFiles.toSorted(),
        fileURLToPath(new URL('package-lock.json', import.meta.url)),
        ...groupFiles,
      ];
      const cacheable =
        !config.build.watch && (config.configLoader ?? 'bundle') === 'bundle' && configFiles.length;
      const key = cacheable ? await cacheKey(inputs, full, catalogBytes) : null;
      const cacheFile = key && new URL(`${key}.bin`, cacheDirectory);
      const cachedAsset = cacheFile && (await readCachedAsset(cacheFile));
      if (cachedAsset) {
        config.logger.info('Reusing cached story paths');
        pathsAsset = this.emitFile({
          type: 'asset',
          name: 'story-paths.bin.gz',
          source: cachedAsset,
        });
        return;
      }

      const windows = await sampleWindows(source, (key, indices) =>
        readRows(directory, `group-${key}.parquet`, indices, ['positions_q', 'actions']),
      );

      const { count, sampleRate, positionScale, bounds, footprint } = source;
      // This S-bend gives the opening windows that finish on both sides of their heading.
      const [example] =
        source.groups[3]?.count > 83
          ? await readRows(directory, 'group-3.parquet', [83], ['positions_q'])
          : [];
      const catalog = fittingWindowCatalog(
        {
          exampleDrive: example && Array.from(example.positions_q),
          count,
          frames: Math.round(5 * sampleRate) + 1,
          sampleRate,
          timeStart: 0,
          positionScale,
          bounds,
          footprint,
        },
        windows,
        HULL_RADIUS_METRES,
      );
      if (windows.length) {
        const representatives = selectRepresentatives(windows, catalog);
        const asset = gzipSync(
          packStoryPaths(catalog, representatives, full ? windows : undefined),
        );
        pathsAsset = this.emitFile({ type: 'asset', name: 'story-paths.bin.gz', source: asset });
        if (cacheFile) {
          try {
            const currentKey = await cacheKey(inputs, full, await readFile(catalogFile));
            if (currentKey === key) await writeCachedAsset(cacheFile, asset);
          } catch (error) {
            config.logger.warn(`Could not cache story paths: ${error.message}`);
          }
        }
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
