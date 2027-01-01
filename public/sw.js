// App 檔案：先抓新的，離線時用存的。字典不會變，存過就直接用。歌詞查詢不經過這裡。
const CACHE = 'ktv-v1';
const SHELL = ['./', 'style.css', 'app.js', 'romaji.js', 'vendor/kuromoji.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('ktv-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = () => c.match(e.request, { ignoreSearch: true });
    if (u.pathname.includes('/dict/')) { const h = await hit(); if (h) return h; }
    try {
      const r = await fetch(e.request);
      if (r.ok) e.waitUntil(c.put(e.request, r.clone()));
      return r;
    } catch { return (await hit()) || Response.error(); }
  })());
});
