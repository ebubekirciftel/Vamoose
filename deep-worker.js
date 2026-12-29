// v0.4.3: derin çıkmaz denetimi işçisi (ana iş parçacığı kilitlenmez). Yalnız kanıtlanmış çıkmazı bildirir.
import { prepareDugum, detectDeadlockDeep } from "./dugum-engine.js";
let P = null;
self.onmessage = (e) => {
  const { tok, level, st, budget } = e.data || {};
  if (level) P = prepareDugum(level);
  if (!P) { self.postMessage({ tok, dl: null, solved: false, timedOut: true }); return; }
  const out = {};
  let dl = null;
  try { dl = detectDeadlockDeep(P, st, budget || 4000, out); } catch { dl = null; out.timedOut = true; }
  self.postMessage({ tok, dl, solved: !!out.solved, timedOut: !!out.timedOut });
};
