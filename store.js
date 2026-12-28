// localStorage sarmalayıcı: her anahtar "vamoose.v1." ile başlar (eski kayıtlar korunur).
// v0.2.2: her okumada şema doğrulama + eski sürümden göç. Bozuk JSON yedeklenip varsayılana döner;
// yanlış tipteki alanlar tek tek varsayılana çekilir (NaN / null çökmesi olmasın).
const P = "vamoose.v1.";
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const num = (v, d = 0, min = -Infinity, max = Infinity) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const int = (v, d = 0, min = -1e9, max = 1e9) => Math.round(num(v, d, min, max));
const str = (v, d = "", max = 200) => (typeof v === "string" ? v.slice(0, max) : d);
const bool = (v, d) => (typeof v === "boolean" ? v : d);
const arr = (v, f, max = 1000) => (Array.isArray(v) ? v.filter(f).slice(-max) : []);
const objOf = (v, f) => { const o = {}; if (isObj(v)) for (const k of Object.keys(v)) { const r = f(v[k], k); if (r != null) o[k] = r; } return o; };

const DEF = {
  save: { schema: 3, hints: 3, flawlessProgress: 0, flawless: [], records: {}, maxLevel: 0, expertMax: 0, dugumMax: 0, usta2Max: 0, name: "", skipped: [], losses: {}, lastTitle: "" },
  daily: { schema: 3, lastWinDay: null, streak: 0, best: 0, results: {}, wins: [] },
  settings: { schema: 2, sound: true, haptics: true, reduceMotion: false, colorblind: false, eyes: true, theme: "normal" },
  custom: [],
  stats: { schema: 2, shares: 0, challengesOpened: 0, linksBroken: 0, creatorOpens: 0, creatorShares: 0, randomFills: 0, opened: [], firstOpen: 0, standaloneSeen: false },
  levels: {},           // bölüm başına: { w, l, s, t, h, hi, u, sk } (kazanma, kayıp, en iyi sn, son sn, harcanan can, ipucu, geri al, atlama)
  about: { schema: 1, lastSeenYakinda: 0 },
  install: { schema: 1, dismissed: false, installed: false },
  draft: null,
  run: null,
};

const REC = (r) => isObj(r) ? { stars: int(r.stars, 0, 0, 3), heartsSpent: int(r.heartsSpent, 0, 0, 99), moves: int(r.moves, 0, 0, 9999), sec: int(r.sec, 0, 0, 359999), ...(isObj(r.last) ? { last: { misses: int(r.last.misses, 0, 0, 9999), undos: int(r.last.undos, 0, 0, 9999), hints: int(r.last.hints, 0, 0, 99), sec: int(r.last.sec, 0, 0, 359999) } } : {}) } : null;
const SANE = {
  save(v) {
    const o = isObj(v) ? v : {};
    const old = int(o.schema, 0) < 3;      // v0.3.0: kitap baştan üretildi (100 bölüm). Açılan seviye korunur, eski B rekorları silinir.
    const records = objOf(o.records, REC);
    if (old) for (const k of Object.keys(records)) if (/^B\d+$/.test(k)) delete records[k];
    return {
      schema: 3, hints: int(o.hints, 3, 0, 99), flawlessProgress: int(o.flawlessProgress, 0, 0, 9999),
      flawless: old ? [] : arr(o.flawless, x => Number.isInteger(x) && x > 0, 500), records,
      maxLevel: int(o.maxLevel, 0, 0, 100), expertMax: int(o.expertMax, 0, 0, 100), dugumMax: int(o.dugumMax, 0, 0, 100), usta2Max: int(o.usta2Max, 0, 0, 100), name: str(o.name, "", 12),
      skipped: old ? [] : arr(o.skipped, x => Number.isInteger(x) && x > 0, 500),
      losses: old ? {} : objOf(o.losses, x => (typeof x === "number" && x >= 0 ? Math.round(x) : null)), lastTitle: str(o.lastTitle, "", 20),
    };
  },
  daily(v) {
    const o = isObj(v) ? v : {};
    const results = objOf(o.results, (r) => {
      if (!isObj(r)) return null;
      if (r.lost === true && r.mistakes == null) return null;           // v1: kaybedilen deneme -> yeni kuralda sonuç değil
      const log = arr(r.log, x => typeof x === "string" && x.length === 1, 400);
      return { mistakes: int(r.mistakes ?? log.filter(k => k === "R").length, 0, 0, 9999), sec: int(r.sec, 0, 0, 359999), hints: int(r.hints, 0, 0, 99), log, practice: !!r.practice };
    });
    // v0.3.0: seri deneme günlerini de sayar (gün no <= 0). "Hiç kazanmadı" = null (eskiden 0 idi ve 0. gün ile karışıyordu).
    const streak = int(o.streak, 0, 0, 100000);
    const lw = typeof o.lastWinDay === "number" && Number.isFinite(o.lastWinDay) && streak > 0 ? Math.round(o.lastWinDay) : null;
    return { schema: 3, lastWinDay: lw, streak: lw == null ? 0 : streak, best: int(o.best, 0, 0, 100000), results,
      wins: arr(o.wins, x => Number.isInteger(x), 400) };
  },
  settings(v) {
    const o = isObj(v) ? v : {}, d = DEF.settings;
    return { schema: 2, sound: bool(o.sound, d.sound), haptics: bool(o.haptics, d.haptics), reduceMotion: bool(o.reduceMotion, d.reduceMotion), colorblind: bool(o.colorblind, d.colorblind), eyes: true,
      theme: ["normal", "night", "siyah", "system"].includes(o.theme) ? o.theme : d.theme };
  },
  custom(v) {
    return arr(v, x => isObj(x) && typeof x.payload === "string" && x.payload.length > 4, 50).map(x => ({ id: str(x.id, "x"), payload: x.payload, title: str(x.title, "", 20),
      w: int(x.w, 7, 2, 40), h: int(x.h, 7, 2, 40), n: int(x.n, 0, 0, 1600), diff: str(x.diff, "", 10), createdAt: int(x.createdAt, 0), shares: int(x.shares, 0, 0, 1e6) }));
  },
  stats(v) {
    const o = isObj(v) ? v : {};
    return { schema: 2, shares: int(o.shares, 0, 0), challengesOpened: int(o.challengesOpened, 0, 0), linksBroken: int(o.linksBroken, 0, 0),
      creatorOpens: int(o.creatorOpens, 0, 0), creatorShares: int(o.creatorShares, 0, 0), randomFills: int(o.randomFills, 0, 0),
      opened: arr(o.opened, x => Number.isInteger(x), 400), firstOpen: int(o.firstOpen, 0, 0), standaloneSeen: bool(o.standaloneSeen, false) };
  },
  levels(v) {
    return objOf(v, (x) => isObj(x) ? { w: int(x.w, 0, 0), l: int(x.l, 0, 0), s: int(x.s, 0, 0), t: int(x.t, 0, 0), h: int(x.h, 0, 0), hi: int(x.hi, 0, 0), u: int(x.u, 0, 0), sk: int(x.sk, 0, 0), m: int(x.m, 0, 0) } : null);
  },
  about(v) { const o = isObj(v) ? v : {}; return { schema: 1, lastSeenYakinda: int(o.lastSeenYakinda, 0, 0) }; },
  install(v) { const o = isObj(v) ? v : {}; return { schema: 1, dismissed: bool(o.dismissed, false), installed: bool(o.installed, false) }; },
  draft(v) {
    if (!isObj(v) || !Number.isInteger(v.w) || !Number.isInteger(v.h) || v.w < 2 || v.h < 2 || v.w > 40 || v.h > 40 || !Array.isArray(v.arrows)) return null;
    const N = v.w * v.h;
    const okA = v.arrows.every(a => isObj(a) && Array.isArray(a.cells) && a.cells.length && a.cells.every(c => Number.isInteger(c) && c >= 0 && c < N) && "UDLR".includes(a.dir));
    return okA ? { ...v, floor: Array.isArray(v.floor) ? v.floor.filter(f => isObj(f) && Number.isInteger(f.cell) && f.cell >= 0 && f.cell < N) : [] } : null;
  },
  run(v) {
    if (!isObj(v) || typeof v.ref !== "string" || !Array.isArray(v.alive) || typeof v.h !== "string") return null;   // v0.2.1 kayıtları (h yok) atılır: bölümler değişti
    return { ...v, hearts: int(v.hearts, 3, 0, 9), taps: int(v.taps, 0, 0), moves: int(v.moves, 0, 0), undos: int(v.undos, 0, 0), hintsUsed: int(v.hintsUsed, 0, 0), mistakes: int(v.mistakes, 0, 0), keyOpen: int(v.keyOpen, 0, 0, 15), ms: int(v.ms, 0, 0), log: arr(v.log, x => typeof x === "string", 4000) };
  },
};

function read(key) {
  let raw = null;
  try { raw = localStorage.getItem(P + key); } catch { return structuredClone(DEF[key]); }
  if (raw == null) return structuredClone(DEF[key]);
  let v;
  try { v = JSON.parse(raw); }
  catch { try { localStorage.setItem(P + "backup." + key, raw); } catch {} return structuredClone(DEF[key]); }
  try { return SANE[key] ? SANE[key](v) : v; } catch { return structuredClone(DEF[key]); }
}
function write(key, v) { try { localStorage.setItem(P + key, JSON.stringify(v)); } catch {} }

export const store = {
  get(k) { return read(k); },
  set(k, v) { write(k, v); },
  update(k, fn) { const v = read(k); const r = fn(v) ?? v; write(k, r); return r; },
  remove(k) { try { localStorage.removeItem(P + k); } catch {} },
  sanitize: SANE, defaults: DEF,
};
// Kayıt anahtarı için kısa karma (tam bölüm kodundan; 24 karakter önek çakışmasını önler)
export function codeHash(s) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 0x01000193); h2 = Math.imul(h2 ^ c, 0x5bd1e995) + (h1 >>> 7); }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}
