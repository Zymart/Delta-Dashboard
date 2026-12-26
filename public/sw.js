const CACHE_NAME = 'relife-pwa-v1';
const PRECACHE = ['/icons/icon-192.png', '/icons/icon-512.png', '/relife-logo.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const OFFLINE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>ReLife — Offline</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:#101115;color:#f4f4f8;font-family:system-ui,-apple-system,sans-serif;text-align:center;padding:24px}
    .card{max-width:340px;background:#171921;border:1px solid rgba(255,255,255,.1);border-radius:18px;padding:24px}
    h1{font-size:18px;margin:0 0 8px}
    p{font-size:13px;color:#a5a8b8;margin:0 0 18px;line-height:1.5}
    button{background:#ff545c;color:#fff;border:0;border-radius:12px;padding:11px 18px;font-weight:600;font-size:14px;cursor:pointer}
  </style>
</head>
<body>
  <div class="card">
    <h1>You're offline</h1>
    <p>Check your internet connection to open ReLife.</p>
    <button onclick="location.reload()">Try again</button>
  </div>
</body>
</html>`;

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Never cache API calls or auth endpoints
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/.netlify/')) return;

  // Navigation requests: network first with clean offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(
        () => new Response(OFFLINE_HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } }),
      ),
    );
    return;
  }

  // Static assets: stale-while-revalidate
  if (/\.(?:js|css|png|jpg|jpeg|webp|svg|woff2?)$/i.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const fetched = fetch(request)
          .then((res) => {
            if (res && res.ok) cache.put(request, res.clone());
            return res;
          })
          .catch(() => cached);
        return cached || fetched;
      }),
    );
  }
});
