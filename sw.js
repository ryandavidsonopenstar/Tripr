// Keeps the app itself available with no signal. Map and terrain tiles are cached by map.js.
const V = 'tripr-app-13', SHELL = ['./', 'index.html', 'app.js', 'map.js', 'store.js', 'config.js', 'ideas.js', 'rivers.json', 'dem/index.json', 'manifest.webmanifest', 'icon-192.png', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'vendor/supabase.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('tripr-app-') && n !== V).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  const font = /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (!font && (u.origin !== location.origin || /\/dem\/\d/.test(u.pathname))) return;
  e.respondWith((async () => {
    const c = await caches.open(V), hit = await c.match(e.request, { ignoreSearch: true });
    if (hit && (font || u.pathname.includes('/vendor/'))) return hit;
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r });
    if (!hit) return net.catch(async err => { if (e.request.mode === 'navigate') { const p = await c.match('index.html'); if (p) return p } throw err });
    return Promise.race([net.catch(() => hit), new Promise(r => setTimeout(() => r(hit), 3000))]);
  })());
});
