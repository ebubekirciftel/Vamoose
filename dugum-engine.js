// Vamoose Kitap II: Düğüm — büyük tahta kural motoru (60–200+ yılan, <1 ms hamle & yapısal çıkmaz tespiti).
// Geometri Vamoose rules.js ile aynı: hücre = y*w + x, yılanın son hücresi kafa,
// çıkış ışını kafadan dir yönünde düz olarak tahta kenarına kadar gider.
// Kurallar:
//  - Kapı: kanal = şalter (tetik) kareleri + bağlı kapı kareleri. Bir yılan çıkarken ışını
//    şalter karesinden geçerse kanaldaki tüm kapılar durum değiştirir (açık <-> kapalı).
//  - Düşen taş: taş; alt kenar, başka taş, yılan gövdesi, KAPALI kapı ya da şalter karesi üstünde durur.
//    AÇIK kapıdan taş aşağı geçer. Kapı açılınca üstündeki taş düşer. Taş kapı/şalter karesinde duramaz.
//  - Kazanma: hiç yılan kalmayınca (taşlar tahtada kalabilir).

export const DIRS = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };

export function cloneState(st) {
  return {
    alive: st.alive.slice(),
    aliveCount: st.aliveCount,
    g: st.g,
    rocks: st.rocks.slice()
  };
}

export function prepareDugum(level) {
  const { w, h } = level;
  const n = w * h;
  const snakes = level.snakes || [];
  const N = snakes.length;
  const snakeAt = new Int16Array(n).fill(-1);
  snakes.forEach((s, i) => { for (const c of s.cells) snakeAt[c] = i; });
  const channels = level.channels || [];
  const trigCh = new Int16Array(n).fill(-1);
  const gateCh = new Int16Array(n).fill(-1);
  channels.forEach((ch, k) => {
    for (const t of ch.triggers) trigCh[t] = k;
    for (const g of ch.gates) gateCh[g.cell] = k;
  });
  const rays = snakes.map(s => {
    const head = s.cells[s.cells.length - 1];
    let x = head % w, y = (head / w) | 0;
    const [dx, dy] = DIRS[s.dir];
    const cells = [];
    for (;;) {
      x += dx; y += dy;
      if (x < 0 || y < 0 || x >= w || y >= h) break;
      cells.push(y * w + x);
    }
    return cells;
  });
  const rayTrig = rays.map(r => {
    const t = [];
    for (const c of r) if (trigCh[c] >= 0) t.push(trigCh[c]);
    return t;
  });
  const chTriggerSnakes = channels.map(() => []);
  const chGateSnakes = channels.map(() => []);
  for (let i = 0; i < N; i++) {
    for (const k of rayTrig[i]) chTriggerSnakes[k].push(i);
    const seenG = new Set();
    for (const c of rays[i]) {
      const gc = gateCh[c];
      if (gc >= 0 && !seenG.has(gc)) { seenG.add(gc); chGateSnakes[gc].push(i); }
    }
  }
  let g0 = 0;
  channels.forEach((ch, k) => { if (ch.gates.some(g => g.startOpen)) g0 |= 1 << k; });
  const alive0 = new Uint8Array(N).fill(1);
  const rocks0 = (level.rocks || []).slice().sort((a, b) => a - b);
  const P = {
    w, h, n, snakes, channels, snakeAt, trigCh, gateCh, rays, rayTrig,
    chTriggerSnakes, chGateSnakes,
    rocks0, g0, N,
    solution: Array.isArray(level.solution) ? level.solution.slice() : null
  };
  P.init = { alive: alive0, aliveCount: N, g: g0, rocks: rocks0.slice() };
  return P;
}

export function isWin(st) { return st.aliveCount === 0; }

export function stateKey(st) {
  let bits = "";
  for (let i = 0; i < st.alive.length; i++) bits += st.alive[i] ? "1" : "0";
  return bits + "|" + st.g + "|" + st.rocks.join(",");
}

function occArrays(P, st) {
  const snake = new Uint8Array(P.n), rock = new Uint8Array(P.n);
  const alive = st.alive;
  for (let i = 0; i < P.N; i++) if (alive[i]) {
    const cells = P.snakes[i].cells;
    for (let j = 0; j < cells.length; j++) snake[cells[j]] = 1;
  }
  for (let j = 0; j < st.rocks.length; j++) rock[st.rocks[j]] = 1;
  return { snake, rock };
}

export function checkExit(P, st, i, occ) {
  if (!st.alive[i]) return { exits: false, reason: "gone", cells: [] };
  occ = occ || occArrays(P, st);
  const ray = P.rays[i];
  for (let k = 0; k < ray.length; k++) {
    const c = ray[k];
    if (occ.snake[c]) return { exits: false, reason: P.snakeAt[c] === i ? "self" : "snake", blockedBy: c, blockerId: P.snakeAt[c], cells: ray.slice(0, k + 1) };
    if (occ.rock[c]) return { exits: false, reason: "rock", blockedBy: c, cells: ray.slice(0, k + 1) };
    const gc = P.gateCh[c];
    if (gc >= 0 && !(st.g & (1 << gc))) return { exits: false, reason: "gate", blockedBy: c, gateChannel: gc, cells: ray.slice(0, k + 1) };
  }
  return { exits: true, cells: ray };
}

export function legalMoves(P, st, occ) {
  occ = occ || occArrays(P, st);
  const out = [];
  for (let i = 0; i < P.N; i++) if (st.alive[i] && checkExit(P, st, i, occ).exits) out.push(i);
  return out;
}

export function settle(P, st) {
  const { w, h } = P;
  if (!st.rocks.length) return { rocks: [], drops: [], badRest: 0 };
  const snake = new Uint8Array(P.n);
  for (let i = 0; i < P.N; i++) if (st.alive[i]) {
    const cells = P.snakes[i].cells;
    for (let j = 0; j < cells.length; j++) snake[cells[j]] = 1;
  }
  const closedGate = c => P.gateCh[c] >= 0 && !(st.g & (1 << P.gateCh[c]));
  const solid = c => snake[c] || closedGate(c) || P.trigCh[c] >= 0;
  const noRest = c => P.gateCh[c] >= 0 || P.trigCh[c] >= 0;
  const byCol = new Map();
  for (let j = 0; j < st.rocks.length; j++) {
    const r = st.rocks[j], x = r % w, y = (r / w) | 0;
    let arr = byCol.get(x);
    if (!arr) { arr = []; byCol.set(x, arr); }
    arr.push(y);
  }
  const rocks = [], drops = [];
  let badRest = 0;
  for (const [x, col] of byCol) {
    col.sort((a, b) => b - a);
    let floor = h;
    for (let j = 0; j < col.length; j++) {
      const ry = col[j];
      let y = ry;
      while (y + 1 < floor && !solid((y + 1) * w + x)) y++;
      const dest = y * w + x;
      if (noRest(dest)) badRest++;
      rocks.push(dest);
      drops.push(Math.abs(y - ry));
      floor = y;
    }
  }
  rocks.sort((a, b) => a - b);
  return { rocks, drops, badRest };
}

export function applyMove(P, st, i) {
  const alive = st.alive.slice();
  alive[i] = 0;
  const aliveCount = st.aliveCount - 1;
  let g = st.g;
  const flipped = [];
  const tr = P.rayTrig[i];
  for (let j = 0; j < tr.length; j++) { g ^= 1 << tr[j]; flipped.push(tr[j]); }
  const mid = { alive, aliveCount, g, rocks: st.rocks };
  const s = settle(P, mid);
  const drops = [];
  if (st.rocks.length) {
    const cols = new Set();
    for (let j = 0; j < st.rocks.length; j++) cols.add(st.rocks[j] % P.w);
    for (const x of cols) {
      const a = st.rocks.filter(r => r % P.w === x).sort((p, q) => q - p);
      const b = s.rocks.filter(r => r % P.w === x).sort((p, q) => q - p);
      for (let j = 0; j < a.length; j++) if (a[j] !== b[j]) drops.push({ from: a[j], to: b[j] });
    }
  }
  let moved = 0;
  for (let j = 0; j < s.drops.length; j++) if (s.drops[j] > 0) moved++;
  return { next: { alive, aliveCount, g, rocks: s.rocks }, moved, drops, flipped, badRest: s.badRest };
}

// Taşta basılı tutunca düşüş önizlemesi: altındaki yılan çıkarsa veya altındaki kapalı kapı açılırsa nereye düşeceğini hesaplar.
export function previewRockDrop(P, st, rockCell) {
  const { w, h } = P;
  if (!st.rocks.includes(rockCell)) return null;
  const x = rockCell % w, y = (rockCell / w) | 0;
  const below = y + 1 < h ? (y + 1) * w + x : -1;
  if (below < 0) return { from: rockCell, to: rockCell, kind: "floor" };
  const snake = new Int16Array(P.n).fill(-1);
  for (let i = 0; i < P.N; i++) if (st.alive[i]) {
    const cells = P.snakes[i].cells;
    for (let j = 0; j < cells.length; j++) snake[cells[j]] = i;
  }
  const closedGate = (c, g) => P.gateCh[c] >= 0 && !(g & (1 << P.gateCh[c]));
  let simSt = st, kind = "none";
  if (snake[below] >= 0) {
    const alive = st.alive.slice();
    alive[snake[below]] = 0;
    simSt = { alive, aliveCount: st.aliveCount - 1, g: st.g, rocks: st.rocks };
    kind = "snake";
  } else if (closedGate(below, st.g)) {
    simSt = { alive: st.alive, aliveCount: st.aliveCount, g: st.g | (1 << P.gateCh[below]), rocks: st.rocks };
    kind = "gate";
  } else {
    return { from: rockCell, to: rockCell, kind: "solid" };
  }
  const s = settle(P, simSt);
  const colBefore = st.rocks.filter(r => r % w === x).sort((a, b) => b - a);
  const colAfter = s.rocks.filter(r => r % w === x).sort((a, b) => b - a);
  const idx = colBefore.indexOf(rockCell);
  const to = idx >= 0 ? colAfter[idx] : rockCell;
  return { from: rockCell, to, kind };
}

// Hızlı (<1 ms) yapısal çıkmaz tespiti (3 kural, sıfır yanlış alarm):
//  1) no_moves: çıkabilecek hiç yılan kalmadı.
//  2) sealed_gate: kapalı bir kapı kalan bir yılanın çıkış yolunu kesiyor ve o kanalı açabilecek şalter yılanı kalmadı.
//  3) pinned_rock: bir taş kalan bir yılanın çıkış yoluna oturmuş ve altında artık hiç yılan veya kapalı kapı yok (daha aşağı inemez).
export function detectStructuralDeadlock(P, st) {
  if (st.aliveCount === 0) return null;
  const occ = occArrays(P, st);

  // Kural 1: hiç yasal hamle yok
  let hasLegal = false;
  for (let i = 0; i < P.N; i++) {
    if (st.alive[i] && checkExit(P, st, i, occ).exits) { hasLegal = true; break; }
  }
  if (!hasLegal) {
    return { kind: "no_moves", reason: "Çıkmaz: çıkabilecek hiç yılan kalmadı" };
  }

  // Kural 2: mühürlenmiş kapalı kapı
  for (let k = 0; k < P.channels.length; k++) {
    if (st.g & (1 << k)) continue; // açık
    const trigSnakes = P.chTriggerSnakes[k];
    let canFlip = false;
    for (let j = 0; j < trigSnakes.length; j++) {
      if (st.alive[trigSnakes[j]]) { canFlip = true; break; }
    }
    if (!canFlip) {
      const gateSnakes = P.chGateSnakes[k];
      for (let j = 0; j < gateSnakes.length; j++) {
        if (st.alive[gateSnakes[j]]) {
          return { kind: "sealed_gate", channel: k, snake: gateSnakes[j], reason: "Çıkmaz: kapalı kapıyı açacak şalter yılanı kalmadı" };
        }
      }
    }
  }

  // Kural 3: kalıcı olarak oturmuş taş (altında ne yılan gövdesi ne de kapalı kapı var)
  if (st.rocks.length) {
    const { w, h } = P;
    const pinned = new Uint8Array(P.n);
    const cols = new Set();
    for (let j = 0; j < st.rocks.length; j++) cols.add(st.rocks[j] % w);
    for (const x of cols) {
      let hasRemovableBelow = false;
      for (let y = h - 1; y >= 0; y--) {
        const c = y * w + x;
        if (occ.rock[c]) {
          if (!hasRemovableBelow) pinned[c] = 1;
        } else if (occ.snake[c]) {
          hasRemovableBelow = true;
        } else if (P.gateCh[c] >= 0 && !(st.g & (1 << P.gateCh[c]))) {
          hasRemovableBelow = true;
        } else if (P.trigCh[c] >= 0) {
          hasRemovableBelow = false; // şalter karesi kalıcı zemindir
        } else {
          hasRemovableBelow = true;
        }
      }
    }
    for (let i = 0; i < P.N; i++) {
      if (!st.alive[i]) continue;
      const ray = P.rays[i];
      for (let k = 0; k < ray.length; k++) {
        if (pinned[ray[k]]) {
          return { kind: "pinned_rock", cell: ray[k], snake: i, reason: "Çıkmaz: taş bir yılanın çıkış yoluna kalıcı olarak oturdu" };
        }
      }
    }
  }

  return null;
}

// Hızlı ipucu: önce P.solution'daki şu an çıkabilen ve yapısal çıkmaza sokmayan ilk yılanı seçer;
// yoksa yapısal çıkmaza sokmayan herhangi bir yasal yılanı döndürür.
export function suggestHint(P, st) {
  const occ = occArrays(P, st);
  const legal = legalMoves(P, st, occ);
  if (!legal.length) return -1;
  const legalSet = new Set(legal);
  if (P.solution) {
    for (let j = 0; j < P.solution.length; j++) {
      const id = P.solution[j];
      if (!legalSet.has(id)) continue;
      const nx = applyMove(P, st, id).next;
      if (!detectStructuralDeadlock(P, nx)) return id;
    }
  }
  for (let j = 0; j < legal.length; j++) {
    const id = legal[j];
    const nx = applyMove(P, st, id).next;
    if (!detectStructuralDeadlock(P, nx)) return id;
  }
  return legal[0];
}

export const safeHintMove = suggestHint;

export function staticAudit(P) {
  const v = { multiTrigger: 0, floatingStart: 0, overlap: 0, triggerPerSnake: P.rayTrig.map(t => t.length) };
  for (const t of P.rayTrig) if (t.length > 1) v.multiTrigger++;
  const s = settle(P, P.init);
  v.floatingStart = s.drops.filter(d => d > 0).length;
  v.startRockOnGateOrTrigger = P.rocks0.filter(r => P.gateCh[r] >= 0 || P.trigCh[r] >= 0).length + s.badRest;
  const snakeCells = new Set();
  P.snakes.forEach(sn => sn.cells.forEach(c => snakeCells.add(c)));
  for (const r of P.rocks0) if (snakeCells.has(r) || P.gateCh[r] >= 0 || P.trigCh[r] >= 0) v.overlap++;
  for (let c = 0; c < P.n; c++) if (P.gateCh[c] >= 0 && (snakeCells.has(c) || P.trigCh[c] >= 0)) v.overlap++;
  for (let c = 0; c < P.n; c++) if (P.trigCh[c] >= 0 && snakeCells.has(c)) v.overlap++;
  return v;
}

export function replaySolution(P, solution) {
  const sol = solution || P.solution;
  if (!Array.isArray(sol) || sol.length !== P.N) {
    return { ok: false, reason: "invalid_solution_length", steps: 0, maxMoved: 0, badRest: 0, gateOpenRockDrops: 0 };
  }
  let cur = cloneState(P.init);
  let maxMoved = 0, badRest = 0, gateOpenRockDrops = 0;
  for (let step = 0; step < sol.length; step++) {
    const id = sol[step];
    const ex = checkExit(P, cur, id);
    if (!ex.exits) return { ok: false, reason: "illegal_step_" + step + "_" + ex.reason, steps: step, maxMoved, badRest, gateOpenRockDrops };
    const r = applyMove(P, cur, id);
    if (r.moved > maxMoved) maxMoved = r.moved;
    badRest += r.badRest;
    for (const d of r.drops) {
      const x = d.from % P.w, y0 = (d.from / P.w) | 0, y1 = (d.to / P.w) | 0;
      if (y0 + 1 <= y1) {
        const c = (y0 + 1) * P.w + x, k = P.gateCh[c];
        if (k >= 0 && !(cur.g & (1 << k)) && (r.next.g & (1 << k))) gateOpenRockDrops++;
      }
    }
    cur = r.next;
  }
  return { ok: cur.aliveCount === 0 && badRest === 0, wins: cur.aliveCount === 0, steps: sol.length, maxMoved, badRest, gateOpenRockDrops };
}

export function colorizeSnakes(w, h, snakes) {
  const n = w * h, occ = new Int16Array(n).fill(-1);
  snakes.forEach((s, i) => { for (const c of s.cells) occ[c] = i; });
  const adj = snakes.map(() => new Set());
  for (let c = 0; c < n; c++) {
    const a = occ[c]; if (a < 0) continue;
    const x = c % w, y = (c / w) | 0;
    if (x + 1 < w && occ[c + 1] >= 0 && occ[c + 1] !== a) { adj[a].add(occ[c + 1]); adj[occ[c + 1]].add(a); }
    if (y + 1 < h && occ[c + w] >= 0 && occ[c + w] !== a) { adj[a].add(occ[c + w]); adj[occ[c + w]].add(a); }
  }
  const cols = new Int8Array(snakes.length).fill(-1);
  for (let i = 0; i < snakes.length; i++) {
    const used = new Set();
    for (const j of adj[i]) if (cols[j] >= 0) used.add(cols[j]);
    let pick = i % 6;
    for (let k = 0; k < 6; k++) { const c = (i + k) % 6; if (!used.has(c)) { pick = c; break; } }
    cols[i] = pick;
  }
  return snakes.map((s, i) => ({ ...s, color: cols[i] }));
}
