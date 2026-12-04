// localStorage sarmalayıcı: her anahtar "vamoose.v1." ile başlar, bozuk JSON yedeklenip varsayılana döner.
const P = "vamoose.v1.";
function read(key, def) {
  let raw = null;
  try { raw = localStorage.getItem(P + key); } catch { return structuredClone(def); }
  if (raw == null) return structuredClone(def);
  try {
    const v = JSON.parse(raw);
    if (v && typeof v === "object" && !Array.isArray(def)) return { ...structuredClone(def), ...v };
    return v ?? structuredClone(def);
  } catch {
    try { localStorage.setItem(P + "backup." + key, raw); } catch {}
    return structuredClone(def);
  }
}
function write(key, v) { try { localStorage.setItem(P + key, JSON.stringify(v)); } catch {} }

const DEF = {
  save: { schema: 1, hints: 3, flawlessProgress: 0, flawless: [], records: {}, maxLevel: 0, name: "" },
  daily: { schema: 1, lastWinDay: 0, streak: 0, best: 0, results: {}, wins: [], bonus: [] },
  settings: { schema: 1, sound: true, haptics: true, reduceMotion: false, colorblind: false, eyes: true },
  custom: [],
  stats: { schema: 1, shares: 0, challengesOpened: 0, linksBroken: 0 },
  install: { schema: 1, dismissed: false, installed: false },
  draft: null,
  run: null,
};
export const store = {
  get(k) { return read(k, DEF[k]); },
  set(k, v) { write(k, v); },
  update(k, fn) { const v = read(k, DEF[k]); const r = fn(v) ?? v; write(k, r); return r; },
  remove(k) { try { localStorage.removeItem(P + k); } catch {} },
};
