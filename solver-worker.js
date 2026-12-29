// Tarayıcı Worker'ı: ana iş parçacığı asla çözücüyü doğrudan çalıştırmaz.
// Kullanım: verifyInWorker(level) -> Promise<{status, ...}>
import { solve, limitsFor } from "./solver.js";
import { rate } from "./calibrate.js";
import { thinkRating } from "./think.js";

if (typeof self !== "undefined" && typeof window === "undefined" && typeof self.postMessage === "function") {
  self.onmessage = (e) => {
    const { id, level } = e.data || {};
    const r = solve(level, limitsFor(level));
    if (r.status === "solvable") {
      // v0.3.2: zorluk = DÜŞÜNME ölçüsü (tuzak, serbest sayısı, bağımlılık derinliği, saf oyuncunun can kaybı) — yılan sayısı değil. think.js = proto/think ölçüsü (score = min(100, round(thinkIndex/5))).
      try { const t = thinkRating(level); r.difficulty = t.label ? { label: t.label, score: t.score, level: t.level, thinkIndex: t.metrics && t.metrics.thinkIndex } : rate(level); }
      catch { r.difficulty = rate(level); }
    }
    self.postMessage({ id, result: r });
  };
}
