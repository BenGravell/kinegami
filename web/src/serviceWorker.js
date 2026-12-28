// Vite supplies the exact production filenames, including the worker bundles.
// Scope the caches to this project even when several Pages sites share an origin.
const root = self.registration.scope;
const assets = new Set(self.build.assets.map((file) => new URL(file, root).href));
const prefix = 'kinegami:' + root;
const files = prefix + ':assets';
const scenery = prefix + ':scenery';
const tileLimit = 96;

function cacheName(url) {
  return /\/\d+-\d+-[^/]+\.(vec|webp)$/.test(url) ? scenery : files;
}

// Cache.keys() is in insertion order. Serialize trimming so concurrent downloads
// cannot evict the same batch repeatedly or leave the cache over its limit.
let trimming = Promise.resolve();
async function save(cache, url, response) {
  await cache.put(url, response);
  if (cacheName(url) !== scenery) return;
  trimming = trimming
    .catch(() => {})
    .then(async () => {
      const keys = await cache.keys();
      for (const key of keys.slice(0, Math.max(0, keys.length - tileLimit)))
        await cache.delete(key);
    });
  await trimming;
}

async function asset(request, event) {
  const { url } = request;
  const cache = await caches.open(cacheName(url)).catch(() => null);
  const hit = await cache?.match(url).catch(() => null);
  if (hit) return hit;
  const response = await fetch(request);
  if (
    cache &&
    response.status === 200 &&
    !response.redirected &&
    !response.headers.get('content-type')?.includes('text/html')
  ) {
    // Quota errors must never prevent the original response reaching the page.
    event.waitUntil(save(cache, url, response.clone()).catch(() => {}));
  }
  return response;
}

// Let existing tabs finish with their build before retiring obsolete files.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of [files, scenery]) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        await Promise.all(
          keys.filter((key) => !assets.has(key.url)).map((key) => cache.delete(key)),
        );
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  if (assets.has(request.url)) {
    event.respondWith(asset(request, event));
    return;
  }
  if (request.mode !== 'navigate') return;
  const url = new URL(request.url);
  url.search = url.hash = '';
  if (url.href !== root && url.href !== root + 'index.html') return;
  event.respondWith(
    fetch(request, { cache: 'no-cache' }).catch(
      () =>
        new Response(self.build.html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
    ),
  );
});

// First-visit requests can finish before clients.claim(). Copy only those
// already requested by the page, using the browser's HTTP cache when available.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'cache-loaded-assets' || !Array.isArray(event.data.urls)) return;
  event.waitUntil(
    Promise.allSettled(
      event.data.urls
        .filter((url) => assets.has(url))
        .map((url) => asset(new Request(url, { cache: 'force-cache' }), event)),
    ),
  );
});
