// Vamoose servis çalışanı: tüm dosyaları önbelleğe alır, çevrimdışı oynanır.
// v0.3.0: pack.js + expert.json eklendi. VERSION derlemede sürüm + içerik karmasıyla yazılır; dosyalar HTTP önbelleğini atlayarak indirilir
// (cache:"reload"), böylece GitHub Pages'in max-age=600'ü eski dosyayı yeni önbelleğe sokamaz.
// Yeni sürüm bekler; uygulamadaki "Yeni sürüm var" düğmesi skipWaiting gönderir.
const VERSION = "vamoose-v0.4.3-v043a1";
const FILES = ["./", "index.html", "style.css", "main.js", "game.js", "board.js", "creator.js", "minimap-toggle.js", "share.js", "store.js", "fx.js", "config.js",
  "levels.json", "gunluk.json", "dugum.json", "usta2.json", "efsane1.json", "i18n.js", "deep-worker.js", "i18n-en.json", "i18n-es.json", "i18n-pt.json", "i18n-de.json", "i18n-fr.json", "dugum-engine.js", "manifest.webmanifest", "NotoSans-VF.woff2", "NotoSansMono-VF.woff2",
  "icon-192.png", "icon-512.png", "icon-maskable.png", "apple-touch-icon.png", "favicon.png",
  "pack.js", "expert.json", "rules.js", "solver.js", "solver-worker.js", "verify.js", "codec.js", "generator.js", "daily.js", "calibrate.js", "metrics.js", "bigfill.js", "fill-worker.js", "gen.js", "think.js", "bank.js", "creator-rules.js"];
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
      const res = await fetch(req);
      // v0.3.2: bölüm bankası (bank/b<boyut>.json) ilk kullanımda yüklenir ve bu sürümün önbelleğine yazılır (sonra çevrimdışı da çalışır)
      if (res.ok && /\/bank\/[^/]+\.json$/.test(url.pathname)) { try { (await caches.open(VERSION)).put(new Request(url.pathname.replace(/^.*\/bank\//, "bank/")), res.clone()); } catch {} }
      return res;
    } catch {
      // çevrimdışı ve önbellekte yok: sayfa isteğine uygulama kabuğu, veri isteğine JSON hatası (HTML değil)
      if (req.mode === "navigate") return (await caches.match("index.html", { cacheName: VERSION })) || Response.error();
      if (/\.json$/.test(url.pathname)) return new Response(JSON.stringify({ error: "offline" }), { status: 503, headers: { "Content-Type": "application/json" } });
      return Response.error();
    }
  })());
});
