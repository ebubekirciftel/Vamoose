// Vamoose servis çalışanı: tüm dosyaları önbelleğe alır, çevrimdışı oynanır. Sürüm değişince yenilenir.
const VERSION = "vamoose-v0.2.1";
const FILES = ["./", "index.html", "style.css", "main.js", "game.js", "board.js", "creator.js", "share.js", "store.js", "fx.js", "config.js",
  "levels.json", "dailies.json", "manifest.webmanifest", "NotoSans-VF.woff2", "NotoSansMono-VF.woff2", "icon-192.png", "icon-512.png", "icon-maskable.png",
  "rules.js", "solver.js", "solver-worker.js", "verify.js", "codec.js", "generator.js", "daily.js", "calibrate.js"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(res => {
    if (res.ok && new URL(e.request.url).origin === location.origin) { const cp = res.clone(); caches.open(VERSION).then(c => c.put(e.request, cp)); }
    return res;
  }).catch(() => caches.match("index.html"))));
});
