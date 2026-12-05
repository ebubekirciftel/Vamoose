// Vamoose bölüm üretici GEN_V1 (soyma / peel yöntemi). DOM'a bağımlı değil.
// Fikir: oklar ÇIKIŞ SIRASINA göre yerleştirilir. Her yeni okun ışını, henüz
// sahiplenilmemiş (sonra yerleşecek okların) hiçbir hücresine değemez. Böylece
// yerleştirme sırası, yapı gereği geçerli bir çözümdür. Yine de her bölüm çözücüden geçer.
// Yalnızca tohumlu rastgele (mulberry32) kullanır: aynı tohum her yerde aynı bölümü verir.
import { solve, difficulty } from "./solver.js";
import { measure, passesRules, RULES } from "./metrics.js";

export const GEN_STATS = { holes: 0, count: 0, mirror: 0, locks: 0, rules: 0, free0: 0, ok: 0 };
export const GEN_VERSION = 2;   // v0.2.2: domino kuralları + az serbest başlangıç
const DV = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
const DL = ["U", "D", "L", "R"];
const MIR = { fwd: { R: "U", U: "R", L: "D", D: "L" }, back: { R: "D", D: "R", L: "U", U: "L" } };

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Metinden 32 bit tohum (FNV-1a).
export function hashSeed(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

// Işın: kafanın ötesinden kenara. free[c]=1 olan hücreler (henüz sahiplenilmemiş) engeldir.
// Dönüş: hücre listesi ya da null (engel / döngü).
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

function pickLen(rng, avg, maxLen) {
  // avg etrafında üçgen benzeri dağılım (1..maxLen)
  const r = (rng() + rng() + rng()) / 3;          // 0..1, ortası 0.5
  let L = Math.round(1 + r * 2 * (avg - 1) + (rng() - 0.5) * 0.6);
  return Math.max(1, Math.min(maxLen, L));
}

// params: { w, h, nMin, nMax, maxHoles, lenAvg, maxLen, locks, mirrors, wCross, wLen, wMirror, attempts }
export function generate(seed, params) {
  const p = { maxLen: 5, lenAvg: 2.3, maxHoles: 4, locks: 0, mirrors: 0, wCross: 1.2, wLen: 0.5, wMirror: 3, attempts: 80, nMin: 1, nMax: 150,
    wFree0: 4, pCross: 0.7, pCrossLate: 0.7, lateFrac: 0.4, wAdj: 1.4, wBal: 3, maxQ: RULES.qchain, free0Max: 99, rules: true, ...params };
  const { w, h } = p, N = w * h;
  for (let attempt = 0; attempt < p.attempts; attempt++) {
    const rng = mulberry32((seed ^ Math.imul(attempt + 1, 0x9e3779b1)) >>> 0);
    const mirrorAt = new Array(N).fill(null);
    const floor = [];
    // aynalar: kenara değmeyen, birbirine bitişik olmayan hücreler
    for (let m = 0, t = 0; m < p.mirrors && t < 200; t++) {
      const x = 1 + Math.floor(rng() * (w - 2)), y = 1 + Math.floor(rng() * (h - 2)), c = y * w + x;
      if (mirrorAt[c] || mirrorAt[c - 1] || mirrorAt[c + 1] || mirrorAt[c - w] || mirrorAt[c + w]) continue;
      const orient = rng() < 0.5 ? "fwd" : "back";
      mirrorAt[c] = orient; floor.push({ cell: c, kind: "mirror", orient }); m++;
    }
    const R = new Uint8Array(N);
    let remaining = 0;
    for (let c = 0; c < N; c++) if (!mirrorAt[c]) { R[c] = 1; remaining++; }
    const owner = new Int16Array(N).fill(-1);     // hücre -> yerleşme sırası
    const placed = [];
    const dirCount = { U: 0, D: 0, L: 0, R: 0 };
    let free0 = 0;
    let holes = 0, failed = false;
    while (remaining > 0) {
      const cand = [];
      for (let c = 0; c < N; c++) if (R[c]) for (const d of DL) {
        const ray = rayClear(w, h, c, d, R, mirrorAt);
        if (ray) cand.push([c, d, ray, ray.some(rc => owner[rc] >= 0)]);
      }
      if (!cand.length) {
        // sıkıştık: rastgele bir hücreyi boşluk yap
        const rest = []; for (let c = 0; c < N; c++) if (R[c]) rest.push(c);
        const c = rest[Math.floor(rng() * rest.length)];
        R[c] = 0; remaining--; holes++;
        if (holes > p.maxHoles) { failed = true; break; }
        continue;
      }
      let best = null;
      // az serbest başlangıç: yolu başka bir oku kesen adaylar varsa çoğunlukla onlardan seç
      const crossing = p.wFree0 > 0 && placed.length > 0 ? cand.filter(x => x[3]) : [];
      const pc = remaining > N * p.lateFrac ? p.pCross : p.pCrossLate;
      const pool = crossing.length && rng() < pc ? crossing : cand;
      const K = Math.min(pool.length * 2, 64);
      for (let k = 0; k < K; k++) {
        const [head, dir, ray] = pool[Math.floor(rng() * pool.length)];
        const L = pickLen(rng, p.lenAvg, p.maxLen);
        const body = [head];
        const inBody = new Set(body);
        if (L >= 2) {
          const [dx, dy] = DV[dir];
          const px = (head % w) - dx, py = ((head / w) | 0) - dy, prev = py * w + px;
          if (px >= 0 && py >= 0 && px < w && py < h && R[prev]) {
            body.push(prev); inBody.add(prev);
            let lastD = dir;
            while (body.length < L) {
              const cur = body[body.length - 1], cx = cur % w, cy = (cur / w) | 0;
              const opts = [];
              for (const d of DL) {
                const nx = cx - DV[d][0], ny = cy - DV[d][1], nc = ny * w + nx;   // geriye doğru yürü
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
        const crossed = new Set();
        let viaMirror = 0;
        for (const c of ray) { if (owner[c] >= 0) crossed.add(owner[c]); if (mirrorAt[c]) viaMirror = 1; }
        // domino: aynı yöne bakan oklar arası zincir en fazla maxQ
        let sd = 1;
        for (const o of crossed) if (placed[o].dir === dir) sd = Math.max(sd, placed[o].sd + 1);
        if (sd > p.maxQ) continue;
        // yan yana aynı yön (öbek) cezası
        const adj = new Set();
        for (const c of body) {
          const x = c % w, y = (c / w) | 0;
          for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + ax, ny = y + ay; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const o = owner[ny * w + nx]; if (o >= 0 && placed[o].dir === dir) adj.add(o);
          }
        }
        const share = (dirCount[dir] + 1) / (placed.length + 1);
        const bal = placed.length >= 6 && share > 0.30 ? p.wBal * (share - 0.30) * 10 : 0;
        const score = p.wCross * Math.min(crossed.size, 6) + p.wLen * body.length - (body.length === 1 ? 0.8 : 0)
          + p.wMirror * viaMirror + rng() * 1.5
          - (crossed.size === 0 && placed.length > 0 ? p.wFree0 : 0) - p.wAdj * adj.size - bal;
        if (!best || score > best.score) best = { head, dir, body, ray, crossed: crossed.size, viaMirror, score, sd };
      }
      if (!best) {   // tüm adaylar domino kuralına takıldı: bir hücreyi boşluk yap
        const rest = []; for (let c = 0; c < N; c++) if (R[c]) rest.push(c);
        const c = rest[Math.floor(rng() * rest.length)];
        R[c] = 0; remaining--; holes++;
        if (holes > p.maxHoles) { failed = true; break; }
        continue;
      }
      const idx = placed.length;
      for (const c of best.body) { R[c] = 0; owner[c] = idx; remaining--; }
      placed.push(best); dirCount[best.dir]++;
      if (best.crossed === 0) free0++;
      if (placed.length > p.nMax) { failed = true; break; }
    }
    if (failed || placed.length < p.nMin || holes > p.maxHoles) { GEN_STATS[failed && holes > p.maxHoles ? 'holes' : 'count']++; continue; }
    if (p.mirrors && !placed.some(a => a.viaMirror)) continue;   // ayna en az bir okun yolunda olsun

    // kilit/anahtar: anahtar (sırada önce) -> kilit (sırada sonra). Sıra korunduğu için çözüm geçerli kalır.
    const spec = placed.map(() => ({ keyColor: null, lc: null, type: "normal" }));
    let locksMade = 0;
    for (let k = 0; k < p.locks; k++) {
      // kilit: baştan serbest görünen (ışını hiçbir oka değmeyen), sırada geç bir ok
      const lockCands = [];
      for (let j = Math.floor(placed.length * 0.35); j < placed.length; j++)
        if (spec[j].type === "normal" && spec[j].keyColor == null && placed[j].crossed === 0 && j > 2) lockCands.push(j);
      if (!lockCands.length) break;
      const j = lockCands[Math.floor(rng() * Math.min(lockCands.length, 4)) + Math.max(0, lockCands.length - 4)] ?? lockCands[lockCands.length - 1];
      const keyCands = [];
      for (let i = Math.floor(j * 0.45); i < j; i++) if (spec[i].type === "normal" && spec[i].keyColor == null && placed[i].crossed >= 1) keyCands.push(i);
      if (!keyCands.length) break;
      const i = keyCands[Math.floor(rng() * keyCands.length)];
      spec[i].keyColor = k; spec[j].type = "lock"; spec[j].lc = k; locksMade++;
    }
    if (locksMade < p.locks) continue;

    // kimlikleri karıştır: çıkış sırası id'den okunmasın
    const perm = placed.map((_, i) => i);
    for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    const arrows = perm.map((src, id) => {
      const a = placed[src];
      return { id, cells: a.body.slice().reverse(), dir: a.dir, type: spec[src].type, color: 0, keyColor: spec[src].keyColor, lc: spec[src].lc };
    });
    const level = { v: 1, w, h, arrows, floor, art: null, meta: { title: "", author: "", gen: GEN_VERSION } };
    colorize(level);
    const res = solve(level, { timeMs: 5000, maxNodes: 5e6 });
    if (res.status !== "solvable") continue;      // olmamalı; yine de doğrula
    const metrics = measure(level);
    if (p.rules && !passesRules(metrics)) { GEN_STATS.rules++; continue; }
    if (metrics.free0 > p.free0Max) { GEN_STATS.free0++; continue; }
    GEN_STATS.ok++;
    const diff = difficulty(level);
    return { level, holes, attempt, difficulty: diff, metrics, order: perm.map((_, k) => perm.indexOf(k)) };
  }
  return null;
}

// Komşu oklar aynı renkte olmasın (6 renk, açgözlü). Deterministik: id sırasıyla.
export function colorize(level) {
  const { w, h, arrows } = level;
  const occ = new Int16Array(w * h).fill(-1);
  for (const a of arrows) for (const c of a.cells) occ[c] = a.id;
  const used = arrows.map(() => -1);
  for (const a of arrows) {
    const bad = new Set();
    for (const c of a.cells) {
      const x = c % w, y = (c / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const o = occ[ny * w + nx];
        if (o >= 0 && o !== a.id && used[o] >= 0) bad.add(used[o]);
      }
    }
    let col = (a.id * 5) % 6;
    for (let k = 0; k < 6 && bad.has(col); k++) col = (col + 1) % 6;
    used[a.id] = col; a.color = col;
  }
  return level;
}
