// Vamoose v0.3.2 — takılabilir üretici: gen({w,h,difficulty,...}) -> { level, rating, sweep, stacks, note, stats }.
// DOM'a bağımlı değil; fill-worker.js içinde çalışır (ana iş parçacığı donmaz), ilerleme onProgress ile bildirilir.
//
// Kullanım: v0.3.2'de CANLI üretici yalnızca küçük tahtalarda (5/7/9) kullanılır; 12–40 için önceden üretilmiş banka (bank.js) çekilir,
// çünkü canlı üretici bu boyutlarda kitap kurallarını (boşluk <= %1,5, yılan uzunluğu 2–4, düşünme puanı bandı) hızlı tutturamıyor.
// TAKILAN YERLER:
//  1) GENERATORS: ad -> fonksiyon. registerGenerator(ad, fn) ile yeni üretici eklenir; GEN_FOR[zorluk] hangisinin kullanılacağını söyler.
//     Üretici sözleşmesi:  fn(ctx) -> { level, sweep?, note?, stats? } | null,  ctx = { w, h, difficulty, band:[lo,hi], target, sp (0 yok/1 kilit/2 ayna),
//     seed, budgetMs, rate(level)->{score,label}, onProgress(msg), accept(level), now() }. Dönüş gen() içinde yeniden doğrulanır (çözücü + puan).
//  2) setRater(fn): puanlayıcı (varsayılan think.js thinkRating; score = min(100, round(thinkIndex/5))). fn(level) -> { score 0..100, label, ... }.
//  3) BANDS/TARGET: zorluk -> puan aralığı / hedef (think.js THINK_CUTS = [24, 50, 80] ile aynı kesimler).
import { solve } from "./solver.js";
import { fillBigOne, sweepStats, quickRules, stacks, laneQueue } from "./bigfill.js";
import { thinkRating, THINK_LABELS } from "./think.js";

export const DIFFS = THINK_LABELS;                         // Kolay, Orta, Zor, Uzman
export const BANDS = { Kolay: [4, 23], Orta: [24, 49], Zor: [50, 79], Uzman: [80, 100] };
const TARGET = { Kolay: 15, Orta: 37, Zor: 64, Uzman: 90 };
const now = () => (globalThis.performance ? performance.now() : Date.now());

let rater = thinkRating;
export function setRater(fn) { rater = fn; }
export function getRater() { return rater; }
export const GENERATORS = {};
export const GEN_FOR = { Kolay: "peel", Orta: "peel", Zor: "peel", Uzman: "peel" };
export function registerGenerator(name, fn) { GENERATORS[name] = fn; }

// kitap kabul kuralları: en uzun seri <=3, şerit kuyruğu <=2, süpürme <=%34, paralel iki hücreli yığın yok, boşluk <= %1.5 (büyük tahtada kademeli gevşer)
export function acceptRules(L, sw, o = {}) {
  const why = [], st = stacks(L), N = L.w * L.h;
  if (sw.maxSweep > (o.maxRun ?? 3)) why.push("seri");
  if (sw.sweepShare > 0.34) why.push("süpürme");
  if (st.max > (o.maxStack ?? 1)) why.push("yığın");
  return { ok: !why.length, why, stacks: st };
}

// ---- varsayılan üretici: soyma (bigfill.js) + puanlayıcıya göre uzunluk ayarı (geri besleme) ----
const PLAN = { Kolay: { lv: 2.0, wDec: 0, pc: 0.3 }, Orta: { lv: 2.4, wDec: 2, pc: 0.5 }, Zor: { lv: 2.8, wDec: 4, pc: 0.7 }, Uzman: { lv: 3.3, wDec: 6, pc: 0.8 } };
function peelGen(ctx) {
  const { w, h, difficulty, sp, seed, budgetMs, rate, onProgress } = ctx;
  const t0 = now(), N = w * h, big = Math.max(w, h);
  const maxTries = N <= 100 ? 900 : 1e9;                 // minik tahtada puan aralığına hiç girilemeyebilir: boşuna bütçeyi yakma
  const [lo, hi] = ctx.band, target = ctx.target;
  let { lv, wDec, pc } = PLAN[difficulty];
  if (big >= 36) { lv -= 0.3; pc -= 0.05; } else if (big >= 28) lv -= 0.08;     // ölçüm: 40x40'ta aynı puan için daha kısa yılan yetiyor
  const maxQ = 2;                                        // yeni kural: aynı şeritte art arda boşalan 3+ ok kuyruğu yok
  let best = null, tries = 0, rejected = { null: 0, kural: 0, çözücü: 0, kabul: 0 };
  const holeCap = (stage) => N <= 100 ? Math.max(3, Math.round(N * [0.03, 0.04, 0.05][stage])) : Math.max(1, Math.round(N * [0.015, 0.015, 0.03][stage]));     // 5/7/9: 1,5 % ≈ 1 hücre, tutmuyor -> küçük tahtada 3 hücreye kadar boşluk
  let stage = 0, maxRun = 3, nullRun = 0, note = "";
  const better = (a, b) => {                       // a, b: {inBand, dist, stackMax, holes}
    if (!b) return true;
    if (a.inBand !== b.inBand) return a.inBand;
    if (a.stackMax !== b.stackMax) return a.stackMax < b.stackMax;
    if (a.holes !== b.holes && stage > 0 && a.holes > holeCap(0) !== b.holes > holeCap(0)) return a.holes < b.holes;
    return a.dist < b.dist;
  };
  while (now() - t0 < budgetMs && tries < maxTries) {
    tries++;
    if (!best && maxRun === 3 && (now() - t0 > budgetMs * 0.6 || tries > maxTries * 0.6)) { maxRun = 4; note = "En uzun tek dokunuş serisi 4 (kural 3; bu boyutta tutmadı)"; }
    onProgress && onProgress({ tries, best: best ? best.rating.score : null, label: best ? best.rating.label : null, want: difficulty, t: now() - t0 });
    const L0 = Math.max(1.5, Math.min(4.6, lv));
    const pp = { maxQ, domDir: big <= 12 ? 0.32 : 0.38, lenAvg: L0, minLen: 2, maxLen: 4, pCross: pc, pCrossLate: pc, wFree0: pc < 0.4 ? 0 : 4, wRl: 8, wAdj: 2.2, wStk: 9, wDec, maxRun, maxHoles: holeCap(stage),
      locks: sp === 1 ? (big >= 30 ? 4 : big >= 20 ? 3 : 2) : 0, mirrors: sp === 2 ? Math.max(1, Math.round(N / 40)) : 0 };
    const one = fillBigOne((seed + tries * 7919) >>> 0, w, h, pp);
    if (!one) { rejected.null++; if (++nullRun % 2 === 0 && stage < 2) stage++; continue; }
    nullRun = 0;
    if (!quickRules(one.level, pp)) { rejected.kural++; continue; }
    const L = one.level;
    const r = solve(L); if (r.status !== "solvable") { rejected.çözücü++; continue; }
    const sw = sweepStats(L);
    if (laneQueue(L) > maxQ) { rejected.kabul++; continue; }
    const ac = acceptRules(L, sw, { maxRun, maxStack: 2 });
    if (sw.maxSweep > maxRun || sw.sweepShare > (maxRun > 3 ? 0.36 : 0.34)) { rejected.süpürme = (rejected.süpürme || 0) + 1; continue; }
    const rt = rate(L); const sc = rt.score ?? 0;
    if (ac.stacks.max > 2) { rejected.yığın = (rejected.yığın || 0) + 1; continue; }
    const cand = { level: L, rating: rt, sweep: sw, stacks: ac.stacks, holes: one.holes, maxRun: pp.maxRun, inBand: sc >= lo && sc <= hi, dist: Math.abs(sc - target), stackMax: ac.stacks.max, lv: L0 };
    if (better(cand, best)) best = cand;
    onProgress && onProgress({ tries, score: sc, label: rt.label, want: difficulty, best: best.rating.score, t: now() - t0 });
    if (best.inBand && best.stackMax <= 1 && best.holes <= holeCap(1)) break;
    if (best.inBand && tries >= 8 && (best.stackMax <= 1 || big >= 30 || now() - t0 > budgetMs * 0.45)) break;     // iki paralel iki hücreli yılan çiftinden kaçınmak için bütçenin yarısına kadar ara
    // geri besleme: puan hedefin altındaysa yılanları uzat, üstündeyse kısalt
    lv += Math.max(-0.5, Math.min(0.5, (target - sc) * 0.009)); pc = Math.max(0.15, Math.min(0.9, pc + (target - sc) * 0.004));
  }
  if (!best) return null;
  return { level: best.level, sweep: best.sweep, rating: best.rating, stacks: best.stacks, note, stats: { tries, rejected, holes: best.holes, lv: +best.lv.toFixed(2), maxRun: best.maxRun, ms: Math.round(now() - t0), inBand: best.inBand } };
}
registerGenerator("peel", peelGen);

// ---- dış arayüz ----
export function gen({ w, h, difficulty = "Zor", sp = 0, seed = 1, budgetMs = 9000, onProgress = null }) {
  if (!BANDS[difficulty]) difficulty = "Zor";
  // 5/7/9: canlı üretici yalnızca Kolay verir (düşünme ölçüsü bu boyutta uzak tuzağa yer bulamaz); Kolay bandı [0,23] alınır
  const small = Math.max(w, h) <= 9; if (small) difficulty = "Kolay";
  const t0 = now();
  const ctx = { w, h, difficulty, band: small ? [0, BANDS.Kolay[1]] : BANDS[difficulty], target: TARGET[difficulty], sp, seed, budgetMs, rate: rater, onProgress, accept: (L) => { const sw = sweepStats(L); return acceptRules(L, sw); }, now };
  let out = (GENERATORS[GEN_FOR[difficulty]] || peelGen)(ctx);
  if (!out && sp) { ctx.sp = 0; out = (GENERATORS[GEN_FOR[difficulty]] || peelGen)(ctx); if (out) out.note = sp === 1 ? "Bu tahtaya kilit sığmadı: kilitsiz dolduruldu" : "Bu tahtaya ayna sığmadı: aynasız dolduruldu"; }
  if (!out) return null;
  // her üreticinin sonucu aynı yerde doğrulanır
  const r = solve(out.level); if (r.status !== "solvable") return null;
  const sw = out.sweep || sweepStats(out.level);
  const rating = out.rating || rater(out.level);
  const st = stacks(out.level);
  return { ...out, rating, sweep: sw, stacks: st, order: r.order, difficulty, ms: Math.round(now() - t0) };
}
