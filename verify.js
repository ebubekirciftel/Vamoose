// Ana iş parçacığı yardımcısı: Worker'ı başlatır, sert zaman sınırı koyar.
// Worker cevap vermezse (ör. kötü niyetli link) sonlandırılır ve "unverified" döner.
export function verifyInWorker(level, hardMs = 600) {
  if (level && level.w * level.h > 256) hardMs = Math.max(hardMs, 3000);     // v0.3.2: büyük tahtada Worker'a daha çok pay (çözücü + zorluk etiketi)
  return new Promise((resolve) => {
    let w;
    try { w = new Worker(new URL("./solver-worker.js", import.meta.url), { type: "module" }); }
    catch { resolve({ status: "unverified", error: "worker" }); return; }
    const timer = setTimeout(() => { w.terminate(); resolve({ status: "unverified", error: "timeout" }); }, hardMs);
    w.onmessage = (e) => { clearTimeout(timer); w.terminate(); resolve(e.data.result); };
    w.onerror = () => { clearTimeout(timer); w.terminate(); resolve({ status: "unverified", error: "worker" }); };
    w.postMessage({ id: 1, level });
  });
}
export const STATUS_TR = { solvable: "Çözülebilir", unsolvable: "Çözülemez", unverified: "Doğrulanamadı" };

// v0.3.2: rastgele doldurma Worker'da (gen.js). onProgress({tries, score, label, best, t}) her denemede; dönen sözün .cancel() işlevi var.
// Sert süre sınırı aşılırsa Worker öldürülür, null döner (arayüz "doldurulamadı" der).
export function fillInWorker(params, hardMs = 20000, onProgress = null) {
  let w, timer, done;
  const p = new Promise((resolve) => {
    done = (v) => { clearTimeout(timer); try { w && w.terminate(); } catch {} resolve(v); };
    try { w = new Worker(new URL("./fill-worker.js", import.meta.url), { type: "module" }); }
    catch { resolve(null); return; }
    timer = setTimeout(() => done(null), hardMs);
    w.onmessage = (e) => { if (e.data.progress) { onProgress && onProgress(e.data.progress); return; } done(e.data.result); };
    w.onerror = () => done(null);
    w.postMessage({ id: 1, params });
  });
  p.cancel = () => done && done(null);
  return p;
}
