// Vamoose kural motoru (v1): temel ok, kilit + anahtar, ayna.
// DOM'a bağımlı değil. Tarayıcıda ve Node'da aynı çalışır.
// Faz 2 türleri (portal, bomba, dönen, ağır) burada henüz yok; gelirse
// bu dosyada eklenir ve solver.js monoton olmayan yola geçer.

export const DIRS = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
export const DIR_LIST = ["U", "D", "L", "R"];
const MIRROR = {
  fwd:  { R: "U", U: "R", L: "D", D: "L" },   // "/"
  back: { R: "D", D: "R", L: "U", U: "L" },   // "\"
};
export const MAX_W = 16, MAX_H = 16, MAX_ARROWS = 150, MAX_LEN = 8, KEY_COLORS = 4;

// Bölümü oyun için hazırlar: hücre -> ok, hücre -> zemin.
export function prepare(level) {
  const { w, h } = level;
  const occ = new Int16Array(w * h).fill(-1);
  for (const a of level.arrows) for (const c of a.cells) occ[c] = a.id;
  const floor = new Array(w * h).fill(null);
  for (const f of level.floor || []) floor[f.cell] = f;
  const keyOf = new Int16Array(KEY_COLORS).fill(-1);
  for (const a of level.arrows) if (a.keyColor != null) keyOf[a.keyColor] = a.id;
  return { ...level, occ, floorAt: floor, keyOf };
}

export function newState(P, opts = {}) {
  return {
    alive: new Uint8Array(P.arrows.length).fill(1),
    aliveCount: P.arrows.length,
    keyOpen: 0,                       // bit i = i renkli anahtar çıktı
    hearts: opts.hearts ?? 3,
    maxHearts: opts.hearts ?? 3,
    tutorial: !!opts.tutorial,
    noLose: !!opts.noLose,            // günlük: can yok, kaybetmek yok; puan = hata sayısı
    mistakes: 0,
    moves: 0, taps: 0, undos: 0, hintsUsed: 0,   // moves = çıkan ok, taps = rekordaki “hamle” (hatalar dahil)
    over: null,                       // null | "win" | "lose"
    undoStack: [],
  };
}

function snapshot(S) {
  return { alive: S.alive.slice(), aliveCount: S.aliveCount, keyOpen: S.keyOpen, moves: S.moves };
}
function restore(S, snap) {
  S.alive = snap.alive; S.aliveCount = snap.aliveCount; S.keyOpen = snap.keyOpen; S.moves = snap.moves;
}

// Kafanın ötesinden kenara kadar ışın. Geçtiği hücreleri ve sonucu döner.
export function castRay(P, S, a) {
  const { w, h } = P;
  let dir = a.dir;
  let cell = a.cells[a.cells.length - 1];
  let x = cell % w, y = (cell / w) | 0;
  const cells = [];
  const limit = w * h * 2;
  for (let step = 0; step < limit; step++) {
    x += DIRS[dir][0]; y += DIRS[dir][1];
    if (x < 0 || y < 0 || x >= w || y >= h) return { exits: true, cells, blockedBy: -1, reason: null };
    const c = y * w + x;
    cells.push(c);
    const o = P.occ[c];
    if (o >= 0 && S.alive[o]) return { exits: false, cells, blockedBy: o, reason: o === a.id ? "self" : "arrow" };
    const f = P.floorAt[c];
    if (f && f.kind === "mirror") dir = MIRROR[f.orient][dir];
  }
  return { exits: false, cells, blockedBy: -1, reason: "loop" };
}

// Ok şu an çıkabilir mi? Kilit önce kontrol edilir.
export function checkExit(P, S, id) {
  const a = P.arrows[id];
  if (a.type === "lock" && !(S.keyOpen & (1 << a.lc))) {
    return { exits: false, cells: [], blockedBy: P.keyOf[a.lc], reason: "lock" };
  }
  return castRay(P, S, a);
}

function removeArrow(P, S, id) {
  S.alive[id] = 0; S.aliveCount--;
  const a = P.arrows[id];
  if (a.keyColor != null) S.keyOpen |= 1 << a.keyColor;
}

// Bir dokunuş. Mantık anında güncellenir; animasyon arayüzün işi.
export function tap(P, S, id) {
  if (S.over) return { kind: "ignored", why: "over" };
  if (id == null || id < 0 || id >= P.arrows.length) return { kind: "ignored", why: "empty" };
  if (!S.alive[id]) return { kind: "ignored", why: "gone" };    // çıkış animasyonundaki ok
  const r = checkExit(P, S, id);
  S.taps++;
  if (r.exits) {
    S.undoStack.push(snapshot(S));
    removeArrow(P, S, id);
    S.moves++;
    if (S.aliveCount === 0) S.over = "win";
    return { kind: "exit", id, ray: r.cells, win: S.over === "win" };
  }
  S.mistakes++;
  if (S.tutorial || S.noLose) return { kind: "blocked", id, blockedBy: r.blockedBy, reason: r.reason, ray: r.cells, lose: false };
  S.hearts--;
  if (S.hearts <= 0) { S.hearts = 0; S.over = "lose"; }
  return { kind: "blocked", id, blockedBy: r.blockedBy, reason: r.reason, ray: r.cells, lose: S.over === "lose" };
}

// Aynı anda gelen dokunuşlar: zaman damgası, eşitlikte küçük ok id'si önce.
export function tapMany(P, S, events) {
  const sorted = [...events].sort((p, q) => p.t - q.t || p.id - q.id);
  return sorted.map(e => tap(P, S, e.id));
}

// Geri al: son başarılı hamleyi geri alır, 1 can yakar, 1 canda kapalı.
export function canUndo(S) { return !S.over && !S.noLose && S.hearts >= 2 && S.undoStack.length > 0; }
export function undo(S) {
  if (!canUndo(S)) return false;
  restore(S, S.undoStack.pop());
  S.hearts--; S.undos++;
  return true;
}

// Can bitince: anında sıfırdan (kitap). Devam yok. Günlükte can yoktur.
export function restart(P, S) {
  const fresh = newState(P, { hearts: S.maxHearts ?? 3, tutorial: S.tutorial, noLose: S.noLose });
  Object.assign(S, fresh);
  return S;
}

// Şu anda çıkabilen oklar (ipucu yedeği ve çözücü için).
export function freeArrows(P, S) {
  const out = [];
  for (let i = 0; i < P.arrows.length; i++) if (S.alive[i] && checkExit(P, S, i).exits) out.push(i);
  return out;
}

export function cloneState(S) {
  return { ...S, alive: S.alive.slice(), undoStack: [] };
}

// Kitap canı tahta boyuna göre: <=49 hücre 3, <=90 hücre 4, daha büyük 5.
export function heartsFor(level) { const c = level.w * level.h; return c <= 49 ? 3 : c <= 90 ? 4 : 5; }
