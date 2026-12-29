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

//  - Portal (Efsane I, isteğe bağlı level.portals = [[a1, a2], ...], en fazla 4 çift): boş eş kareler. Çıkış yolu bir portal
//    karesine basan yılan anında eşine ışınlanır ve aynı yönde devam eder. Aynı portala aynı yönde ikinci kez gelmek = döngü
//    (kapalı). Portal karesinde yılan/taş/kapı/şalter/makas olmaz; taş portal karesinde duramaz ve içinden geçemez (zemin).
//  - Bomba yılan (Efsane I, isteğe bağlı snake.timer = k): başka bir yılan her çıktığında kalan tüm bomba sayaçları 1 azalır;
//    sayaç 0'a inince bomba yılan patlar (çıkmaz). Sayaç >= 1 iken bomba yılanın kendisi çıkarsa temizlenir.
//    Sayaç durumdan türetilir: kalan = timer - (N - aliveCount). Geri alma / "Çıkmazdan dön" sayaçları kendiliğinden geri getirir.
//  Portallı ya da bombalı bölümler makaslı (dinamik yol) kod yolunu kullanır (P.hasSw = true, makas listesi boş olabilir).
export const DIRS = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
const DI = { U: 0, R: 1, D: 2, L: 3 };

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
  P.hasSw = false; P.portalTo = null; P.hasBomb = false; P.timer = null; P.bombIds = [];
  const portals = Array.isArray(level.portals) ? level.portals : [];
  if (portals.length) {
    P.portals = portals.map(p => [p[0], p[1]]);
    P.portalTo = new Int32Array(n).fill(-1); P.portalId = new Int16Array(n).fill(-1);
    portals.forEach((p, k) => { P.portalTo[p[0]] = p[1]; P.portalTo[p[1]] = p[0]; P.portalId[p[0]] = 2 * k; P.portalId[p[1]] = 2 * k + 1; });
  }
  if (snakes.some(s => s.timer > 0)) {
    P.hasBomb = true; P.timer = Int16Array.from(snakes, s => (s.timer > 0 ? s.timer : 0));
    snakes.forEach((s, i) => { if (s.timer > 0) P.bombIds.push(i); });
  }
  if ((Array.isArray(level.switches) && level.switches.length) || P.portalTo || P.hasBomb) prepareSwitches(P, level);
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
  const portal = c => P.portalTo !== null && P.portalTo !== undefined && P.portalTo[c] >= 0;
  const solid = c => snake[c] || closedGate(c) || P.trigCh[c] >= 0 || (P.hasSw && P.swAt[c] >= 0) || portal(c);
  const noRest = c => P.gateCh[c] >= 0 || P.trigCh[c] >= 0 || (P.hasSw && P.swAt[c] >= 0) || portal(c);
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
  if (P.hasBomb) { const bd = bombDeadlock(P, st); if (bd) return bd; }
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
  if (P.portalTo) for (const [a, b] of P.portals) for (const c of [a, b]) if (a === b || snakeCells.has(c) || P.gateCh[c] >= 0 || P.trigCh[c] >= 0 || P.swAt[c] >= 0 || P.rocks0.includes(c)) v.overlap++;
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
    if (r.exploded && r.exploded.length) return { ok: false, reason: "bomb_step_" + step, steps: step, maxMoved, badRest, gateOpenRockDrops };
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
  const sw = level.switches || [];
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
    const walk = (x, y, d, seen, ps = 0) => {
      for (;;) {
        if (++steps > 50000) return;
        const dv = DIRS[d]; x += dv[0]; y += dv[1];
        if (x < 0 || y < 0 || x >= P.w || y >= P.h) return;
        const c = y * P.w + x;
        if (P.portalTo && P.portalTo[c] >= 0) { const pb = 1 << ((P.portalId[c] * 4 + DI[d]) & 31); if (ps & pb) return; ps |= pb; const pt = P.portalTo[c]; x = pt % P.w; y = (pt / P.w) | 0; continue; }
        if (P.trigCh[c] >= 0) trm |= 1 << P.trigCh[c];
        const k = P.swAt[c];
        if (k >= 0) {
          if (seen & (1 << k)) return;
          swm |= 1 << k; seen |= 1 << k;
          walk(x, y, P.sw[k].a, seen, ps);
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
  let x = head % w, y = (head / w) | 0, d = s.dir, seen = 0, ps = 0;
  const cells = [], sws = [], trig = [], ports = [];
  const m = st.m | 0;
  for (let guard = 0; guard < 4 * P.n; guard++) {
    const dv = DIRS[d]; x += dv[0]; y += dv[1];
    if (x < 0 || y < 0 || x >= w || y >= h) return { exits: true, cells, sws, trig, ports, exitDir: d };
    const c = y * w + x; cells.push(c);
    if (P.portalTo && P.portalTo[c] >= 0) {
      const pb = 1 << ((P.portalId[c] * 4 + DI[d]) & 31);
      if (ps & pb) return { exits: false, reason: "loop", blockedBy: c, cells, sws, trig, ports };
      ps |= pb; ports.push(P.portalId[c] >> 1); const pt = P.portalTo[c]; cells.push(pt); x = pt % w; y = (pt / w) | 0; continue;
    }
    if (occ.snake[c]) return { exits: false, reason: P.snakeAt[c] === i ? "self" : "snake", blockedBy: c, blockerId: P.snakeAt[c], cells, sws, trig, ports };
    if (occ.rock[c]) return { exits: false, reason: "rock", blockedBy: c, cells, sws, trig, ports };
    const gc = P.gateCh[c];
    if (gc >= 0 && !(st.g & (1 << gc))) return { exits: false, reason: "gate", blockedBy: c, gateChannel: gc, cells, sws, trig, ports };
    if (P.trigCh[c] >= 0) trig.push(P.trigCh[c]);
    const k = P.swAt[c];
    if (k >= 0) {
      if (seen & (1 << k)) return { exits: false, reason: "loop", blockedBy: c, cells, sws, trig, ports };
      seen |= 1 << k; sws.push(k); d = (m >> k) & 1 ? P.sw[k].b : P.sw[k].a;
    }
  }
  return { exits: false, reason: "loop", blockedBy: -1, cells, sws, trig, ports };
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
  const exploded = [];
  if (P.hasBomb) { const used = P.N - aliveCount; for (const b of P.bombIds) if (alive[b] && P.timer[b] - used <= 0) exploded.push(b); }
  return { next: { alive, aliveCount, g, rocks: s.rocks, m }, moved, drops, flipped, swFlipped, badRest: s.badRest, path: ex, exploded };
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
        else if (P.trigCh[c] >= 0 || P.swAt[c] >= 0 || (P.portalTo && P.portalTo[c] >= 0)) rem = false; // şalter, makas ve portal kalıcı zemin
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
    const walk = (x, y, d, seen, fixed, ps = 0) => {
      for (;;) {
        if (++steps > 20000) return true; // emin değilsek çıkmaz deme
        const dv = DIRS[d]; x += dv[0]; y += dv[1];
        if (x < 0 || y < 0 || x >= P.w || y >= P.h) return true;
        const c = y * P.w + x;
        if (P.portalTo && P.portalTo[c] >= 0) { const pb = 1 << ((P.portalId[c] * 4 + DI[d]) & 31); if (ps & pb) { kinds |= 8 | (fixed ? 1 : 0); return false; } ps |= pb; const pt = P.portalTo[c]; x = pt % P.w; y = (pt / P.w) | 0; continue; }
        if (occ.snake[c] && P.snakeAt[c] === i) { kinds |= 8 | (fixed ? 1 : 0); return false; }
        if (pinned[c]) { kinds |= 2 | (fixed ? 1 : 0); return false; }
        const gc = P.gateCh[c];
        if (gc >= 0 && !(st.g & (1 << gc)) && trCnt[gc] - ((ownT >> gc) & 1) <= 0) { kinds |= 4 | (fixed ? 1 : 0); return false; }
        const k = P.swAt[c];
        if (k >= 0) {
          if (seen & (1 << k)) { kinds |= 8 | (fixed ? 1 : 0); return false; }
          seen |= 1 << k;
          if (swCnt[k] - ((ownS >> k) & 1) > 0) { if (walk(x, y, P.sw[k].a, seen, fixed, ps)) return true; d = P.sw[k].b; }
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

// ---- Kısmi sıra indirgemesi (stubborn set, yalnız makaslı bölümler) ----
// Her düğümde yalnız birbirini etkileyebilen hamlelerden oluşan bir "inatçı küme" açılır. Kural: kümedeki açık hamleyi
// etkileyebilecek (yolunu kapatabilecek: makas çevirme, kapı kapama, taş düşürme; ya da aynı sütunda taş oynatma)
// her yılan kümeye girer; kapalı hamle için onu açabilecek her yılan (engelleyen yılan, yol önündeki makası çevirebilen,
// taşı oynatabilen, kapıyı açabilen) kümeye girer. Bu, son durumların (kazanma dahil) erişilebilirliğini korur
// (Valmari D0-D2): çözüm varsa indirgenmiş aramada da bulunur, tükenirse durum gerçekten çözülemez.
function prepPOR(P) {
  if (P._por) return P._por;
  const { w, h, n, N } = P;
  const reachersAt = Array.from({ length: n }, () => []);
  const wild = [];
  for (let i = 0; i < N; i++) {
    const s = P.snakes[i], head = s.cells[s.cells.length - 1];
    const seenC = new Uint8Array(n); let steps = 0, over = false;
    const walk = (x, y, d, seen, ps = 0) => {
      for (;;) {
        if (++steps > 200000) { over = true; return; }
        const dv = DIRS[d]; x += dv[0]; y += dv[1];
        if (x < 0 || y < 0 || x >= w || y >= h) return;
        const c = y * w + x;
        if (!seenC[c]) { seenC[c] = 1; reachersAt[c].push(i); }
        if (P.portalTo && P.portalTo[c] >= 0) { const pb = 1 << ((P.portalId[c] * 4 + DI[d]) & 31); if (ps & pb) return; ps |= pb; const pt = P.portalTo[c]; if (!seenC[pt]) { seenC[pt] = 1; reachersAt[pt].push(i); } x = pt % P.w; y = (pt / P.w) | 0; continue; }
        const k = P.swAt[c];
        if (k >= 0) {
          if (seen & (1 << k)) return;
          seen |= 1 << k;
          walk(x, y, P.sw[k].a, seen, ps);
          if (over) return;
          d = P.sw[k].b;
        }
      }
    };
    walk(head % w, (head / w) | 0, s.dir, 0);
    if (over) wild.push(i);
  }
  const nC = P.channels.length;
  const trigSnakes = Array.from({ length: nC }, () => []);
  for (let i = 0; i < N; i++) for (let k = 0; k < nC; k++) if (P.reachTrigMask[i] & (1 << k)) trigSnakes[k].push(i);
  const gateCells = P.channels.map(ch => ch.gates.map(g => g.cell));
  return (P._por = { reachersAt, wild, trigSnakes, gateCells });
}

// Dönüş: açılacak hamleler [{i, r}] (r = applyMove sonucu; taşı kapı/şalter karesine oturtan hamleler elenmiş).
export function stubbornMoves(P, st, occ) {
  const X = prepPOR(P), { w, h, N } = P;
  occ = occ || occArrays(P, st);
  const paths = new Array(N), legal = [];
  for (let i = 0; i < N; i++) if (st.alive[i]) { const p = tracePath(P, st, i, occ); paths[i] = p; if (p.exits) legal.push(i); }
  const res = new Map();
  const enabled = [];
  for (const i of legal) { const r = applyMove(P, st, i); res.set(i, r); if (!r.badRest) enabled.push(i); }
  if (enabled.length <= 1) return enabled.map(i => ({ i, r: res.get(i) }));
  // Taş bölgesi: her taşın altından ilk kalıcı zemine (şalter/makas karesi ya da alt kenar) kadar olan kareler;
  // taş yalnız bu karelere inebilir (taşlar yalnız aşağı düşer, bölge zamanla yalnız küçülür).
  const zone = new Uint8Array(P.n);
  const zcols = new Set();
  for (const r of st.rocks) {
    const x = r % w; zcols.add(x);
    for (let y = ((r / w) | 0) + 1; y < h; y++) { const c = y * w + x; if (P.trigCh[c] >= 0 || P.swAt[c] >= 0 || (P.portalTo && P.portalTo[c] >= 0)) break; zone[c] = 1; }
  }
  const movers = new Array(w);
  // x sütununda bir taşı oynatabilecek yılanlar: bölgede gövdesi olan ya da bölgedeki bir kapıyı çevirebilen.
  const colMovers = x => {
    if (movers[x]) return movers[x];
    const out = [];
    if (zcols.has(x)) for (let y = 0; y < h; y++) {
      const c = y * w + x; if (!zone[c]) continue;
      const sid = P.snakeAt[c];
      if (sid >= 0 && st.alive[sid]) out.push(sid);
      const gc = P.gateCh[c];
      if (gc >= 0) for (const j of X.trigSnakes[gc]) out.push(j);
    }
    return (movers[x] = out);
  };
  const underTop = c => zone[c] === 1;
  const depsInto = (t, add) => {
    const p = paths[t];
    for (const j of X.wild) add(j);
    if (p.exits) {
      for (const k of p.sws) for (const j of P.swSnakes[k]) add(j);
      const cols = new Set();
      const tr = new Set(p.trig);
      for (const k of tr) for (const g of X.gateCells[k]) { for (const j of X.reachersAt[g]) add(j); if (underTop(g)) cols.add(g % w); }
      const cs = P.snakes[t].cells;
      for (let q = 0; q < cs.length; q++) if (underTop(cs[q])) cols.add(cs[q] % w);
      for (const c of p.cells) {
        const gc = P.gateCh[c];
        if (gc >= 0) for (const j of X.trigSnakes[gc]) add(j);
        if (underTop(c)) for (const j of colMovers(c % w)) add(j);
      }
      for (const x of cols) for (const j of colMovers(x)) add(j);
      // t'nin düşürdüğü taşların indiği kareler (sütun dışarıdan değişmedikçe aynı yere iner): oradan geçebilecek yılanlar
      const rr = res.get(t);
      if (rr) { for (const dd of rr.drops) for (const j of X.reachersAt[dd.to]) add(j); }
      else for (const x of cols) for (let y = 0; y < h; y++) { const c = y * w + x; if (zone[c] || st.rocks.includes(c)) for (const j of X.reachersAt[c]) add(j); }
    } else {
      for (const k of p.sws) for (const j of P.swSnakes[k]) add(j);
      if (p.reason === "snake") add(p.blockerId);
      else if (p.reason === "rock") { for (const j of colMovers(p.blockedBy % w)) add(j); }
      else if (p.reason === "gate") { for (const j of X.trigSnakes[p.gateChannel]) add(j); }
    }
  };
  const enSet = new Uint8Array(N); for (const i of enabled) enSet[i] = 1;
  let best = null, bestCnt = Infinity;
  const inT = new Uint8Array(N);
  for (const seed of enabled) {
    inT.fill(0);
    const work = [seed]; inT[seed] = 1;
    let cnt = 1, mark = [seed];
    const add = j => { if (!inT[j] && st.alive[j]) { inT[j] = 1; work.push(j); mark.push(j); if (enSet[j]) cnt++; } };
    let abort = false;
    while (work.length) { depsInto(work.pop(), add); if (cnt >= bestCnt) { abort = true; break; } }
    if (abort) continue;
    best = mark.filter(j => enSet[j]); bestCnt = cnt;
    if (cnt === 1) break;
  }
  if (!best) best = enabled;
  return best.map(i => ({ i, r: res.get(i) }));
}
// o.relaxed: taşlı bölümde "şimdi taş düşürmeyen" hamleleri de güvenli say (hızlı çözüm bulur, ama tükenmesi kanıt değildir).
export function solveFrom(P, st0, o = {}) {
  const deadline = o.deadline || (Date.now() + (o.budgetMs || 1000));
  const maxNodes = o.maxNodes || 1e9, rng = o.rng || null, relaxed = !!o.relaxed;
  const memo = new Set(), seq = [];
  let nodes = 0;
  const stats = o.stats || {};
  // Güvenli kapanış: makas/şalterden geçmeyen ve taşla ilişkisi olmayan yılanlar yerinde (kopyasız) çıkarılır.
  const useBP = P.hasBomb && !o.noBombPlan;
  const closure = (st0) => {
    if (P.hasBomb && bombsAlive(P, st0)) return { st: st0, moves: [] }; // bomba varken her çıkış sayacı azaltır: güvenli hamle yok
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
    const bAlive = P.hasBomb ? bombsAlive(P, st) : 0;
    if (bAlive && useBP) {
      // Bomba bölgesi durağansa (yolları makas/şalter/kapı/taştan geçmiyor) kesin çözüm: önce bölge en erken-son-tarih
      // sırasıyla boşaltılır, kalan tahta bombasız aranır (bölge çıkışları yalnız kare boşaltır, sıra kaybettirmez).
      const bp = bombPlan(P, st);
      if (bp.stat) {
        if (!bp.ok) return false;
        let cur = st, okp = true;
        for (const id of bp.seq) { if (!checkExit(P, cur, id).exits) { okp = false; break; } const r = applyMove(P, cur, id); if (r.badRest || r.exploded.length) { okp = false; break; } cur = r.next; }
        if (okp) {
          const c = closure(cur), len = seq.length;
          for (const q of bp.seq) seq.push(q); for (const q of c.moves) seq.push(q);
          if (dfs(c.st)) return true;
          seq.length = len; return false;
        }
      }
    }
    const kids = [];
    const cand = P.hasSw && !o.noPOR && !bAlive ? stubbornMoves(P, st) : legalMoves(P, st).map(i => ({ i, r: applyMove(P, st, i) }));
    const rel = bAlive ? bombRelevance(P, st) : null;
    for (const { i, r } of cand) {
      if (r.badRest) continue;
      if (r.exploded && r.exploded.length) continue;
      const c = closure(r.next);
      const base = rel ? (rel.has(i) ? rel.get(i) : 50) : c.st.aliveCount;
      kids.push({ i, st: c.st, moves: c.moves, score: base + (rng ? rng() * (o.noise || 0.5) : 0) });
    }
    kids.sort((a, b) => a.score - b.score);
    if (stats.hist) { const kk = kids.length; stats.hist[kk] = (stats.hist[kk] || 0) + 1; }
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
    // taşlı: önce kesin (kanıt verebilen, kısmi sıra indirgemeli) arama; süresi dolarsa kalan sürede yeniden başlatmalı hızlı çözüm.
    // Çözüm bulunursa süre aşımı sayılmaz (eski sürümde timedOut çözüm bulunsa da true kalıyordu).
    const s2 = {};
    sol = solveFrom(P, st, { deadline: t0 + budgetMs * 0.7, stats: s2 });
    if (!sol && s2.timedOut) sol = solveRestarts(P, st, { deadline: t0 + budgetMs });
    timedOut = !sol && !!s2.timedOut;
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
  if (P.hasBomb && bombsAlive(P, st)) return false; // bomba varken her çıkış sayaçları azaltır
  if (P.hasSw ? (ex.sws.length || ex.trig.length) : P.rayTrig[i].length) return false;
  return !(st.rocks.length && underRock(P, st, i));
}

// ======================= Bomba yılan (Efsane I) =======================
export function bombsAlive(P, st) { if (!P.hasBomb) return 0; let k = 0; for (const b of P.bombIds) if (st.alive[b]) k++; return k; }
// Bomba yılanın o anki sayacı (yılan çıkmışsa null).
export function bombRem(P, st, i) { return P.hasBomb && P.timer[i] > 0 && st.alive[i] ? P.timer[i] - (P.N - st.aliveCount) : null; }

// Yılanın engelleri yok sayılan tam çıkış yolu (portallar dahil). stat=false: yol makas/şalter/kapıdan ya da taş sütunundan geçiyor.
function staticPath(P, st, i, rockTop) {
  const { w, h } = P, s = P.snakes[i], head = s.cells[s.cells.length - 1];
  let x = head % w, y = (head / w) | 0, d = s.dir, ps = 0; const cells = [];
  for (let guard = 0; guard < 4 * P.n; guard++) {
    const dv = DIRS[d]; x += dv[0]; y += dv[1];
    if (x < 0 || y < 0 || x >= w || y >= h) return { exit: true, cells, stat: true };
    const c = y * w + x;
    if (P.portalTo && P.portalTo[c] >= 0) { const pb = 1 << ((P.portalId[c] * 4 + DI[d]) & 31); if (ps & pb) return { exit: false, cells, stat: true }; ps |= pb; const pt = P.portalTo[c]; x = pt % w; y = (pt / w) | 0; continue; }
    if ((P.swAt && P.swAt[c] >= 0) || P.trigCh[c] >= 0 || P.gateCh[c] >= 0 || rockTop[x] <= y) return { exit: false, cells, stat: false };
    if (P.snakeAt[c] === i) return { exit: false, cells, stat: true }; // kendi gövdesi: kalıcı engel
    cells.push(c);
  }
  return { exit: false, cells, stat: true };
}

// Bomba bölgesi planı. Bölge S = kalan bombalar + çıkış yollarındaki yılanlar (geçişli). S durağansa (yollar ve gövdeler
// makas/şalter/kapı/taş sütunu içermiyor) S'nin hamleleri yalnız birbirine bağlıdır, S dışını yalnız kare boşaltarak etkiler.
// Birim süreli, öncüllü, son tarihli tek makine çizelgesi: değiştirilmiş son tarihlerle (d'(önce) <= d'(sonra) - 1)
// en erken son tarih sırası en iyidir. Dönüş: { stat:false } | { stat:true, ok, seq }. ok=false kesin çıkmazdır.
export function bombPlan(P, st) {
  if (!P.hasBomb) return { stat: true, ok: true, seq: [] };
  const rockTop = new Int16Array(P.w).fill(32767);
  for (const r of st.rocks) { const x = r % P.w, y = (r / P.w) | 0; if (y < rockTop[x]) rockTop[x] = y; }
  const used = P.N - st.aliveCount;
  const preds = new Map(), queue = [];
  for (const b of P.bombIds) if (st.alive[b]) { preds.set(b, null); queue.push(b); }
  if (!queue.length) return { stat: true, ok: true, seq: [] };
  while (queue.length) {
    const i = queue.pop();
    const cs = P.snakes[i].cells;
    for (const c of cs) if (rockTop[c % P.w] < ((c / P.w) | 0)) return { stat: false };
    const sp = staticPath(P, st, i, rockTop);
    if (!sp.stat) return { stat: false };
    if (!sp.exit) return { stat: true, ok: false, why: "dead_path", snake: i };
    const pr = [];
    for (const c of sp.cells) {
      const j = P.snakeAt[c];
      if (j >= 0 && j !== i && st.alive[j] && !pr.includes(j)) { pr.push(j); if (!preds.has(j)) { preds.set(j, null); queue.push(j); } }
    }
    preds.set(i, pr);
  }
  const ids = [...preds.keys()];
  const succ = new Map(ids.map(i => [i, []]));
  for (const i of ids) for (const j of preds.get(i)) succ.get(j).push(i);
  const indeg = new Map(ids.map(i => [i, preds.get(i).length]));
  const order = [], q = ids.filter(i => indeg.get(i) === 0);
  while (q.length) { const i = q.pop(); order.push(i); for (const k of succ.get(i)) { indeg.set(k, indeg.get(k) - 1); if (indeg.get(k) === 0) q.push(k); } }
  if (order.length !== ids.length) return { stat: true, ok: false, why: "cycle" };
  const dl = new Map();
  for (let t = order.length - 1; t >= 0; t--) {
    const i = order[t]; let d = P.timer[i] > 0 ? P.timer[i] - used : 1e9;
    for (const k of succ.get(i)) d = Math.min(d, dl.get(k) - 1);
    dl.set(i, d);
  }
  const topo = new Map(order.map((i, t) => [i, t]));
  const seq = ids.slice().sort((a, b) => (dl.get(a) - dl.get(b)) || (topo.get(a) - topo.get(b)));
  for (let t = 0; t < seq.length; t++) if (t + 1 > dl.get(seq[t])) return { stat: true, ok: false, why: "late", snake: seq[t], seq };
  return { stat: true, ok: true, seq };
}

// Bomba çıkmazları (yanlış alarm yok): sayaç bitti; sayaç sayımı yetmiyor; durağan bölgede zamanında boşaltılamıyor.
function bombDeadlock(P, st) {
  const used = P.N - st.aliveCount, rems = [];
  for (const b of P.bombIds) if (st.alive[b]) {
    const r = P.timer[b] - used;
    if (r <= 0) return { kind: "bomb", snake: b, reason: "Çıkmaz: bomba yılanın sayacı bitti" };
    rems.push(r);
  }
  if (!rems.length) return null;
  rems.sort((a, b) => a - b);
  for (let k = 0; k < rems.length; k++) if (rems[k] < k + 1) return { kind: "bomb_time", reason: "Çıkmaz: bomba yılanlar artık zamanında çıkarılamaz" };
  const bp = bombPlan(P, st);
  if (bp.stat && !bp.ok) return { kind: "bomb_time", snake: bp.snake, reason: "Çıkmaz: bomba yılanlar artık zamanında çıkarılamaz" };
  return null;
}

// Durağan olmayan bomba bölgesinde arama sırası: bombalar önce, sonra bombaların yolunu tıkayan yılanlar (zincir derinliğiyle).
function bombRelevance(P, st) {
  const occ = occArrays(P, st), rel = new Map();
  let fr = [];
  for (const b of P.bombIds) if (st.alive[b]) { rel.set(b, 0); fr.push(b); }
  for (let depth = 1; depth <= 8 && fr.length; depth++) {
    const nf = [];
    for (const i of fr) { const p = tracePath(P, st, i, occ); if (!p.exits && p.reason === "snake" && !rel.has(p.blockerId)) { rel.set(p.blockerId, depth); nf.push(p.blockerId); } }
    fr = nf;
  }
  return rel;
}

// Çözümde her portal çiftinin kaç kez kullanıldığı (null: çözüm geçersiz).
export function portalUse(P, sol) {
  const f = new Array(P.portals ? P.portals.length : 0).fill(0); let st = cloneState(P.init);
  for (const id of sol) { const ex = checkExit(P, st, id); if (!ex.exits) return null; for (const k of new Set(ex.ports || [])) f[k]++; const r = applyMove(P, st, id); if (r.exploded && r.exploded.length) return null; st = r.next; }
  return st.aliveCount === 0 ? f : null;
}

// v0.4.4: parçalı (duraklatılabilir) kesin derin arama. solveFrom ile aynı kurallar, aynı sıra; yalnız süre sınırı yok ve
// dilimler hâlinde ilerler (işçi dilimler arasında iptal/duraklat mesajını alabilir). Arama süre dolmadan tükenirse
// durum gerçekten çözülemez; çözüm bulunursa çözülebilir. Kanıt olmadan hiçbir sonuç dönmez.
export function createDeepSearch(P, st0) {
  const memo = new Set();
  let sliceEnd = 0, nodes = 0, done = false, result = null;
  const PAUSE = { pause: true };
  const closure = (s0) => {
    if (P.hasBomb && bombsAlive(P, s0)) return { st: s0 };
    let st = null;
    const occ = occArrays(P, s0);
    for (;;) {
      let prog = false;
      const cur = st || s0;
      for (let i = 0; i < P.N; i++) {
        if (!cur.alive[i]) continue;
        if (!P.hasSw && P.rayTrig[i].length) continue;
        const ex = checkExit(P, cur, i, occ);
        if (!ex.exits) continue;
        if (P.hasSw && (ex.sws.length || ex.trig.length)) continue;
        if (cur.rocks.length && underRock(P, cur, i)) continue;
        if (!st) st = cloneState(s0);
        st.alive[i] = 0; st.aliveCount--; prog = true;
        const cs = P.snakes[i].cells; for (let j = 0; j < cs.length; j++) occ.snake[cs[j]] = 0;
      }
      if (!prog) return { st: st || s0 };
    }
  };
  function* dfs(st) {
    if (st.aliveCount === 0) return true;
    if ((++nodes & 63) === 0 && Date.now() > sliceEnd) yield PAUSE;
    const key = stateKey(st);
    if (memo.has(key)) return false;
    memo.add(key);
    if (detectStructuralDeadlock(P, st)) return false;
    const bAlive = P.hasBomb ? bombsAlive(P, st) : 0;
    if (bAlive) {
      const bp = bombPlan(P, st);
      if (bp.stat) {
        if (!bp.ok) return false;
        let cur = st, okp = true;
        for (const id of bp.seq) { if (!checkExit(P, cur, id).exits) { okp = false; break; } const r = applyMove(P, cur, id); if (r.badRest || r.exploded.length) { okp = false; break; } cur = r.next; }
        if (okp) {
          const c = closure(cur);
          return yield* dfs(c.st);
        }
      }
    }
    const kids = [];
    const cand = P.hasSw && !bAlive ? stubbornMoves(P, st) : legalMoves(P, st).map(i => ({ i, r: applyMove(P, st, i) }));
    const rel = bAlive ? bombRelevance(P, st) : null;
    for (const { i, r } of cand) {
      if (r.badRest) continue;
      if (r.exploded && r.exploded.length) continue;
      const c = closure(r.next);
      kids.push({ st: c.st, score: rel ? (rel.has(i) ? rel.get(i) : 50) : c.st.aliveCount });
    }
    kids.sort((a, b) => a.score - b.score);
    for (const k of kids) if (yield* dfs(k.st)) return true;
    return false;
  }
  const structural = detectStructuralDeadlock(P, st0);
  let gen = null;
  if (structural || !P.hasSw || st0.aliveCount === 0) { done = true; result = structural ? "dead" : "solved"; }
  else gen = dfs(closure(cloneState(st0)).st);
  return {
    get nodes() { return nodes; },
    // sliceMs kadar ilerler. Dönüş: "dead" | "solved" | null (henüz kanıt yok, sonra devam).
    step(sliceMs) {
      if (done) return result;
      sliceEnd = Date.now() + sliceMs;
      for (;;) {
        const r = gen.next();
        if (r.done) { done = true; result = r.value ? "solved" : "dead"; gen = null; return result; }
        if (Date.now() > sliceEnd) return null;
      }
    },
  };
}
