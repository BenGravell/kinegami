import { storyPathGeometry } from './storyPathGeometry.js';

// The figure draws one random member per group. Keep a variety of choices
// without shipping the entire corpus to every visitor.
const membersPerGroup = 32;

export function packStoryPaths(catalog, groups, { full = false } = {}) {
  groups = groups.map(({ members, representative }) => {
    if (full || members.length <= membersPerGroup) return { members, representative };
    const sampled = Array.from(
      { length: membersPerGroup - 1 },
      (_, i) => members[Math.floor(((i + 0.5) * members.length) / (membersPerGroup - 1))],
    );
    if (!sampled.includes(representative)) sampled.push(representative);
    return { members: sampled, representative };
  });
  const layout = groups.map(({ members, representative }) => [
    members.length,
    members.indexOf(representative),
  ]);
  const metadata = new TextEncoder().encode(JSON.stringify({ catalog, layout }));
  const pathCount = layout.reduce((sum, [length]) => sum + length, 0);
  const packed = new Uint8Array(4 + metadata.length + pathCount * catalog.frames * 4);
  const view = new DataView(packed.buffer);
  view.setUint32(0, metadata.length, true);
  packed.set(metadata, 4);
  let offset = 4 + metadata.length;
  // Store consecutive XY differences as 16-bit integers. Gzip compresses these well.
  for (const { members } of groups) {
    for (const path of members) {
      for (let i = 0; i < path.length; i++) {
        view.setInt16(offset, path[i] - (path[i - 2] ?? 0), true);
        offset += 2;
      }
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
  const { catalog, layout } = JSON.parse(
    new TextDecoder().decode(new Uint8Array(view.buffer, 4, metadataLength)),
  );
  let offset = 4 + metadataLength;
  const pathLength = catalog.frames * 2;
  const pathCount = layout.reduce((sum, [count]) => sum + count, 0);
  if (!layout.length || offset + pathCount * pathLength * 2 !== view.byteLength) {
    throw Error('Incomplete packaged paths.');
  }
  const groups = layout.map(([count, representative]) => {
    const members = Array.from({ length: count }, () => {
      const path = new Int16Array(pathLength);
      for (let i = 0; i < path.length; i++) {
        path[i] = view.getInt16(offset, true) + (path[i - 2] ?? 0);
        offset += 2;
      }
      return path;
    });
    return { members, representative: members[representative] };
  });
  return { catalog, clusters: storyPathGeometry(catalog, groups) };
}
