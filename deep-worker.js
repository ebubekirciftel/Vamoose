// v0.4.4: derin çıkmaz denetimi işçisi (ana iş parçacığı kilitlenmez). Yalnız kanıtlanmış sonucu bildirir.
// Sabit süre sınırı yok: oyuncu düşünürken arama ~60 ms'lik dilimlerle sürer; dilimler arasında iptal (cancel),
// duraklat (pause: oyun gizlenince) ve devam (resume) mesajları işlenir. Sonuç bulununca işçi kendiliğinden durur.
import { prepareDugum, createDeepSearch } from "./dugum-engine.js";
let P = null, job = null;
const SLICE = 60;
function pump() {
  const j = job;
  if (!j || j.paused) return;
  let r = null;
  try { r = j.search.step(SLICE); } catch { job = null; self.postMessage({ tok: j.tok, dl: null, solved: false, error: true }); return; }
  if (job !== j) return;
  if (r) {
    job = null;
    self.postMessage({ tok: j.tok, dl: r === "dead" ? { kind: "unsolvable", reason: "Çıkmaz: bu makas sırasıyla bölüm artık bitmez" } : null, solved: r === "solved", timedOut: false });
    return;
  }
  setTimeout(pump, 0);
}
self.onmessage = (e) => {
  const m = e.data || {};
  if (m.cmd === "cancel") { job = null; return; }
  if (m.cmd === "pause") { if (job) job.paused = true; return; }
  if (m.cmd === "resume") { if (job && job.paused) { job.paused = false; pump(); } return; }
  const { tok, level, st } = m;
  job = null;
  if (level) P = prepareDugum(level);
  if (!P) { self.postMessage({ tok, dl: null, solved: false, timedOut: true }); return; }
  job = { tok, search: createDeepSearch(P, st), paused: !!m.paused };
  pump();
};
