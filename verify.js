// Ana iş parçacığı yardımcısı: Worker'ı başlatır, sert zaman sınırı koyar.
// Worker cevap vermezse (ör. kötü niyetli link) sonlandırılır ve "unverified" döner.
export function verifyInWorker(level, hardMs = 600) {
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
