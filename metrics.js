// Vamoose zorluk ölçüleri (v0.2.2). DOM'a bağımlı değil, deterministik.
// Kural motoru monoton: bir ok bir kez serbest kaldıysa hep serbest kalır. Bu yüzden zorluk
// "yanlış hamle" değil, "serbest oku bulma" işidir. Ölçüler bunu sayar:
//  - free0: başta serbest ok sayısı
//  - avgFree: oyun boyunca her adımdaki ortalama serbest ok sayısı (az = zor)
//  - restarts: son hamlenin yeni bir ok açmadığı, oyuncunun tahtayı yeniden taraması gereken adım sayısı
//  - effort: her yeniden taramada log2(kalan ok+1) / serbest ok toplamı (arama yükü)
//  - chain: en uzun bağımlılık zinciri; qchain: aynı yöne bakan oklar arası en uzun zincir (domino)
//  - cluster: yan yana duran aynı yönlü okların en büyük öbeği; domDir: en çok kullanılan yönün payı
//  - meanDeps: bir okun yolunu kesen ortalama ok sayısı (kilitte anahtar dahil)
import { prepare, newState, castRay, freeArrows } from "./rules.js";

// Her okun statik bağımlılıkları: ışın yolundaki tüm oklar (+ kilitse anahtarı). -2 = kendi gövdesi.
export function dependencies(level) {
  const P = prepare(level);
  return { P, deps: P.arrows.map(a => {
    const S = newState(P); const set = new Set();
    for (let k = 0; k < 400; k++) {
      const r = castRay(P, S, a);
      if (r.exits) break;
      if (r.blockedBy < 0 || r.blockedBy === a.id) { set.add(-2); break; }
      set.add(r.blockedBy); S.alive[r.blockedBy] = 0;
    }
    if (a.type === "lock" && P.keyOf[a.lc] >= 0) set.add(P.keyOf[a.lc]);
    return [...set];
  }) };
}

export function measure(level) {
  const { P, deps } = dependencies(level);
  const n = P.arrows.length;
  if (!n) return null;
  if (deps.some(d => d.includes(-2))) return { n, solvable: false };
  const memo = new Int32Array(n).fill(-1), onStack = new Uint8Array(n);
  let cyclic = false;
  const depth = (i) => {
    if (memo[i] >= 0) return memo[i];
    if (onStack[i]) { cyclic = true; return 0; }
    onStack[i] = 1; let m = 0;
    for (const d of deps[i]) m = Math.max(m, depth(d));
    onStack[i] = 0; return (memo[i] = 1 + m);
  };
  let chain = 0; for (let i = 0; i < n; i++) chain = Math.max(chain, depth(i));
  if (cyclic) return { n, solvable: false };
  const sd = P.arrows.map((a, i) => deps[i].filter(d => P.arrows[d].dir === a.dir));
  const qm = new Int32Array(n).fill(-1);
  const qd = (i) => qm[i] >= 0 ? qm[i] : (qm[i] = 1 + Math.max(0, ...sd[i].map(qd)));
  let qchain = 0; for (let i = 0; i < n; i++) qchain = Math.max(qchain, qd(i));
  // aynı yönlü bitişik öbek (gövde hücreleri 4-komşu)
  const par = Array.from({ length: n }, (_, i) => i); const f = x => par[x] === x ? x : (par[x] = f(par[x]));
  const { w, h } = P;
  for (let c = 0; c < w * h; c++) {
    const o = P.occ[c]; if (o < 0) continue;
    if ((c + 1) % w !== 0) { const q = P.occ[c + 1]; if (q >= 0 && q !== o && P.arrows[q].dir === P.arrows[o].dir) par[f(o)] = f(q); }
    if (c + w < w * h) { const q = P.occ[c + w]; if (q >= 0 && q !== o && P.arrows[q].dir === P.arrows[o].dir) par[f(o)] = f(q); }
  }
  const cnt = {}; for (let i = 0; i < n; i++) cnt[f(i)] = (cnt[f(i)] || 0) + 1;
  const cluster = Math.max(...Object.values(cnt));
  const dirs = {}; for (const a of P.arrows) dirs[a.dir] = (dirs[a.dir] || 0) + 1;
  const domDir = Math.max(...Object.values(dirs)) / n;
  const meanDeps = deps.reduce((s, d) => s + d.length, 0) / n;
  // deterministik oyuncu: son hamlenin açtığı oku izler, yoksa tahtayı yeniden tarar
  const S = newState(P);
  let prev = new Set(), steps = 0, freeSum = 0, restarts = 0, effort = 0, oneFree = 0, free0 = -1;
  while (S.aliveCount > 0) {
    const fr = freeArrows(P, S);
    if (!fr.length) return { n, solvable: false };
    if (free0 < 0) free0 = fr.filter(i => P.arrows[i].type !== "lock" || (S.keyOpen & (1 << P.arrows[i].lc))).length;
    steps++; freeSum += fr.length; if (fr.length === 1) oneFree++;
    const fresh = fr.filter(i => !prev.has(i));
    let pick;
    if (fresh.length && steps > 1) pick = fresh[0];
    else { restarts++; effort += Math.log2(S.aliveCount + 1) / fr.length; pick = fr[0]; }
    prev = new Set(fr); prev.delete(pick);
    S.alive[pick] = 0; S.aliveCount--;
    const kc = P.arrows[pick].keyColor; if (kc != null) S.keyOpen |= 1 << kc;
  }
  const bent = P.arrows.filter(a => new Set(a.cells.map(c => c % w)).size > 1 && new Set(a.cells.map(c => (c / w) | 0)).size > 1).length / n;
  return {
    n, solvable: true, free0, avgFree: freeSum / steps, oneFree: oneFree / steps, chain, qchain, cluster, domDir, meanDeps,
    restarts, rpa: restarts / n, effort, bent,
    locks: P.arrows.filter(a => a.type === "lock").length, mirrors: (level.floor || []).filter(x => x.kind === "mirror").length,
  };
}

// Domino kuralları (kitap, günlük ve Rastgele için ortak). Küçük tahtalarda (n < 12) gevşek.
export const RULES = { domDir: 0.32, clusterFrac: 0.15, qchain: 3 };
export function passesRules(m, r = RULES) {
  if (!m || !m.solvable) return false;
  if (m.n < 12) return m.qchain <= r.qchain;
  return m.domDir <= r.domDir + 1e-9 && m.cluster <= Math.max(3, Math.ceil(r.clusterFrac * m.n)) && m.qchain <= r.qchain;
}
