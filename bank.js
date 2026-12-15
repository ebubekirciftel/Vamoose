// Önceden üretilmiş bölüm bankası (v0.3.2): "Rastgele doldur" 12–40 tahtada buradan çeker. DOM'a bağımlı değil (fetch + decodePack).
// Neden banka: canlı üretici bu boyutlarda düşünme puanı bandını + kitap kurallarını hızlı tutturamıyor (40×40 ≈ 10–15 dk).
//
// DOSYA BİÇİMİ (diğer işçinin mkbank32.mjs çıktısı = birincil; diğer şekiller de kabul edilir, parseBank):
//   bank/bank-<boyut>.json ->
//   { "v":1, "gen":"v0.3.2", "size":40, "w":40, "h":40, "cuts":…, "labels":[…],
//     "boards": { "Kolay":[ {id, code:"<pack kodu>", ti, score, target, snakes, free0, est, depth, sym:<bit maskesi>} … ], "Orta":[…], "Zor":[…], "Uzman":[…] } }
//   sym: bit k = D4 varyantı k bu tahta için kabul denetiminden geçti (k&3 = 90° saat yönü dönüş sayısı, k&4 = önce yatay yansıma). sym yoksa 8 varyantın hepsi serbest.
//   Diğer kabul edilen şekiller: boards bir DİZİ ([{d|diff|difficulty|label, code|c|pack, score|s}]), üst düzey { Kolay:[…] … }, üst düzey dizi; kayıt "level" nesnesi de taşıyabilir.
// Her tahta sekiz D4 varyantıyla (döndür/yansıt) gösterilir; üst üste aynı (tahta, varyant) gelmez.
import { decodePack } from "./pack.js";
import { colorize } from "./generator.js";

export const BANK_MIN = 12;                                   // v0.3.2: Bölüm yap yalnız 12–40; 5/7/9 kaldırıldı, bank-5/7/9 istenmez
export const BANK_URL = (size) => `bank/bank-${size}.json`;
export const DIFF_NAMES = ["Kolay", "Orta", "Zor", "Uzman"];

const DIR_ROT = { U: "R", R: "D", D: "L", L: "U" };            // 90° saat yönü
const DIR_FLIP = { U: "U", D: "D", L: "R", R: "L" };           // yatay yansıma
// k = 0..7: önce (k>>2 ? yatay yansıt : hiç), sonra (k&3) kez 90° saat yönünde döndür
export function transformLevel(L, k) {
  const flip = (k >> 2) & 1, rot = k & 3;
  let w = L.w, h = L.h;
  let arrows = L.arrows.map(a => ({ ...a, cells: a.cells.slice() }));
  let floor = (L.floor || []).map(f => ({ ...f }));
  let toggles = 0;
  const xy = (c, W) => [c % W, (c / W) | 0];
  const apply = (fnPt, fnDir, W2, H2) => {
    const conv = (c, W) => { const [x, y] = xy(c, W); const [nx, ny] = fnPt(x, y); return ny * W2 + nx; };
    for (const a of arrows) { a.cells = a.cells.map(c => conv(c, w)); a.dir = fnDir[a.dir]; }
    for (const f of floor) f.cell = conv(f.cell, w);
    w = W2; h = H2; toggles++;
  };
  if (flip) apply((x, y) => [w - 1 - x, y], DIR_FLIP, w, h);
  for (let i = 0; i < rot; i++) { const H0 = h, W0 = w; apply((x, y) => [H0 - 1 - y, x], DIR_ROT, H0, W0); }
  if (toggles % 2) floor = floor.map(f => ({ ...f, orient: f.orient === "fwd" ? "back" : "fwd" }));
  arrows.forEach((a, i) => { a.id = i; });
  return { ...L, w, h, arrows, floor };
}

function normDiff(s) { const t = String(s || "").trim(); const hit = DIFF_NAMES.find(d => d.toLowerCase() === t.toLowerCase()); return hit || null; }
function entryOf(e, diff) {
  if (typeof e === "string") return { d: diff, code: e, score: null, sym: 255 };
  if (!e || typeof e !== "object") return null;
  const d = diff || normDiff(e.d ?? e.diff ?? e.difficulty ?? e.label);
  return { d, code: e.code ?? e.c ?? e.pack ?? null, level: e.level || null, score: e.score ?? e.s ?? e.thinkScore ?? null, sym: Number.isInteger(e.sym) ? e.sym : 255 };
}
// -> { Kolay: [{code|level, score}], Orta: [...], ... }
export function parseBank(json) {
  const out = { Kolay: [], Orta: [], Zor: [], Uzman: [] };
  const push = (en) => { if (en && en.d && out[en.d] && (en.code || en.level)) out[en.d].push(en); };
  if (Array.isArray(json)) json.forEach(e => push(entryOf(e)));
  else if (json && Array.isArray(json.boards)) json.boards.forEach(e => push(entryOf(e)));
  else if (json && typeof json === "object") { const src = json.boards && typeof json.boards === "object" ? json.boards : json; for (const k of Object.keys(src)) { const d = normDiff(k); if (d && Array.isArray(src[k])) src[k].forEach(e => push(entryOf(e, d))); } }
  return out;
}

const cache = new Map();                                         // boyut -> Promise<bank|null>
export function loadBank(size, fetchFn = (u) => fetch(u)) {
  if (!(size >= BANK_MIN)) return Promise.resolve(null);        // bankası olmayan boyut için istek atma
  if (!cache.has(size)) {
    const p = (async () => {
      try {
        const res = await fetchFn(BANK_URL(size));
        if (!res.ok) return null;
        const b = parseBank(await res.json());
        return DIFF_NAMES.some(d => b[d].length) ? b : null;
      } catch { return null; }
    })();
    cache.set(size, p);
    p.then(v => { if (!v) cache.delete(size); });                // başarısızsa bir dahaki sefere yeniden dene
  }
  return cache.get(size);
}
export function _resetBankCache() { cache.clear(); }

const last = { key: "" };
// bank: parseBank çıktısı. Dönüş: { level, difficulty, asked, score, boardIdx, variant, note } | null
export function pickBoard(bank, difficulty, rnd = Math.random, size = null) {
  let d = DIFF_NAMES.includes(difficulty) ? difficulty : "Zor", note = "";
  if (!bank[d].length) {                                         // o zorlukta tahta yok: en yakın dolu zorluk
    const order = DIFF_NAMES.map((n, i) => [Math.abs(i - DIFF_NAMES.indexOf(d)), n]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    const alt = order.find(n => bank[n].length); if (!alt) return null;
    note = `${d} bu boyutta bankada yok: ${alt} getirildi`; d = alt;
  }
  const list = bank[d];
  for (let tries = 0; tries < 12; tries++) {
    const bi = Math.floor(rnd() * list.length), en0 = list[bi], okv = [0, 1, 2, 3, 4, 5, 6, 7].filter(k => (en0.sym >> k) & 1);
    if (!okv.length) continue;                                   // hiçbir varyantı denetimden geçmeyen tahta kullanılmaz
    const v = okv[Math.floor(rnd() * okv.length)], key = `${size}|${d}|${bi}|${v}`;
    if (key === last.key && !(list.length === 1 && tries > 8)) continue;
    if (list.length > 1 && last.key.startsWith(`${size}|${d}|${bi}|`) && tries < 6) continue;   // önce başka tahtayı dene
    const en = list[bi];
    let L = en.level || (decodePack(en.code).level);
    if (!L) continue;
    last.key = key;
    return { level: colorize(transformLevel(L, v)), difficulty: d, asked: difficulty, score: en.score, boardIdx: bi, variant: v, note };
  }
  return null;
}
