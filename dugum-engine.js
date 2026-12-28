// Vamoose Kitap II: Düğüm — büyük tahta kural motoru (60–200+ yılan, <1 ms hamle & yapısal çıkmaz tespiti).
// Geometri Vamoose rules.js ile aynı: hücre = y*w + x, yılanın son hücresi kafa,
// çıkış ışını kafadan dir yönünde düz olarak tahta kenarına kadar gider.
// Kurallar:
//  - Kapı: kanal = şalter (tetik) kareleri + bağlı kapı kareleri. Bir yılan çıkarken ışını
//    şalter karesinden geçerse kanaldaki tüm kapılar durum değiştirir (açık <-> kapalı).
//  - Düşen taş: taş; alt kenar, başka taş, yılan gövdesi, KAPALI kapı ya da şalter karesi üstünde durur.
//    AÇIK kapıdan taş aşağı geçer. Kapı açılınca üstündeki taş düşer. Taş kapı/şalter karesinde duramaz.
//  - Kazanma: hiç yılan kalmayınca (taşlar tahtada kalabilir).
//  - Makas (Yılan Ustası II, isteğe bağlı level.switches = [{cell, a, b, start}]): iki yönlü kare. Çıkış yolu makasa
//    gelen yılan makasın o anki yönüne döner. Yolun tamamı tahta dışına açıksa yılan çıkar ve geçtiği her makas öbür
//    yöne döner; yol kapalıysa (yılan, taş, kapalı kapı, döngü) hiçbir makas dönmez. Taş makas karesinde duramaz
//    (makas zemin sayılır). Makassız bölümlerde (Kitap II) aşağıdaki özgün kod yolları aynen çalışır.

export const DIRS = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };

export function cloneState(st) {
  return {
    alive: st.alive.slice(),
    aliveCount: st.aliveCount,
    g: st.g,
    rocks: st.rocks.slice(),
    ...(st.m !== undefined ? { m: st.m } : {})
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
  P.hasSw = false;
  if (Array.isArray(level.switches) && level.switches.length) prepareSwitches(P, level);
  return P;
}

export function isWin(st) { return st.aliveCount === 0; }

export function stateKey(st) {
  let bits = "";
  for (let i = 0; i < st.alive.length; i++) bits += st.alive[i] ? "1" : "0";
  return bits + "|" + st.g + "|" + st.rocks.join(",") + (st.m !== undefined ? "|" + st.m : "");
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
  if (P.hasSw) return tracePath(P, st, i, occ);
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
  const solid = c => snake[c] || closedGate(c) || P.trigCh[c] >= 0 || (P.hasSw && P.swAt[c] >= 0);
  const noRest = c => P.gateCh[c] >= 0 || P.trigCh[c] >= 0 || (P.hasSw && P.swAt[c] >= 0);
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
  if (P.hasSw) return applyMoveSw(P, st, i);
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
  if (P.hasSw) return detectSw(P, st);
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
  if (P.hasSw) return suggestHintSw(P, st);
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
  if (P.hasSw) for (const s of P.sw) if (snakeCells.has(s.cell) || P.gateCh[s.cell] >= 0 || P.trigCh[s.cell] >= 0 || P.rocks0.includes(s.cell)) v.overlap++;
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

// ======================= Makas (Yılan Ustası II) =======================
export const OPP = { U: "D", D: "U", L: "R", R: "L" };
export function swDir(P, st, k) { return ((st.m | 0) >> k) & 1 ? P.sw[k].b : P.sw[k].a; }

function prepareSwitches(P, level) {
  const sw = level.switches;
  P.hasSw = true;
  P.sw = sw.map(s => ({ cell: s.cell, a: s.a, b: s.b }));
  P.swAt = new Int16Array(P.n).fill(-1);
  sw.forEach((s, k) => { P.swAt[s.cell] = k; });
  let m0 = 0; sw.forEach((s, k) => { if (s.start) m0 |= 1 << k; });
  P.m0 = m0; P.init.m = m0;
  // Statik erişim: her yılanın tüm makas dallarındaki kareler (yılan/taş/kapı yok sayılır). Çıkmaz tespitinde
  // "bu makası / şalteri başka bir yılan hâlâ çevirebilir mi" sorusu için üst küme olarak kullanılır.
  P.reachSwMask = new Array(P.N).fill(0); P.reachTrigMask = new Array(P.N).fill(0);
  P.swSnakes = P.sw.map(() => []);
  for (let i = 0; i < P.N; i++) {
    let swm = 0, trm = 0, steps = 0;
    const s = P.snakes[i], head = s.cells[s.cells.length - 1];
    const walk = (x, y, d, seen) => {
      for (;;) {
        if (++steps > 50000) return;
        const dv = DIRS[d]; x += dv[0]; y += dv[1];
        if (x < 0 || y < 0 || x >= P.w || y >= P.h) return;
        const c = y * P.w + x;
        if (P.trigCh[c] >= 0) trm |= 1 << P.trigCh[c];
        const k = P.swAt[c];
        if (k >= 0) {
          if (seen & (1 << k)) return;
          swm |= 1 << k; seen |= 1 << k;
          walk(x, y, P.sw[k].a, seen);
          d = P.sw[k].b;
        }
      }
    };
    walk(head % P.w, (head / P.w) | 0, s.dir, 0);
    P.reachSwMask[i] = swm; P.reachTrigMask[i] = trm;
    for (let k = 0; k < P.sw.length; k++) if (swm & (1 << k)) P.swSnakes[k].push(i);
  }
  const occ0 = occArrays(P, P.init);
  const paths = P.snakes.map((_, i) => tracePath(P, P.init, i, occ0));
  P.rays = paths.map(p => p.cells);           // başlangıç yolları (yalnız bilgi/uyumluluk)
  P.rayTrig = paths.map(p => p.trig.slice());
}

// Dinamik çıkış yolu: makaslarda o anki yöne döner. Aynı makasa ikinci kez gelmek = döngü (kapalı).
export function tracePath(P, st, i, occ) {
  const { w, h } = P, s = P.snakes[i], head = s.cells[s.cells.length - 1];
  let x = head % w, y = (head / w) | 0, d = s.dir, seen = 0;
  const cells = [], sws = [], trig = [];
  const m = st.m | 0;
  for (let guard = 0; guard < 4 * P.n; guard++) {
    const dv = DIRS[d]; x += dv[0]; y += dv[1];
    if (x < 0 || y < 0 || x >= w || y >= h) return { exits: true, cells, sws, trig, exitDir: d };
    const c = y * w + x; cells.push(c);
    if (occ.snake[c]) return { exits: false, reason: P.snakeAt[c] === i ? "self" : "snake", blockedBy: c, blockerId: P.snakeAt[c], cells, sws, trig };
    if (occ.rock[c]) return { exits: false, reason: "rock", blockedBy: c, cells, sws, trig };
    const gc = P.gateCh[c];
    if (gc >= 0 && !(st.g & (1 << gc))) return { exits: false, reason: "gate", blockedBy: c, gateChannel: gc, cells, sws, trig };
    if (P.trigCh[c] >= 0) trig.push(P.trigCh[c]);
    const k = P.swAt[c];
    if (k >= 0) {
      if (seen & (1 << k)) return { exits: false, reason: "loop", blockedBy: c, cells, sws, trig };
      seen |= 1 << k; sws.push(k); d = (m >> k) & 1 ? P.sw[k].b : P.sw[k].a;
    }
  }
  return { exits: false, reason: "loop", blockedBy: -1, cells, sws, trig };
}

function applyMoveSw(P, st, i) {
  const ex = tracePath(P, st, i, occArrays(P, st));
  const alive = st.alive.slice();
  alive[i] = 0;
  const aliveCount = st.aliveCount - 1;
  let g = st.g, m = st.m | 0;
  const flipped = [], swFlipped = [];
  if (ex.exits) { // makas ve şalter yalnız gerçek çıkışta döner
    for (const t of ex.trig) { g ^= 1 << t; flipped.push(t); }
    for (const k of ex.sws) { m ^= 1 << k; swFlipped.push(k); }
  }
  const s = settle(P, { alive, aliveCount, g, rocks: st.rocks });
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
  return { next: { alive, aliveCount, g, rocks: s.rocks, m }, moved, drops, flipped, swFlipped, badRest: s.badRest, path: ex };
}

// Makaslı çıkmaz tespiti (yanlış alarm yok):
//  1) no_moves: çıkabilecek yılan yok.
//  2) Kalan bir yılanın OLASI tüm yolları kalıcı engele çıkıyor. Olası yollar: başka bir yılanın hâlâ çevirebileceği
//     makasta iki dal da denenir; kimsenin çeviremeyeceği makasta yalnız o anki yön. Kalıcı engel: yılanın kendi
//     gövdesi, döngü, kalıcı oturmuş taş, kimsenin açamayacağı kapalı kapı. Diğer yılanlar ve oynak taşlar geçici sayılır.
function detectSw(P, st) {
  const occ = occArrays(P, st);
  let hasLegal = false;
  for (let i = 0; i < P.N; i++) if (st.alive[i] && tracePath(P, st, i, occ).exits) { hasLegal = true; break; }
  if (!hasLegal) return { kind: "no_moves", reason: "Çıkmaz: çıkabilecek hiç yılan kalmadı" };
  const nS = P.sw.length, nC = P.channels.length;
  const swCnt = new Int16Array(nS), trCnt = new Int16Array(Math.max(1, nC));
  for (let i = 0; i < P.N; i++) if (st.alive[i]) {
    const sm = P.reachSwMask[i], tm = P.reachTrigMask[i];
    for (let k = 0; k < nS; k++) if (sm & (1 << k)) swCnt[k]++;
    for (let k = 0; k < nC; k++) if (tm & (1 << k)) trCnt[k]++;
  }
  const pinned = new Uint8Array(P.n);
  if (st.rocks.length) {
    const { w, h } = P, cols = new Set();
    for (const r of st.rocks) cols.add(r % w);
    for (const x of cols) {
      let rem = false;
      for (let y = h - 1; y >= 0; y--) {
        const c = y * w + x;
        if (occ.rock[c]) { if (!rem) pinned[c] = 1; }
        else if (occ.snake[c]) rem = true;
        else if (P.gateCh[c] >= 0 && !(st.g & (1 << P.gateCh[c]))) rem = true;
        else if (P.trigCh[c] >= 0 || P.swAt[c] >= 0) rem = false; // şalter ve makas kalıcı zemin
        else rem = true;
      }
    }
  }
  const m = st.m | 0;
  for (let i = 0; i < P.N; i++) {
    if (!st.alive[i]) continue;
    const ownS = P.reachSwMask[i], ownT = P.reachTrigMask[i];
    let kinds = 0, steps = 0;
    const s = P.snakes[i], head = s.cells[s.cells.length - 1];
    const walk = (x, y, d, seen, fixed) => {
      for (;;) {
        if (++steps > 20000) return true; // emin değilsek çıkmaz deme
        const dv = DIRS[d]; x += dv[0]; y += dv[1];
        if (x < 0 || y < 0 || x >= P.w || y >= P.h) return true;
        const c = y * P.w + x;
        if (occ.snake[c] && P.snakeAt[c] === i) { kinds |= 8 | (fixed ? 1 : 0); return false; }
        if (pinned[c]) { kinds |= 2 | (fixed ? 1 : 0); return false; }
        const gc = P.gateCh[c];
        if (gc >= 0 && !(st.g & (1 << gc)) && trCnt[gc] - ((ownT >> gc) & 1) <= 0) { kinds |= 4 | (fixed ? 1 : 0); return false; }
        const k = P.swAt[c];
        if (k >= 0) {
          if (seen & (1 << k)) { kinds |= 8 | (fixed ? 1 : 0); return false; }
          seen |= 1 << k;
          if (swCnt[k] - ((ownS >> k) & 1) > 0) { if (walk(x, y, P.sw[k].a, seen, fixed)) return true; d = P.sw[k].b; }
          else { d = (m >> k) & 1 ? P.sw[k].b : P.sw[k].a; fixed = true; }
        }
      }
    };
    if (walk(head % P.w, (head / P.w) | 0, s.dir, 0, false)) continue;
    if (kinds & 1) return { kind: "sealed_switch", snake: i, reason: "Çıkmaz: makası çevirecek yılan kalmadı, bir yılanın yolu kalıcı kapandı" };
    if (kinds & 2) return { kind: "pinned_rock", snake: i, reason: "Çıkmaz: taş bir yılanın çıkış yoluna kalıcı olarak oturdu" };
    if (kinds & 4) return { kind: "sealed_gate", snake: i, reason: "Çıkmaz: kapalı kapıyı açacak şalter yılanı kalmadı" };
    return { kind: "dead_path", snake: i, reason: "Çıkmaz: bir yılanın yolu kalıcı olarak kapandı" };
  }
  return null;
}

// Çözücü: güvenli hamleleri (makas/şalterden geçmeyen, taş düşürmeyen) topluca uygular, kalan hamlelerde
// geri izlemeli arama yapar. Dönüş: çıkış sırası (dizi) ya da null. Oyun (ipucu) ve üretici (gen3) ortak kullanır.
// Yılanın bir hücresinin üstünde (aynı sütunda, yukarıda) taş var mı? Yoksa taşlar bu hücrelere asla inemez.
export function underRock(P, st, i) {
  const cs = P.snakes[i].cells;
  for (let j = 0; j < cs.length; j++) { const x = cs[j] % P.w, y = (cs[j] / P.w) | 0; for (const r of st.rocks) if (r % P.w === x && ((r / P.w) | 0) < y) return true; }
  return false;
}
// Yılanın bir hücresinin hemen üstünde taş var mı (çıkarsa o taş hemen düşer)?
function rockOnTop(P, i, occ) { const cs = P.snakes[i].cells; for (let j = 0; j < cs.length; j++) { const u = cs[j] - P.w; if (u >= 0 && occ.rock[u]) return true; } return false; }
// o.relaxed: taşlı bölümde "şimdi taş düşürmeyen" hamleleri de güvenli say (hızlı çözüm bulur, ama tükenmesi kanıt değildir).
export function solveFrom(P, st0, o = {}) {
  const deadline = o.deadline || (Date.now() + (o.budgetMs || 1000));
  const maxNodes = o.maxNodes || 1e9, rng = o.rng || null, relaxed = !!o.relaxed;
  const memo = new Set(), seq = [];
  let nodes = 0;
  const stats = o.stats || {};
  // Güvenli kapanış: makas/şalterden geçmeyen ve taşla ilişkisi olmayan yılanlar yerinde (kopyasız) çıkarılır.
  const closure = (st0) => {
    let st = null; const moves = [];
    const occ = occArrays(P, st0);
    for (;;) {
      let prog = false;
      const cur = st || st0;
      for (let i = 0; i < P.N; i++) {
        if (!cur.alive[i]) continue;
        if (!P.hasSw && P.rayTrig[i].length) continue;
        const ex = checkExit(P, cur, i, occ);
        if (!ex.exits) continue;
        if (P.hasSw && (ex.sws.length || ex.trig.length)) continue;
        if (cur.rocks.length && (relaxed ? rockOnTop(P, i, occ) : underRock(P, cur, i))) continue;
        if (!st) st = cloneState(st0);
        st.alive[i] = 0; st.aliveCount--; moves.push(i); prog = true;
        const cs = P.snakes[i].cells; for (let j = 0; j < cs.length; j++) occ.snake[cs[j]] = 0;
      }
      if (!prog) return { st: st || st0, moves };
    }
  };
  // Geri izleme: çocuklar kapanış sonrası kalan yılan sayısına göre sıralanır (en çok açan önce).
  const dfs = (st) => {
    if (st.aliveCount === 0) return true;
    if (++nodes > maxNodes || Date.now() > deadline) { stats.timedOut = true; return false; }
    const key = stateKey(st);
    if (memo.has(key)) return false;
    memo.add(key);
    if (detectStructuralDeadlock(P, st)) return false;
    const kids = [];
    for (const i of legalMoves(P, st)) {
      const r = applyMove(P, st, i);
      if (r.badRest) continue;
      const c = closure(r.next);
      kids.push({ i, st: c.st, moves: c.moves, score: c.st.aliveCount + (rng ? rng() * (o.noise || 0.5) : 0) });
    }
    kids.sort((a, b) => a.score - b.score);
    for (const k of kids) {
      const len = seq.length;
      seq.push(k.i); for (const q of k.moves) seq.push(q);
      if (dfs(k.st)) return true;
      seq.length = len;
      if (stats.timedOut) return false;
    }
    return false;
  };
  const c0 = closure(cloneState(st0));
  for (const q of c0.moves) seq.push(q);
  const ok = dfs(c0.st);
  stats.nodes = nodes;
  return ok ? seq.slice() : null;
}

function suggestHintSw(P, st) {
  const occ = occArrays(P, st);
  const legal = legalMoves(P, st, occ);
  if (!legal.length) return -1;
  const legalSet = new Set(legal);
  // 1) Kayıtlı çözüm yolundaysak sıradaki hamle
  if (P.solution && P.solution.length === P.N) {
    const done = P.N - st.aliveCount;
    let cur = cloneState(P.init);
    for (let j = 0; j < done; j++) cur = applyMove(P, cur, P.solution[j]).next;
    const nx = P.solution[done];
    if (stateKey(cur) === stateKey(st) && legalSet.has(nx)) return nx;
  }
  // 2) Bulunduğun durumdan kısa çözüm araması
  const sol = st.rocks.length ? solveRestarts(P, st, { budgetMs: 400 }) : solveFrom(P, st, { budgetMs: 300 });
  if (sol && sol.length && legalSet.has(sol[0])) return sol[0];
  // 3) Yedek: yapısal çıkmaza sokmayan ilk yasal yılan
  for (const id of legal) if (!detectSw(P, applyMove(P, st, id).next)) return id;
  return legal[0];
}

// Derin çıkmaz (yalnız makaslı bölümler): yapısal kurallar bir şey bulmazsa kısa bütçeli çözücü çalışır.
// Güvenli-hamle kapanışı kesin güvenli olduğu için, arama süre dolmadan tükenirse durum gerçekten çözülemez.
// Süre dolarsa "çıkmaz yok" denir (yanlış alarm yok).
// Rastgele yeniden başlatmalı arama (çözüm bulmak için; tükenmesi kanıt değildir).
export function solveRestarts(P, st, o = {}) {
  const deadline = o.deadline || (Date.now() + (o.budgetMs || 500));
  let a = 0x9e3779b9 ^ (st.aliveCount * 7919);
  const rng = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let k = 0; Date.now() < deadline; k++) {
    const sol = solveFrom(P, st, { deadline, relaxed: o.relaxed !== false, maxNodes: 150 * Math.pow(1.6, k), rng: k ? rng : null, noise: 4 });
    if (sol) return sol;
  }
  return null;
}
export function detectDeadlockDeep(P, st, budgetMs = 150, out = {}) {
  out.solved = false;
  const dl = detectStructuralDeadlock(P, st);
  if (dl || !P.hasSw || st.aliveCount === 0) return dl;
  const t0 = Date.now();
  const s1 = {};
  let sol = null, timedOut = true;
  if (st.rocks.length) {
    // taşlı: önce hızlı çözüm (yeniden başlatmalı), sonra kalan sürede kesin (kanıt verebilen) arama
    sol = solveRestarts(P, st, { deadline: t0 + budgetMs * 0.5 });
    if (!sol) { const s2 = {}; sol = solveFrom(P, st, { deadline: t0 + budgetMs, stats: s2 }); timedOut = !!s2.timedOut; }
  } else {
    sol = solveFrom(P, st, { budgetMs, stats: s1 }); timedOut = !!s1.timedOut;
  }
  out.solved = !!sol; out.timedOut = timedOut;
  if (sol || timedOut) return null;
  return { kind: "unsolvable", reason: "Çıkmaz: bu makas sırasıyla bölüm artık bitmez" };
}

// Güvenli hamle: makas/şalterden geçmeyen ve hiçbir taşın altında olmayan çıkış. Çözülebilir bir durumdan
// güvenli hamleyle yine çözülebilir bir duruma geçilir (oyun derin denetimi yalnız riskli hamlelerde çalıştırır).
export function isSafeMove(P, st, i, ex) {
  ex = ex || checkExit(P, st, i);
  if (!ex.exits) return false;
  if (P.hasSw ? (ex.sws.length || ex.trig.length) : P.rayTrig[i].length) return false;
  return !(st.rocks.length && underRock(P, st, i));
}
