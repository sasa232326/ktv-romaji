// 存過的檔案直接用，收訊差也能馬上開；App 檔案同時在背景更新，下次開啟生效。
// 字典不會變，另外存。歌詞查詢不經過這裡。
const CACHE = 'ktv-v3', DICT = 'ktv-dict';
const SHELL = ['./', 'style.css', 'app.js', 'romaji.js', 'listen.js', 'ear-ui.js', 'mic-worklet.js', 'vendor/kuromoji.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('ktv-') && k !== CACHE && k !== DICT).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const dict = u.pathname.includes('/dict/');
  const cached = caches.open(dict ? DICT : CACHE).then(async c => ({ c, hit: await c.match(e.request, { ignoreSearch: true }) }));
  const fresh = async c => { const r = await fetch(e.request); if (r.ok) await c.put(e.request, r.clone()); return r; };
  e.respondWith(cached.then(({ c, hit }) => hit || fresh(c)));
  e.waitUntil(cached.then(({ c, hit }) => hit && !dict ? fresh(c) : null).catch(() => {}));
});
