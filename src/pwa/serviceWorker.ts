// Build-time helpers (run in Node by the Vite plugin in vite.config.ts): they produce sw.js.

/** Files to precache: every built file except source maps and the service worker itself. */
export function precacheList(fileNames: readonly string[]): string[] {
  return [...new Set(fileNames)]
    .filter((f) => !f.endsWith('.map') && f !== 'sw.js' && !f.startsWith('.'))
    .sort();
}

/** Short, stable version id from the precached files' names and contents. */
export function cacheVersion(
  files: readonly { name: string; content: string | Uint8Array }[],
): string {
  // FNV-1a over names and bytes: enough to detect any change between two builds.
  let h = 0x811c9dc5;
  const feed = (bytes: Uint8Array) => {
    for (const b of bytes) {
      h ^= b;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  const enc = new TextEncoder();
  for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    feed(enc.encode(f.name));
    feed(typeof f.content === 'string' ? enc.encode(f.content) : f.content);
  }
  return h.toString(36);
}

/**
 * The service worker source. Strategy: precache the app shell and all assets at install;
 * answer navigations with the cached index.html and assets from the cache (offline first).
 * A new build changes `VERSION`, so the browser installs the new worker, which waits until the
 * page asks it to take over (`skip-waiting`), then deletes the old caches.
 */
export function serviceWorkerSource(options: {
  base: string;
  files: readonly string[];
  version: string;
}): string {
  const { base, files, version } = options;
  return `// Generated at build time. Do not edit.
const VERSION = ${JSON.stringify(version)};
const CACHE = 'trading-journal-' + VERSION;
const BASE = ${JSON.stringify(base)};
const FILES = ${JSON.stringify(files)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((f) => BASE + f))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('trading-journal-') && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;
  if (request.mode === 'navigate') {
    event.respondWith(
      caches
        .open(CACHE)
        .then((cache) => cache.match(BASE + 'index.html'))
        .then((cached) => cached || fetch(request)),
    );
    return;
  }
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(request, { ignoreSearch: true, ignoreVary: true }))
      .then((cached) => cached || fetch(request)),
  );
});
`;
}
