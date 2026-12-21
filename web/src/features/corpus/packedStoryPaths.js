import { storyPathGeometry } from './storyPathGeometry.js';

// Production only needs the selected paths. Raster generation includes every window.
export function packStoryPaths(catalog, representatives, paths = representatives) {
  const indices = representatives.map((path) => paths.indexOf(path));
  const pathCount = paths.length;
  const metadata = new TextEncoder().encode(JSON.stringify({ catalog, indices, pathCount }));
  const packed = new Uint8Array(4 + metadata.length + pathCount * catalog.frames * 4);
  const view = new DataView(packed.buffer);
  view.setUint32(0, metadata.length, true);
  packed.set(metadata, 4);
  let offset = 4 + metadata.length;
  // Store consecutive XY differences as 16-bit integers. Gzip compresses these well.
  for (const path of paths) {
    for (let i = 0; i < path.length; i++) {
      view.setInt16(offset, path[i] - (path[i - 2] ?? 0), true);
      offset += 2;
    }
  }
  return packed;
}

export async function loadPackedStoryPaths(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw Error('Could not load the packaged paths.');
  let bytes = await response.arrayBuffer();
  const signature = new Uint8Array(bytes);
  // Servers may set Content-Encoding and let the browser decompress the asset.
  if (signature[0] === 0x1f && signature[1] === 0x8b && signature[2] === 0x08) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = await new Response(stream).arrayBuffer();
  }
  signal.throwIfAborted();
  return unpackStoryPaths(bytes);
}

export function unpackStoryPaths(bytes) {
  const view = new DataView(bytes);
  const metadataLength = view.getUint32(0, true);
  const { catalog, indices, pathCount } = JSON.parse(
    new TextDecoder().decode(new Uint8Array(view.buffer, 4, metadataLength)),
  );
  let offset = 4 + metadataLength;
  const pathLength = catalog.frames * 2;
  if (
    !indices.length ||
    indices.some((i) => i < 0 || i >= pathCount) ||
    offset + pathCount * pathLength * 2 !== view.byteLength
  ) {
    throw Error('Incomplete packaged paths.');
  }
  const paths = Array.from({ length: pathCount }, () => {
    const path = new Int16Array(pathLength);
    for (let i = 0; i < path.length; i++) {
      path[i] = view.getInt16(offset, true) + (path[i - 2] ?? 0);
      offset += 2;
    }
    return path;
  });
  return {
    catalog,
    representatives: storyPathGeometry(
      catalog,
      indices.map((i) => paths[i]),
    ),
  };
}
