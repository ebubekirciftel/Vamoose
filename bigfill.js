// Büyük tahta için rastgele doldurma (v0.3.2). DOM'a bağımlı değil; Worker'da ve Node'da aynı çalışır.
// generator.js'teki soyma (peel) yönteminin aynısı, ama aday bulma tarama çizgileriyle (satır/sütun uçları) yapılır:
// 40x40'ta tahta başına ~100 ms (eski tam tarama saniyeler sürüyordu ve 150 ok sınırında hep başarısızdı).
// Çözülebilirlik yapı gereği (ışın, sonradan yerleşecek hiçbir hücreye değmez) + her sonuç çözücüden geçer.
// Ek: birkaç aday üretilir, "tembel oyuncu" süpürme serisi (uzun tek dokunuş serileri) en kısa olan seçilir.
import { solve } from "./solver.js";
import { colorize, mulberry32 } from "./generator.js";

const DV = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
const DL = ["U", "D", "L", "R"];
const MIR = { fwd: { R: "U", U: "R", L: "D", D: "L" }, back: { R: "D", D: "R", L: "U", U: "L" } };
const OPP = { U: "D", D: "U", L: "R", R: "L" };
const now = () => (globalThis.performance ? performance.now() : Date.now());

function rayClear(w, h, head, dir, R, mirrorAt) {
  let x = head % w, y = (head / w) | 0, d = dir;
  const cells = [];
  for (let s = 0, lim = w * h * 2; s < lim; s++) {
    x += DV[d][0]; y += DV[d][1];
    if (x < 0 || y < 0 || x >= w || y >= h) return cells;
    const c = y * w + x;
    if (R[c]) return null;
    cells.push(c);
    const m = mirrorAt[c]; if (m) d = MIR[m][d];
  }
  return null;
}
function pickLen(rng, avg, maxLen, minLen = 1) {
  const r = (rng() + rng() + rng()) / 3;
  const L = Math.round(1 + r * 2 * (avg - 1) + (rng() - 0.5) * 0.6);
  return Math.max(minLen, Math.min(maxLen, L));
}
// Geçerli (hücre, yön) adayları: yön boyunca ilk R hücresi (ayna varsa aynadan sonra yeniden). Hepsi rayClear ile doğrulanır.
function candidates(w, h, R, mirrorAt, hasMirror, owner) {
  const out = [];
  const add = (c, d) => { const ray = rayClear(w, h, c, d, R, mirrorAt); if (ray) out.push([c, d, ray, ray.some(rc => owner[rc] >= 0)]); };
  const scan = (start, step, len, d) => {
    let seen = false;
    for (let k = 0, c = start; k < len; k++, c += step) {
      if (R[c]) { if (!seen) { add(c, d); seen = true; if (!hasMirror) return; } }
      else if (mirrorAt[c]) seen = false;
    }
  };
  for (let y = 0; y < h; y++) { scan(y * w + w - 1, -1, w, "R"); scan(y * w, 1, w, "L"); }
  for (let x = 0; x < w; x++) { scan((h - 1) * w + x, -w, h, "D"); scan(x, w, h, "U"); }
  return out;
}

// Bir ok için bağımlılıklar (ışın yolundaki oklar) — statik. Kendi gövdesine çarparsa null (çözülemez).
function depsOf(L) {
  const { w, h, arrows } = L;
  const occ = new Int32Array(w * h).fill(-1);
  for (const a of arrows) for (const c of a.cells) occ[c] = a.id;
  const mir = new Array(w * h).fill(null);
  for (const f of L.floor || []) mir[f.cell] = f.orient;
  const keyOf = [-1, -1, -1, -1];
  for (const a of arrows) if (a.keyColor != null) keyOf[a.keyColor] = a.id;
  const deps = arrows.map(a => {
    const set = new Set();
    let x = a.cells[a.cells.length - 1] % w, y = (a.cells[a.cells.length - 1] / w) | 0, d = a.dir;
    for (let s = 0, lim = w * h * 2; s < lim; s++) {
      x += DV[d][0]; y += DV[d][1];
      if (x < 0 || y < 0 || x >= w || y >= h) break;
      const c = y * w + x, o = occ[c];
      if (o >= 0 && o !== a.id) set.add(o);
      const m = mir[c]; if (m) d = MIR[m][d];
    }
    if (a.type === "lock" && keyOf[a.lc] >= 0) set.add(keyOf[a.lc]);
    return [...set];
  });
  return { deps, occ };
}

// Tembel oyuncu (accept31/evaluate3 ile aynı fikir): yeni açılanlardan yanı başındakini (gövdeleri değen) alır -> en kötü süpürme.
// Dönüş: { maxSweep, sweepShare } birkaç oyuncu tohumunun en kötüsü.
export function sweepStats(L, seeds = [1, 2, 3]) {
  const { w, h, arrows } = L, n = arrows.length;
  const { deps, occ } = depsOf(L);
  const rdeps = Array.from({ length: n }, () => []), cnt0 = new Int32Array(n);
  for (let i = 0; i < n; i++) { cnt0[i] = deps[i].length; for (const d of deps[i]) rdeps[d].push(i); }
  const touch = (a, b) => { for (const c of arrows[a].cells) { const x = c % w; if ((x + 1 < w && occ[c + 1] === b) || (x > 0 && occ[c - 1] === b) || (c + w < w * h && occ[c + w] === b) || (c >= w && occ[c - w] === b)) return true; } return false; };
  let worst = 0, share = 0;
  for (const seed of seeds) {
    const R = mulberry32(seed * 7919 + 13), cnt = cnt0.slice(), alive = new Uint8Array(n).fill(1);
    const free = []; const pos = new Int32Array(n).fill(-1);
    const add = (i) => { pos[i] = free.length; free.push(i); }, del = (i) => { const p = pos[i], l = free.pop(); if (l !== i) { free[p] = l; pos[l] = p; } pos[i] = -1; };
    for (let i = 0; i < n; i++) if (!cnt[i]) add(i);
    let last = -1, fresh = [], run = 0, mx = 0, sw = 0;
    for (let step = 0; step < n; step++) {
      if (!free.length) return { maxSweep: 99, sweepShare: 1, stuck: true };
      let pick = -1, isSweep = false;
      const fr = fresh.filter(j => alive[j]);
      if (last >= 0 && fr.length) { const near = fr.filter(j => touch(last, j)); pick = near.length ? near[(R() * near.length) | 0] : fr[(R() * fr.length) | 0]; isSweep = near.length > 0; }
      if (pick < 0) pick = free[(R() * free.length) | 0];
      if (isSweep) { run++; sw++; if (run > mx) mx = run; } else run = 0;
      alive[pick] = 0; del(pick);
      fresh = [];
      for (const j of rdeps[pick]) if (alive[j] && --cnt[j] === 0) { add(j); fresh.push(j); }
      last = pick;
    }
    worst = Math.max(worst, mx); share = Math.max(share, sw / n);
  }
  return { maxSweep: worst, sweepShare: share };
}

const DEFAULTS = { minLen: 1, maxLen: 6, lenAvg: 2.4, maxHoles: null, locks: 0, mirrors: 0, wCross: 1.2, wLen: 0.5, wMirror: 3, wFree0: 4, pCross: 0.7, pCrossLate: 0.7, lateFrac: 0.4, wAdj: 1.4, wBal: 3, wSw: 0, wRl: 0, wDec: 0, wStk: 0, decCap: 8, wDeep: 0, maxRun: 99, maxQ: 3, domDir: 0.32, clusterFrac: 0.15 };

// Tek bir tahta üretir (kuralları geçmezse null).
export function genOne(seed, w, h, params = {}) {
  const p = { ...DEFAULTS, ...params };
  const N = w * h, maxHoles = p.maxHoles ?? Math.max(2, Math.round(N * 0.04));
  const rng = mulberry32(seed >>> 0);
  const mirrorAt = new Array(N).fill(null), floor = [];
  for (let m = 0, t = 0; m < p.mirrors && t < 600; t++) {
    const x = 1 + Math.floor(rng() * (w - 2)), y = 1 + Math.floor(rng() * (h - 2)), c = y * w + x;
    if (mirrorAt[c] || mirrorAt[c - 1] || mirrorAt[c + 1] || mirrorAt[c - w] || mirrorAt[c + w]) continue;
    const orient = rng() < 0.5 ? "fwd" : "back";
    mirrorAt[c] = orient; floor.push({ cell: c, kind: "mirror", orient }); m++;
  }
  const hasMirror = floor.length > 0;
  const R = new Uint8Array(N); let remaining = 0;
  for (let c = 0; c < N; c++) if (!mirrorAt[c]) { R[c] = 1; remaining++; }
  const owner = new Int32Array(N).fill(-1), placed = [], dirCount = { U: 0, D: 0, L: 0, R: 0 };
  let holes = 0;
  while (remaining > 0) {
    const cand0 = candidates(w, h, R, mirrorAt, hasMirror, owner);
    // domino kuralı adayın ışınıyla belli: uygun olmayanlar baştan elenir (aksi halde gereksiz boşluk açılıyordu)
    const cand = cand0.filter(([, dir, ray]) => { let sd = 1; for (const c of ray) { const o = owner[c]; if (o >= 0 && placed[o].dir === dir && placed[o].sd + 1 > sd) sd = placed[o].sd + 1; } return sd <= p.maxQ; });
    const makeHole = (exposed) => {
      // takılınca: önce "açıkta" duran aday başlarından birini boşalt (rastgele iç hücre boşaltmak durumu çözmüyordu)
      let c;
      if (exposed && exposed.length) c = exposed[Math.floor(rng() * exposed.length)][0];
      else { const rest = []; for (let c2 = 0; c2 < N; c2++) if (R[c2]) rest.push(c2); c = rest[Math.floor(rng() * rest.length)]; }
      R[c] = 0; remaining--; holes++;
      return holes <= maxHoles;
    };
    if (!cand.length) { if (!makeHole()) return null; continue; }
    const crossing = placed.length > 0 ? cand.filter(x => x[3]) : [];
    const pc = remaining > N * p.lateFrac ? p.pCross : p.pCrossLate;
    const pool = crossing.length && rng() < pc ? crossing : cand;
    const K = Math.min(pool.length * 2, 64);
    let best = null;
    for (let k = 0; k < K; k++) {
      const [head, dir, ray] = pool[Math.floor(rng() * pool.length)];
      const L = pickLen(rng, p.lenAvg, p.maxLen, p.minLen);
      const body = [head], inBody = new Set(body);
      if (L >= 2) {
        const [dx, dy] = DV[dir];
        const px = (head % w) - dx, py = ((head / w) | 0) - dy, prev = py * w + px;
        if (px >= 0 && py >= 0 && px < w && py < h && R[prev]) {
          body.push(prev); inBody.add(prev);
          let lastD = dir;
          while (body.length < L) {
            const cur = body[body.length - 1], cx = cur % w, cy = (cur / w) | 0, opts = [];
            for (const d of DL) {
              const nx = cx - DV[d][0], ny = cy - DV[d][1], nc = ny * w + nx;
              if (nx < 0 || ny < 0 || nx >= w || ny >= h || !R[nc] || inBody.has(nc)) continue;
              opts.push([nc, d, d === lastD ? 2.2 : 1]);
            }
            if (!opts.length) break;
            let tot = 0; for (const o of opts) tot += o[2];
            let r = rng() * tot, pick = opts[0];
            for (const o of opts) { r -= o[2]; if (r <= 0) { pick = o; break; } }
            body.push(pick[0]); inBody.add(pick[0]); lastD = pick[1];
          }
        }
      }
      if (body.length < p.minLen) continue;          // kitap uzunluk kuralı (2–4): kısa kalan gövde aday dışı
      const crossed = new Set(); let viaMirror = 0;
      for (const c of ray) { if (owner[c] >= 0) crossed.add(owner[c]); if (mirrorAt[c]) viaMirror = 1; }
      let sd = 1;
      for (const o of crossed) if (placed[o].dir === dir) sd = Math.max(sd, placed[o].sd + 1);
      if (sd > p.maxQ) continue;
      const adj = new Set();
      for (const c of body) {
        const x = c % w, y = (c / w) | 0;
        for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + ax, ny = y + ay; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const o = owner[ny * w + nx]; if (o >= 0 && placed[o].dir === dir) adj.add(o);
        }
      }
      // paralel yığın: iki hücreli, aynı yönlü, yan yana hizalı yılan (accept31/stackstat) — çok güçlü ceza
      let stk = 0;
      if (p.wStk && body.length === 2) {
        const perp = body[0] - body[1] === 1 || body[1] - body[0] === 1 ? [w, -w] : [1, -1];
        for (const q of perp) { const o0 = owner[body[0] + q], o1 = owner[body[1] + q]; if (o0 >= 0 && o0 === o1 && placed[o0].dir === dir && placed[o0].body.length === 2) stk++;
          if (body[0] + q < 0 || body[1] + q >= w * h) continue; }
      }
      // süpürme cezası: yolunu kesen ok gövdesine değiyorsa, o çıkınca bu hemen yanında açılır (tembel oyuncu seri yapar)
      // rl: "yan yana bağımlılık zinciri" — bu ok, yolunu kesen ve gövdesine değen okun hemen yanında açılır. Zincir uzarsa tembel oyuncu uzun seri yapar.
      let touchX = 0, rl = 0;
      if (crossed.size) for (const c of body) {
        const x = c % w, y = (c / w) | 0;
        for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + ax, ny = y + ay; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const o = owner[ny * w + nx]; if (o >= 0 && crossed.has(o)) { touchX++; if (placed[o].rl + 1 > rl) rl = placed[o].rl + 1; } }
      }
      if (rl > p.maxRun) continue;
      // tuzak (decoy): en geç çıkacak (en yüksek sıra) engel ışının uzağında olsun -> yakın engeller çıkınca ok "serbest görünür" ama değildir
      let dec = 0;
      if ((p.wDec || p.wDeep) && crossed.size) { let mx = -1, pos = 0; for (let k = 0; k < ray.length; k++) { const o = owner[ray[k]]; if (o >= 0 && o > mx) { mx = o; pos = k; } } dec = Math.min(pos, p.decCap); if (mx >= 0 && placed.length - mx > 40) dec *= 0.5; }
      const share = (dirCount[dir] + 1) / (placed.length + 1);
      const bal = placed.length >= 6 && share > 0.30 ? p.wBal * (share - 0.30) * 10 : 0;
      const score = p.wCross * Math.min(crossed.size, 6) + p.wLen * body.length - (body.length === 1 ? 0.8 : 0)
        + p.wMirror * viaMirror + rng() * 1.5 - (crossed.size === 0 && placed.length > 0 ? p.wFree0 : 0) - p.wAdj * adj.size - bal - p.wSw * touchX - p.wRl * rl + p.wDec * dec - p.wStk * stk;
      if (!best || score > best.score) best = { head, dir, body, crossed: crossed.size, viaMirror, score, sd, rl };
    }
    if (!best) { if (!makeHole(pool)) return null; continue; }
    const idx = placed.length;
    for (const c of best.body) { R[c] = 0; owner[c] = idx; remaining--; }
    placed.push(best); dirCount[best.dir]++;
  }
  if (placed.length < 3) return null;
  if (p.mirrors && !placed.some(a => a.viaMirror)) return null;
  // kilit/anahtar: anahtar (sırada önce) -> kilit (sırada sonra)
  const spec = placed.map(() => ({ keyColor: null, lc: null, type: "normal" }));
  let locksMade = 0;
  for (let k = 0; k < p.locks; k++) {
    let lockCands = [];
    for (let j = Math.floor(placed.length * 0.35); j < placed.length; j++) if (spec[j].type === "normal" && spec[j].keyColor == null && placed[j].crossed === 0 && j > 2) lockCands.push(j);
    if (!lockCands.length) for (let j = Math.floor(placed.length * 0.35); j < placed.length; j++) if (spec[j].type === "normal" && spec[j].keyColor == null && j > 2) lockCands.push(j);   // başta serbest görünen yoksa herhangi biri
    if (!lockCands.length) break;
    const j = lockCands[Math.floor(rng() * Math.min(lockCands.length, 4)) + Math.max(0, lockCands.length - 4)] ?? lockCands[lockCands.length - 1];
    const keyCands = [];
    for (let i = Math.floor(j * 0.45); i < j; i++) if (spec[i].type === "normal" && spec[i].keyColor == null && placed[i].crossed >= 1) keyCands.push(i);
    if (!keyCands.length) for (let i = Math.floor(j * 0.45); i < j; i++) if (spec[i].type === "normal" && spec[i].keyColor == null) keyCands.push(i);
    if (!keyCands.length) break;
    const i = keyCands[Math.floor(rng() * keyCands.length)];
    spec[i].keyColor = k; spec[j].type = "lock"; spec[j].lc = k; locksMade++;
  }
  if (locksMade < Math.min(p.locks, 1)) return null;     // en az bir kilit; sığmayanlar eksik kalabilir (arayüz kaç kilit olduğunu söyler)
  const perm = placed.map((_, i) => i);
  for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  const arrows = perm.map((src, id) => { const a = placed[src]; return { id, cells: a.body.slice().reverse(), dir: a.dir, type: spec[src].type, color: 0, keyColor: spec[src].keyColor, lc: spec[src].lc }; });
  const level = { v: 1, w, h, arrows, floor, art: null, meta: { title: "", author: "", gen: 1 } };
  return { level, holes };
}


// Paralel yığın (stackstat.mjs ile aynı): aynı yönlü, yan yana hizalı iki hücreli yılanların bileşeni. max = en büyük yığın, pairPct = yığındaki (>=2) yılanların %'si.
export function stacks(L) {
  const w = L.w, own = new Map(); L.arrows.forEach((a, i) => a.cells.forEach(c => own.set(c, i)));
  const key = (a) => a.cells.length === 2 ? a.cells[1] - a.cells[0] : null;
  const seen = new Set(); let max = 1, in2 = 0, in3 = 0;
  L.arrows.forEach((a, i) => { if (seen.has(i)) return; const k = key(a); if (k == null) return;
    const perp = Math.abs(k) === 1 ? [w, -w] : [1, -1]; const comp = [i]; seen.add(i);
    for (let q = 0; q < comp.length; q++) { const s = L.arrows[comp[q]]; for (const p of perp) { const c0 = s.cells[0] + p, c1 = s.cells[1] + p; if (Math.abs(p) === 1 && ((s.cells[0] % w) + p < 0 || (s.cells[0] % w) + p >= w)) continue; const j = own.get(c0); if (j == null || seen.has(j)) continue; const t = L.arrows[j]; if (t.cells.length === 2 && t.cells[0] === c0 && t.cells[1] === c1 && own.get(c1) === j) { seen.add(j); comp.push(j); } } }
    max = Math.max(max, comp.length); if (comp.length >= 2) in2 += comp.length; if (comp.length >= 3) in3 += comp.length; });
  const n = L.arrows.length;
  return { max, in2, in3, pairPct: +(100 * in2 / n).toFixed(1), pct3: +(100 * in3 / n).toFixed(1) };
}

export { genOne as fillBigOne };
// Şerit kuyruğu: aynı yönlü, birbirini art arda tıkayan oklar (A, B'yi, B de C'yi tıkar...). Dönüş: en uzun kuyruk (yılan sayısı).
// Kural (v0.3.2): en çok 2. Döngü varsa (çözülemez tahta) o düğüm sayılmaz.
export function laneQueue(L) {
  const { deps } = depsOf(L), A = L.arrows, n = A.length, q = new Int32Array(n), st = new Uint8Array(n);
  const run = (s) => {
    const stack = [s];
    while (stack.length) {
      const i = stack[stack.length - 1];
      if (st[i] === 0) { st[i] = 1; for (const j of deps[i]) if (j !== i && A[j].dir === A[i].dir && st[j] === 0) stack.push(j); continue; }
      stack.pop(); if (st[i] === 2) continue;
      let m = 0; for (const j of deps[i]) if (j !== i && A[j].dir === A[i].dir && st[j] === 2) m = Math.max(m, q[j]);
      q[i] = m + 1; st[i] = 2;
    }
  };
  for (let i = 0; i < n; i++) if (st[i] === 0) run(i);
  let mx = n ? 1 : 0; for (let i = 0; i < n; i++) if (q[i] > mx) mx = q[i];
  return mx;
}

// Domino kuralları (metrics.js passesRules'un ucuz hali): en çok kullanılan yön payı ve aynı yönlü bitişik öbek.
export function quickRules(L, pp = DEFAULTS) {
  const p = { ...DEFAULTS, ...pp };
  const n = L.arrows.length; if (n < 12) return true;
  const { w, h } = L, occ = new Int32Array(w * h).fill(-1);
  for (const a of L.arrows) for (const c of a.cells) occ[c] = a.id;
  const dirs = {}; for (const a of L.arrows) dirs[a.dir] = (dirs[a.dir] || 0) + 1;
  if (Math.max(...Object.values(dirs)) / n > p.domDir + 1e-9) return false;
  const par = Array.from({ length: n }, (_, i) => i), f = (x) => par[x] === x ? x : (par[x] = f(par[x]));
  for (let c = 0; c < w * h; c++) { const o = occ[c]; if (o < 0) continue;
    if ((c + 1) % w !== 0) { const q = occ[c + 1]; if (q >= 0 && q !== o && L.arrows[q].dir === L.arrows[o].dir) par[f(o)] = f(q); }
    if (c + w < w * h) { const q = occ[c + w]; if (q >= 0 && q !== o && L.arrows[q].dir === L.arrows[o].dir) par[f(o)] = f(q); } }
  const cnt = {}; for (let i = 0; i < n; i++) cnt[f(i)] = (cnt[f(i)] || 0) + 1;
  return Math.max(...Object.values(cnt)) <= Math.max(3, Math.ceil(p.clusterFrac * n));
}

// Rastgele tohumdan başlayıp süre bütçesi içinde birkaç aday üretir, en az süpürmelisini döndürür.
// opts: { w, h, dens (0 seyrek,1 orta,2 sık), sp (0 yok,1 kilit,2 ayna), seed, budgetMs, maxCands }
export function fillBig({ w, h, dens = 2, sp = 0, seed, budgetMs = 1500, maxCands = 4, extra = {} }) {
  const keep = [0.4, 0.68, 1][dens], lenAvg = [2.6, 2.4, 2.3][dens];
  const big = Math.max(w, h);
  // domino zinciri sınırı tahtayla büyür (kitap/Usta bölümlerinde qchain 4 → 14; sabit 3 büyük tahtada tahtanın yarısını boşluk yapıyordu)
  const maxQ = big <= 12 ? 3 : Math.min(14, Math.round(big / 3));
  const base = { maxQ, domDir: big <= 12 ? 0.32 : 0.38, lenAvg, maxLen: 6, wRl: 4, maxHoles: Math.max(2, Math.round(w * h * 0.04)),
    locks: sp === 1 ? (big >= 30 ? 4 : big >= 20 ? 3 : 2) : 0, mirrors: sp === 2 ? Math.max(1, Math.round(w * h / 40)) : 0, ...extra };
  const t0 = now(); let bestC = null, tries = 0, solved = 0, ruleFails = 0, nulls = 0, stageRun = 0;
  let note = "";
  const run = (pp, nTry) => {
    for (let k = 0; k < nTry; k++) {
      tries++;
      const g = genOne((seed + tries * 7919) >>> 0, w, h, pp);
      if (!g) { nulls++; continue; }
      const L = g.level;
      if (!quickRules(L, pp)) { ruleFails++; continue; }
      // Seyrek/Orta: bazı oklar çıkarılır (çözülebilirliği bozmaz); kilit/anahtar korunur
      if (keep < 1) {
        const rnd = mulberry32((seed ^ 0x5bd1e995) + tries);
        const target = Math.max(3, Math.round(L.arrows.length * keep));
        const idx = L.arrows.map((_, i) => i).filter(i => L.arrows[i].type !== "lock" && L.arrows[i].keyColor == null);
        for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
        const drop = new Set(idx.slice(0, Math.max(0, L.arrows.length - target)));
        L.arrows = L.arrows.filter((_, i) => !drop.has(i)); L.arrows.forEach((a, i) => { a.id = i; });
      }
      colorize(L);
      const r = solve(L); if (r.status !== "solvable") continue;
      solved++;
      const sw = sweepStats(L);
      if (!bestC || sw.maxSweep < bestC.sw.maxSweep || (sw.maxSweep === bestC.sw.maxSweep && sw.sweepShare < bestC.sw.sweepShare)) bestC = { level: L, sw, order: r.order, holes: g.holes, maxRun: pp.maxRun };
      if (bestC.sw.maxSweep <= 4 && bestC.sw.sweepShare <= 0.36) return;       // kitap düzeyi: yeter
      if (solved >= maxCands || now() - t0 > budgetMs) return;
    }
  };
  // seri sınırı 4 (kitap kuralı) ile dene; tutmazsa 5, sonra 6 (tahta çok sıkışıksa)
  for (const maxRun of [4, 5, 6]) {
    stageRun = maxRun; run({ ...base, maxRun }, 8);
    if (bestC || now() - t0 > budgetMs) break;
  }
  if (!bestC && (base.locks || base.mirrors)) {
    note = base.locks ? "Bu tahtaya kilit sığmadı: kilitsiz dolduruldu" : "Bu tahtaya ayna sığmadı: aynasız dolduruldu";
    for (const maxRun of [4, 5, 6]) { run({ ...base, locks: 0, mirrors: 0, maxRun }, 8); if (bestC) break; }
  }
  if (!bestC) return null;
  return { level: bestC.level, sweep: bestC.sw, note, stats: { tries, solved, ruleFails, nulls, ms: Math.round(now() - t0), maxRun: bestC.maxRun, holes: bestC.holes } };
}
