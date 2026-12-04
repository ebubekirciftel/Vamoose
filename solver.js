// Vamoose çözücü. Üç sonuç: "solvable" (Çözülebilir), "unsolvable" (Çözülemez),
// "unverified" (Doğrulanamadı: zaman veya düğüm sınırı aşıldı).
// Tarayıcıda yalnızca solver-worker.js içinden çağrılır.
import { prepare, newState, checkExit, cloneState, freeArrows } from "./rules.js";

export const LIMITS = { timeMs: 300, maxNodes: 200000 };
const MONO_TYPES = new Set(["normal", "lock"]);   // v1: ayna zemindir, tür değil

export function isMonotone(level) {
  return level.arrows.every(a => MONO_TYPES.has(a.type || "normal"));
}

// v1 hızlı yol: bir ok bir kez çıkabilir olduysa hep öyle kalır -> açgözlü soyma.
export function solveMonotone(P, S0, lim = LIMITS) {
  const S = cloneState(S0);
  const t0 = now();
  let nodes = 0;
  const order = [];
  let progress = true;
  while (S.aliveCount > 0 && progress) {
    progress = false;
    for (let i = 0; i < P.arrows.length; i++) {
      if (!S.alive[i]) continue;
      if (++nodes > lim.maxNodes || now() - t0 > lim.timeMs) return { status: "unverified", nodes };
      if (checkExit(P, S, i).exits) {
        S.alive[i] = 0; S.aliveCount--;
        const k = P.arrows[i].keyColor; if (k != null) S.keyOpen |= 1 << k;
        order.push(i); progress = true;
      }
    }
  }
  if (S.aliveCount === 0) return { status: "solvable", order, nodes };
  const stuck = [];
  for (let i = 0; i < P.arrows.length; i++) if (S.alive[i]) stuck.push(i);
  return { status: "unsolvable", stuck, blocking: blockingEdges(P, S, stuck), cycle: findBlockingCycle(P, S, stuck), nodes };
}

// Genel yol: DFS + durum hafızası. Faz 2 türleri için; v1'de çapraz kontrol olarak da kullanılır.
export function solveGeneral(P, S0, lim = LIMITS) {
  const seen = new Set();
  const path = [];
  const t0 = now();
  let nodes = 0;
  const TIMEOUT = {};
  function key(S) { return S.keyOpen + ":" + S.alive.join(""); }
  function dfs(S) {
    if (S.aliveCount === 0) return true;
    const k = key(S);
    if (seen.has(k)) return false;
    seen.add(k);
    if (++nodes > lim.maxNodes || ((nodes & 255) === 0 && now() - t0 > lim.timeMs)) throw TIMEOUT;
    for (const id of freeArrows(P, S)) {
      const S2 = cloneState(S);
      S2.alive[id] = 0; S2.aliveCount--;
      const kc = P.arrows[id].keyColor; if (kc != null) S2.keyOpen |= 1 << kc;
      path.push(id);
      if (dfs(S2)) return true;
      path.pop();
    }
    return false;
  }
  try {
    return dfs(cloneState(S0)) ? { status: "solvable", order: path, nodes } : { status: "unsolvable", nodes };
  } catch (e) {
    if (e === TIMEOUT) return { status: "unverified", nodes };
    throw e;
  }
}

// Yapıcı için: takılan oklar içinde birbirini kilitleyen döngüyü bul (kırmızı gösterilecek oklar).
// Kenar: ok -> onu engelleyen ok (kilitte: anahtarı). Döngü yoksa boş dizi.
export function findBlockingCycle(P, S, stuck) {
  const by = new Map(blockingEdges(P, S, stuck).map(e => [e.id, e.by]));
  for (const start of stuck) {
    const seenAt = new Map(); let cur = start, i = 0;
    while (cur != null && cur >= 0 && by.has(cur) && !seenAt.has(cur)) { seenAt.set(cur, i++); cur = by.get(cur); }
    if (cur != null && seenAt.has(cur)) {
      const cyc = [cur]; let nx = by.get(cur);
      while (nx !== cur) { cyc.push(nx); nx = by.get(nx); }
      return cyc.sort((a, b) => a - b);
    }
  }
  return [];
}

// Takılan oklar arasında "kim kimi engelliyor" kenarları (yapıcıda kırmızı göstermek için).
export function blockingEdges(P, S, stuck) {
  return stuck.map(id => ({ id, by: checkExit(P, S, id).blockedBy }));
}

// Tek giriş noktası. Ham bölüm alır, asla fırlatmaz.
export function solve(level, lim = LIMITS) {
  try {
    const P = prepare(level);
    const S = newState(P);
    return isMonotone(level) ? solveMonotone(P, S, lim) : solveGeneral(P, S, lim);
  } catch (e) {
    return { status: "unverified", error: String(e && e.message || e) };
  }
}

// Zorluk etiketi: çözücü metriklerinden. Eşikler gerçek oyuncu testiyle kalibre edilecek.
export function difficulty(level) {
  const P = prepare(level);
  const S = newState(P);
  const n = P.arrows.length;
  if (!n) return { score: 0, label: "Kolay" };
  let steps = 0, freeSum = 0, minFree = Infinity, layers = 0, lockWaits = 0;
  while (S.aliveCount > 0) {
    const free = freeArrows(P, S);
    if (!free.length) return { score: null, label: null };
    layers++;
    freeSum += free.length / S.aliveCount; minFree = Math.min(minFree, free.length);
    // katman katman soy: bu turda serbest olanların hepsi çıkar
    for (const id of free) {
      S.alive[id] = 0; S.aliveCount--; steps++;
      const kc = P.arrows[id].keyColor; if (kc != null) S.keyOpen |= 1 << kc;
    }
    for (let i = 0; i < n; i++) if (S.alive[i] && P.arrows[i].type === "lock" && !(S.keyOpen & (1 << P.arrows[i].lc))) lockWaits++;
  }
  const avgFree = freeSum / layers;                     // 1 = her şey serbest, 0'a yakın = dar geçit
  const mirrors = (level.floor || []).filter(f => f.kind === "mirror").length;
  // Başlangıç ağırlıkları (kaba). Faz 1 gönüllü testinde gerçek hata sayılarıyla yeniden ayarlanacak.
  const raw = 14 * Math.log2(1 + n) * (1.2 - avgFree) + 2.5 * layers + (minFree === 1 ? 4 : 0)
            + Math.min(lockWaits, 20) + 2 * Math.min(mirrors, 10);
  const score = Math.max(0, Math.min(100, Math.round(raw)));
  const label = score < 25 ? "Kolay" : score < 50 ? "Orta" : score < 75 ? "Zor" : "Çılgın";
  return { score, label, metrics: { n, layers, avgFree: +avgFree.toFixed(3), minFree, lockWaits, mirrors } };
}

function now() { return (globalThis.performance ? performance.now() : Date.now()); }
