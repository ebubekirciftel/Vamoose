// Vamoose servis çalışanı: tüm dosyaları önbelleğe alır, çevrimdışı oynanır.
// v0.3.0: pack.js + expert.json eklendi. VERSION derlemede sürüm + içerik karmasıyla yazılır; dosyalar HTTP önbelleğini atlayarak indirilir
// (cache:"reload"), böylece GitHub Pages'in max-age=600'ü eski dosyayı yeni önbelleğe sokamaz.
// Yeni sürüm bekler; uygulamadaki "Yeni sürüm var" düğmesi skipWaiting gönderir.
const VERSION = "vamoose-v0.3.1-44be5b3b3c";
const FILES = ["./", "index.html", "style.css", "main.js", "game.js", "board.js", "creator.js", "share.js", "store.js", "fx.js", "config.js",
  "levels.json", "dailies.json", "manifest.webmanifest", "NotoSans-VF.woff2", "NotoSansMono-VF.woff2",
  "icon-192.png", "icon-512.png", "icon-maskable.png", "apple-touch-icon.png", "favicon.png",
  "pack.js", "expert.json", "rules.js", "solver.js", "solver-worker.js", "verify.js", "codec.js", "generator.js", "daily.js", "calibrate.js", "metrics.js"];
self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await Promise.all(FILES.map(async (f) => {
      const res = await fetch(new Request(f, { cache: "reload" }));
      if (!res.ok) throw new Error(f + " " + res.status);
      await c.put(f, res);
    }));
    // v0.2.1 ve öncesi sayfalar "Yeni sürüm var" düğmesini bilmez: onları bekletmeden güncelle
    const keys = await caches.keys();
    if (keys.some(k => /^vamoose-v0\.(1\.|2\.[01])/.test(k))) await self.skipWaiting();
  })());
});
self.addEventListener("message", (e) => { if (e.data === "skipWaiting") self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k.startsWith("vamoose")).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true, cacheName: VERSION });
    if (hit) return hit;
    try {
      return await fetch(req);
    } catch {
      // çevrimdışı ve önbellekte yok: sayfa isteğine uygulama kabuğu, veri isteğine JSON hatası (HTML değil)
      if (req.mode === "navigate") return (await caches.match("index.html", { cacheName: VERSION })) || Response.error();
      if (/\.json$/.test(url.pathname)) return new Response(JSON.stringify({ error: "offline" }), { status: 503, headers: { "Content-Type": "application/json" } });
      return Response.error();
    }
  })());
});
