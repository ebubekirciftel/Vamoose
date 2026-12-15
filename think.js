// DROP-IN for site/think.js (v0.3.2 creator): kaynak tools/think-core.mjs (aynı içerik). Node API yok.
// Vamoose "düşünme" ölçüsü (v1) — ÇEKİRDEK: saf ES modül, Node API yok (tarayıcı/Worker'da çalışır). Süre modeli DEĞİL: oyuncunun gerçekten arama/izleme yapıp yapmadığını ölçer.
// Kurallar site/rules.js ile aynı: ışın kafadan kenara (aynalar sabit zemin -> yol sabit), yoldaki ilk canlı yılan engeller,
// kendi hücresine çarpan asla çıkamaz, kilit = anahtar yılan canlıyken çıkamaz. Monoton: bağımlılıklar sabit.
//
// Tanımlar
//  clearance(i): kafanın önünde ilk canlı engele kadar BOŞ hücre sayısı (yol kenara çıkıyorsa = yol boyu, serbest).
//  "Serbest görünür (N)": clearance >= min(N, yolBoyu). Kenara bakan kenar yılanı (yol 0) her zaman görünür.
//  Tuzak (decoy, N): serbest görünür AMA gerçekte serbest değil (ileride, en az N boş hücre sonra engel var). Kilitli (kilit
//    simgesi görünür) yılan tuzak sayılmaz.
//  Bariz adım: son çıkan yılanın hücrelerine (Chebyshev) <=2 uzaklıkta kafası olan YENİ serbest bir yılan var, ya da yolu <=1
//    olan (kenara bakan) serbest yılan var. Aksi halde "arama" adımı: oyuncu tahtayı taramak zorunda.
//  Oyuncular (can kaybı = engelli yılana dokunma sayısı; oyun bitmez, sayılır):
//    naive(N=2): önü 2 hücre boş görünen yılanlardan rastgele dokunur. careful(K): önündeki K hücre boşsa dokunur.
//    Bir yılana dokunup engellendiğini görmüş oyuncu onu, engelleyen yılan çıkana dek bir daha denemez (öğrenir).
//    optimal: hiç hata yapmaz (dokunuş = yılan sayısı).
const DV = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
const MIR = { fwd: { R: "U", U: "R", L: "D", D: "L" }, back: { R: "D", D: "R", L: "U", U: "L" } };
export function rng(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function buildStatic(L) {
  const { w, h } = L, n = L.arrows.length, occ = new Int32Array(w * h).fill(-1);
  L.arrows.forEach((a, i) => a.cells.forEach(c => occ[c] = i));
  const floor = new Map(); for (const f of L.floor || []) floor.set(f.cell, f);
  const keyOf = new Map(); L.arrows.forEach((a, i) => { if (a.keyColor != null) keyOf.set(a.keyColor, i); });
  const path = [], pathOcc = [], deps = [], head = [], self = new Uint8Array(n), lockKey = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const a = L.arrows[i], hd = a.cells[a.cells.length - 1]; head.push(hd);
    let dir = a.dir, x = hd % w, y = (hd / w) | 0; const p = [], po = [];
    for (let s = 0; s < w * h * 2; s++) { x += DV[dir][0]; y += DV[dir][1]; if (x < 0 || y < 0 || x >= w || y >= h) break; const c = y * w + x;
      if (occ[c] === i) { self[i] = 1; break; } p.push(c); po.push(occ[c]); const f = floor.get(c); if (f && f.kind === "mirror") dir = MIR[f.orient][dir]; }
    path.push(p); pathOcc.push(Int32Array.from(po));
    const ds = []; for (const o of po) if (o >= 0 && !ds.includes(o)) ds.push(o);
    if (a.type === "lock" && keyOf.has(a.lc)) { lockKey[i] = keyOf.get(a.lc); if (!ds.includes(lockKey[i])) ds.push(lockKey[i]); }
    deps.push(ds);
  }
  // statik bağımlılık derinliği (kritik yol)
  const depth = new Int32Array(n).fill(-1); let cyc = false;
  const st = new Uint8Array(n);
  const dfs = (i) => { if (depth[i] >= 0) return depth[i]; if (st[i]) { cyc = true; return 0; } st[i] = 1; let d = 0; for (const j of deps[i]) d = Math.max(d, dfs(j)); st[i] = 0; return depth[i] = d + 1; };
  for (let i = 0; i < n; i++) if (!self[i]) dfs(i);
  return { w, h, n, occ, cells: L.arrows.map(a => a.cells), head, path, pathOcc, deps, self, lockKey, depth, cyc };
}

// ilk canlı engele kadar boş hücre sayısı; engel yoksa yol boyu (serbest). blk = engelleyen id ya da -1
function clr(G, alive, i) { const po = G.pathOcc[i]; for (let k = 0; k < po.length; k++) { const o = po[k]; if (o >= 0 && alive[o]) return [k, o]; } return [po.length, -1]; }
const isFree = (G, alive, i) => { if (G.self[i]) return false; if (G.lockKey[i] >= 0 && alive[G.lockKey[i]]) return false; return clr(G, alive, i)[1] < 0; };
const looks = (G, alive, i, N) => { if (G.self[i] && G.path[i].length === 0) return false; if (G.lockKey[i] >= 0 && alive[G.lockKey[i]]) return false; const [c, b] = clr(G, alive, i); return b < 0 || c >= Math.min(N, G.path[i].length); };
const cheb = (G, a, b) => Math.max(Math.abs(a % G.w - b % G.w), Math.abs(((a / G.w) | 0) - ((b / G.w) | 0)));

// Optimal (hatasız) rastgele oynanış boyunca adım istatistikleri
export function stepStats(G, seed) {
  const R = rng(seed), n = G.n, alive = new Uint8Array(n).fill(1);
  const S = []; let lastCells = null, prevFree = new Set();
  for (let t = 0; t < n; t++) {
    const free = [], d1 = [], d3 = [], farBlk = []; let d5 = 0, d8 = 0;
    for (let i = 0; i < n; i++) { if (!alive[i]) continue; const f = isFree(G, alive, i); if (f) { free.push(i); continue; }
      if (G.lockKey[i] >= 0 && alive[G.lockKey[i]]) continue; const [c, b] = clr(G, alive, i); if (b < 0) continue; const need1 = Math.min(1, G.path[i].length); if (c >= need1 && c >= 1) { d1.push(i); farBlk.push(c); if (c >= 3) d3.push(i); if (c >= 5) d5++; if (c >= 8) d8++; } }
    if (!free.length) return { solvable: false, at: t, S };
    let obvious = false, nearNew = 0, edge = 0;
    for (const i of free) { if (G.path[i].length <= 1) edge++; if (lastCells && !prevFree.has(i)) { let md = 99; for (const c of lastCells) md = Math.min(md, cheb(G, c, G.head[i])); if (md <= 2) nearNew++; } }
    obvious = nearNew > 0 || edge > 0;
    S.push({ F: free.length, D1: d1.length, D3: d3.length, D5: d5, D8: d8, obvious, nearNew, edge, farAvg: farBlk.length ? farBlk.reduce((a, b) => a + b, 0) / farBlk.length : 0 });
    const p = free[(R() * free.length) | 0]; alive[p] = 0; lastCells = G.cells[p]; prevFree = new Set(free); prevFree.delete(p);
  }
  return { solvable: true, S };
}

// Oyuncu simülasyonu: N = "önü kaç hücre boşsa dokunur"
export function play(G, N, seed, local = 0) {
  const R = rng(seed), n = G.n, alive = new Uint8Array(n).fill(1), known = new Int32Array(n).fill(-1);
  let left = n, miss = 0, taps = 0, last = null, firstMissAt = -1; const missDist = [];
  while (left > 0) {
    const cand = [];
    for (let i = 0; i < n; i++) if (alive[i] && (known[i] < 0 || !alive[known[i]]) && looks(G, alive, i, N)) cand.push(i);
    if (!cand.length) { // görünür aday yok: tam iz sürer (hatasız)
      const fr = []; for (let i = 0; i < n; i++) if (alive[i] && isFree(G, alive, i)) fr.push(i); if (!fr.length) return { solvable: false };
      const p = fr[(R() * fr.length) | 0]; alive[p] = 0; left--; taps++; last = p; continue; }
    let pool = cand;
    if (local && last != null && R() < local) { const nb = cand.filter(i => { for (const c of G.cells[last]) if (cheb(G, c, G.head[i]) <= 2) return true; return false; }); if (nb.length) pool = nb; }
    const p = pool[(R() * pool.length) | 0]; taps++;
    const [c, b] = clr(G, alive, p); const lk = G.lockKey[p] >= 0 && alive[G.lockKey[p]];
    if (b < 0 && !lk && !G.self[p]) { alive[p] = 0; left--; last = p; }
    else { miss++; known[p] = lk ? G.lockKey[p] : b; missDist.push(c); if (firstMissAt < 0) firstMissAt = n - left; }
  }
  return { solvable: true, miss, taps, missDist, firstMissAt };
}

const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const mean = (a) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
export function analyze(L, o = {}) {
  const G = buildStatic(L), runs = o.runs ?? 30, sruns = o.sruns ?? 6, hearts = o.hearts ?? 3;
  const out = { w: L.w, h: L.h, n: G.n, depthMax: Math.max(...G.depth), depthAvg: +mean([...G.depth]).toFixed(2) };
  const all = [];
  for (let s = 0; s < sruns; s++) { const r = stepStats(G, 1000 + 31 * s); if (!r.solvable) return { ...out, solvable: false }; all.push(...r.S); }
  const F = all.map(x => x.F), hist = { "1": 0, "2": 0, "3": 0, "4-5": 0, "6-10": 0, ">10": 0 };
  for (const f of F) hist[f === 1 ? "1" : f === 2 ? "2" : f === 3 ? "3" : f <= 5 ? "4-5" : f <= 10 ? "6-10" : ">10"]++;
  for (const k in hist) hist[k] = +(100 * hist[k] / F.length).toFixed(1);
  Object.assign(out, { solvable: true, freeMean: +mean(F).toFixed(2), freeMed: q(F, 0.5), freeMin3: +mean(F.map(f => Math.min(f, 3))).toFixed(2), freeHist: hist,
    d1Mean: +mean(all.map(x => x.D1)).toFixed(2), d3Mean: +mean(all.map(x => x.D3)).toFixed(2),
    decoyRatio1: +(mean(all.map(x => x.D1)) / mean(F)).toFixed(2), decoyRatio3: +(mean(all.map(x => x.D3)) / mean(F)).toFixed(2),
    d5Mean: +mean(all.map(x => x.D5)).toFixed(2), d8Mean: +mean(all.map(x => x.D8)).toFixed(2), decoyRatio5: +(mean(all.map(x => x.D5)) / mean(F)).toFixed(2),
    stepRatio3Med: +q(all.map(x => x.D3 / x.F), 0.5).toFixed(2), stepsD3geF: +(100 * mean(all.map(x => x.D3 >= 2 * x.F ? 1 : 0))).toFixed(1),
    stepRatio1Med: q(all.map(x => x.D1 / x.F), 0.5),
    obviousPct: +(100 * mean(all.map(x => x.obvious ? 1 : 0))).toFixed(1), searchPct: +(100 * mean(all.map(x => x.obvious ? 0 : 1))).toFixed(1),
    forcedPct: +(100 * mean(all.map(x => x.F === 1 ? 1 : 0))).toFixed(1),
    X3: +mean(all.map(x => x.D3 / (x.F + 1))).toFixed(3), X5: +mean(all.map(x => x.D5 / (x.F + 1))).toFixed(3), X8: +mean(all.map(x => x.D8 / (x.F + 1))).toFixed(3) });
  out.thinkIndex = thinkIndex(out);
  out.stepRatio1Med = +out.stepRatio1Med.toFixed(2);
  const P = {};
  const want = o.players;
  for (const [name, N, local] of [["naive", 2, 0], ["naiveLocal", 2, 0.7], ["careful4", 4, 0], ["careful8", 8, 0]]) {
    if (want && !want.includes(name)) continue;
    const M = [], T = [], D = []; let fail = 0;
    for (let s = 0; s < runs; s++) { const r = play(G, N, 5000 + 77 * s, local); M.push(r.miss); T.push(r.taps); D.push(...r.missDist); if (r.miss >= hearts) fail++; }
    P[name] = { hearts: +mean(M).toFixed(2), p10: q(M, 0.1), p90: q(M, 0.9), taps: +mean(T).toFixed(1), failPct: Math.round(100 * fail / runs), missDistMed: D.length ? q(D, 0.5) : null };
  }
  P.optimal = { hearts: 0, taps: G.n, failPct: 0 };
  out.players = P;
  return out;
}


// Tek sayı (boyuttan bağımsız, adım başına): uzak tuzak baskısı + arama payı.
//   thinkIndex = 100*(X3 + 2*X5 + 3*X8) + 0.5*arama%   (X_K = ortalama[ D_K / (F+1) ], D_K = önü >=K boş ama ileride tıkalı)
// Kalibrasyon (proto/think/report.md, 8 sınıf x 3): canlı v0.3.1 kitap/günlük 27-169, Usta 93-213; prototip 200-540.
// Eşikler: Kolay <120, Orta 120-249, Zor 250-399, Uzman >=400. 0-100 ölçek: score = min(100, round(ti/5)) -> kesimler 24/50/80.
export function thinkIndex(r) { return Math.round(100 * (r.X3 + 2 * r.X5 + 3 * r.X8) + 0.5 * r.searchPct); }
export const THINK_LABELS = ["Kolay", "Orta", "Zor", "Uzman"], THINK_CUTS = [24, 50, 80];
export const scoreFromIndex = (ti) => Math.max(0, Math.min(100, Math.round(ti / 5)));
export function scoreFromMetrics(m) { if (!m || m.solvable === false) return null; return scoreFromIndex(m.thinkIndex ?? thinkIndex(m)); }
export function labelFromScore(sc) { let i = 0; while (i < THINK_CUTS.length && sc >= THINK_CUTS[i]) i++; return THINK_LABELS[i]; }
// Tarayıcı / Worker için hızlı derecelendirme (Node API yok). level = { w, h, arrows:[{cells,dir,type?,keyColor?,lc?}], floor? }
// Puan yalnız hatasız oynanış adımlarından (sruns) gelir; oyuncu simülasyonu (careful4/8) isteğe bağlı bilgi.
// Varsayılan: sruns 3, runs 4 -> 40x40 (~600 yılan) masaüstü ~60-90 ms; orta telefonda tahmini 0.3-0.7 sn.
export function rate(level, o = {}) {
  const t0 = (globalThis.performance || Date).now();
  const r = analyze(level, { sruns: o.sruns ?? 3, runs: o.runs ?? 4, hearts: o.hearts ?? 3, players: o.players ?? ["careful4", "careful8"] });
  if (r.solvable === false) return { solvable: false, score: null, label: null };
  const ti = r.thinkIndex, score = scoreFromIndex(ti);
  return { solvable: true, n: r.n, thinkIndex: ti, score, label: labelFromScore(score), X3: r.X3, X5: r.X5, X8: r.X8, freeMean: r.freeMean, decoyRatio3: r.decoyRatio3, searchPct: r.searchPct, obviousPct: r.obviousPct,
    depthMax: r.depthMax, careful4Hearts: r.players.careful4?.hearts ?? null, careful8Hearts: r.players.careful8?.hearts ?? null, ms: Math.round((globalThis.performance || Date).now() - t0) };
}
// creator think.js ile aynı imza (drop-in): thinkRating(level) -> { score, label, level, placeholder:false, metrics }
export const RATING_PLACEHOLDER = false;
export function thinkRating(level, o = {}) {
  if (!level || !level.arrows || level.arrows.length < 3) return { score: 0, label: "Kolay", level: 0, placeholder: false, metrics: null };
  const r = rate(level, o); if (!r.solvable) return { score: null, label: null, placeholder: false };
  return { score: r.score, label: r.label, level: THINK_LABELS.indexOf(r.label), placeholder: false, metrics: r };
}
