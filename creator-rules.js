// Kitap kuralları (kullanıcının kurduğu tahta için UYARI; engel değil). Saf modül, DOM yok.
//  - yılan uzunluğu 2–4 (kitapta böyle)
//  - boşluk (hiçbir okun/aynanın kaplamadığı hücre) <= %1,5
//  - en uzun tek dokunuş serisi <= 3 (tembel oyuncu: yeni açılanlardan yanındakini alır) — yalnızca çözülebilir tahtada, deep:true ile (Worker'da)
//  - aynı şeritte art arda boşalan 3+ ok kuyruğu yok (kuyruk <= 2)
//  - yan yana 3 ve daha fazla aynı yönlü iki hücreli ok yığını yok (stackstat)
// Boşluk uyarısı yalnızca tahta en az %40 doluysa gösterilir (yarım çizilmiş tahtada "boşluk var" demek anlamsız).
import { stacks, sweepStats, laneQueue } from "./bigfill.js";
export const RULES = { minLen: 2, maxLen: 4, holePct: 1.5, minFillForHoles: 0.4, maxStack: 2, maxRun: 3, maxQueue: 2 };
export function bookWarnings(L, o = {}) {
  const out = [];
  const A = L.arrows || []; if (A.length < 3) return out;
  const short = A.filter(a => a.cells.length < RULES.minLen).length, long = A.filter(a => a.cells.length > RULES.maxLen).length;
  if (short || long) out.push({ k: "len", n: short + long, t: [short ? `${short} ok tek hücreli` : "", long ? `${long} ok 4 hücreden uzun` : ""].filter(Boolean).join(", ") + " (kitapta 2–4)" });
  const N = L.w * L.h, occ = new Uint8Array(N); let used = 0;
  for (const a of A) for (const c of a.cells) if (!occ[c]) { occ[c] = 1; used++; }
  for (const f of L.floor || []) if (!occ[f.cell]) { occ[f.cell] = 1; used++; }
  const holes = N - used, pct = 100 * holes / N;
  if (used / N >= RULES.minFillForHoles && pct > RULES.holePct) out.push({ k: "holes", n: holes, t: `Boşluk %${pct.toFixed(1).replace(".", ",")} (${holes} hücre; kitapta en çok %1,5)` });
  const st = stacks(L);
  if (st.max > RULES.maxStack) out.push({ k: "stack", n: st.max, t: `${st.max}'lü yan yana aynı yönlü iki hücreli ok yığını (kitapta 3+ yok)` });
  const lq = laneQueue(L);
  if (lq > RULES.maxQueue) out.push({ k: "queue", n: lq, t: `Aynı şeritte art arda boşalan ${lq} oklu kuyruk (kitapta en çok 2)` });
  if (o.deep) {
    const sw = sweepStats(L, [1, 2, 3, 4, 5, 6]);
    if (!sw.stuck && sw.maxSweep > RULES.maxRun) out.push({ k: "run", n: sw.maxSweep, t: `Arka arkaya ${sw.maxSweep} tek dokunuşluk seri çıkabiliyor (kitapta en çok 3)` });
  }
  return out;
}
