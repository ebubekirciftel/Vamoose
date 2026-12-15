// Vamoose bölüm kodlayıcı: bölüm <-> bayt <-> base64url (URL hash).
// Hiçbir girdi için fırlatmaz: decode* her zaman { ok:true, ... } ya da { ok:false, err } döner.
import { DIRS, DIR_LIST, MAX_W, MAX_H, MAX_ARROWS, MAX_LEN, KEY_COLORS } from "./rules.js";

export const VERSION = 1;
export const VERSION_BIG = 2;          // v0.3.2: 16x16'dan büyük tahtalar (40x40'a kadar) ve 150'den çok ok için sıkı bit biçimi
export const BIG_MAX_W = 40, BIG_MAX_H = 40, BIG_MAX_ARROWS = 1600;
export const MAX_HASH = 2400;          // karakter; v0.3.2: 40x40 bölüm kodu en çok ~1400 karakter (bkz. creator.js MAX_LINK)
const KIND = { normal: 0, daily: 1, picture: 2 };
// Ok tür kodu (3 bit). 4-7 faz 2 için ayrıldı; v1 çözücüsü bunları "unsupported" ile reddeder.
const T_NORMAL = 0, T_KEY = 1, T_LOCK = 2, T_LOCKKEY = 3;
const DIRV = { U: 0, D: 1, L: 2, R: 3 };

// ---------- base64url ----------
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64I = new Int16Array(128).fill(-1);
for (let i = 0; i < 64; i++) B64I[B64.charCodeAt(i)] = i;
export function b64urlEncode(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (i + 1 < bytes.length) s += B64[(n >> 6) & 63];
    if (i + 2 < bytes.length) s += B64[n & 63];
  }
  return s;
}
export function b64urlDecode(str) {
  if (typeof str !== "string" || str.length % 4 === 1) return null;
  const out = [];
  let buf = 0, bits = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    const v = c < 128 ? B64I[c] : -1;
    if (v < 0) return null;
    buf = (buf << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
  }
  return Uint8Array.from(out);
}

// ---------- CRC16-CCITT (0x1021, başlangıç 0xFFFF) ----------
export function crc16(bytes, len = bytes.length) {
  let c = 0xffff;
  for (let i = 0; i < len; i++) {
    c ^= bytes[i] << 8;
    for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c;
}

const enc = new TextEncoder();
function cleanName(s) {
  // Kontrol karakterlerini at, 20 baytı aşmayacak şekilde kes (çok baytlı Türkçe harfi bölmeden).
  s = String(s || "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e]/g, "").trim();
  while (enc.encode(s).length > 20) s = [...s].slice(0, -1).join("");
  return s;
}

// ---------- encode ----------
export function needsBig(level) { return level.w > 16 || level.h > 16 || level.arrows.length > 150; }
export function encodeLevel(level, opts = {}) {
  if (needsBig(level)) return encodeBig(level, opts);
  const { w, h, arrows } = level;
  const floor = level.floor || [];
  const name = cleanName(opts.name ?? level.meta?.title ?? "");
  const kind = KIND[opts.kind || "normal"];
  const out = [];
  out.push((VERSION << 4) | (kind << 2) | (name ? 1 : 0) | (floor.length ? 2 : 0));
  out.push(((w - 1) << 4) | (h - 1));
  out.push(arrows.length);
  for (const a of arrows) {
    const len = a.cells.length;
    const head = a.cells[len - 1];
    const isKey = a.keyColor != null;
    const t = a.type === "lock" ? (isKey ? T_LOCKKEY : T_LOCK) : (isKey ? T_KEY : T_NORMAL);
    out.push(head);
    out.push((DIRV[a.dir] << 6) | (t << 3) | (len - 1));
    // gövde: kafadan kuyruğa her adımın yönü, 2 bit
    let acc = 0, nb = 0;
    for (let i = len - 1; i > 0; i--) {
      acc = (acc << 2) | stepDir(a.cells[i], a.cells[i - 1], w); nb += 2;
      if (nb === 8) { out.push(acc); acc = 0; nb = 0; }
    }
    if (nb) out.push(acc << (8 - nb));
    if (t !== T_NORMAL) out.push(((a.lc ?? 0) << 5) | ((a.keyColor ?? 0) << 2));
  }
  if (floor.length) {
    out.push(floor.length);
    for (const f of floor) { out.push(f.cell); out.push((0 << 5) | (f.orient === "back" ? 1 : 0)); }
  }
  if (name) { const b = enc.encode(name); out.push(b.length, ...b); }
  const c = crc16(out);
  out.push(c >> 8, c & 255);
  return Uint8Array.from(out);
}
function stepDir(from, to, w) {
  const d = to - from;
  if (d === -w) return 0; if (d === w) return 1; if (d === -1) return 2; if (d === 1) return 3;
  throw new Error("gövde komşu değil");
}

// ---------- decode (doğrulamalı) ----------
export function decodeLevel(bytes) {
  try { return bytes instanceof Uint8Array && bytes.length > 0 && (bytes[0] >> 4) === VERSION_BIG ? decodeBig(bytes) : decodeUnsafe(bytes); }
  catch (e) { return { ok: false, err: "format" }; }
}
function decodeUnsafe(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 6) return { ok: false, err: "truncated" };
  const L = bytes.length;
  if (crc16(bytes, L - 2) !== ((bytes[L - 2] << 8) | bytes[L - 1])) return { ok: false, err: "crc" };
  const body = L - 2;
  let p = 0;
  const need = (k) => { if (p + k > body) throw { trunc: true }; };
  try {
    const b0 = bytes[p++];
    const ver = b0 >> 4, kind = (b0 >> 2) & 3, hasName = b0 & 1, hasFloor = b0 & 2;
    if (ver !== VERSION) return { ok: false, err: ver > VERSION ? "newer" : "version" };
    if (kind === 2) return { ok: false, err: "unsupported" };
    if (kind === 3) return { ok: false, err: "format" };
    const w = (bytes[p] >> 4) + 1, h = (bytes[p] & 15) + 1; p++;
    if (w < 2 || h < 2 || w > MAX_W || h > MAX_H) return { ok: false, err: "bounds" };
    const n = bytes[p++];
    if (n < 1 || n > MAX_ARROWS) return { ok: false, err: "bounds" };
    const occ = new Int16Array(w * h).fill(-1);
    const arrows = [];
    for (let id = 0; id < n; id++) {
      need(2);
      const head = bytes[p++], b1 = bytes[p++];
      const dir = DIR_LIST[b1 >> 6], t = (b1 >> 3) & 7, len = (b1 & 7) + 1;
      if (t > T_LOCKKEY) return { ok: false, err: "unsupported" };
      if (head >= w * h || len > MAX_LEN) return { ok: false, err: "bounds" };
      const cells = [head];
      const nbytes = Math.ceil(((len - 1) * 2) / 8);
      need(nbytes);
      let x = head % w, y = (head / w) | 0;
      for (let s = 0; s < len - 1; s++) {
        const byte = bytes[p + (s >> 2)];
        const d = (byte >> (6 - 2 * (s & 3))) & 3;
        const [dx, dy] = DIRS[DIR_LIST[d]];
        x += dx; y += dy;
        if (x < 0 || y < 0 || x >= w || y >= h) return { ok: false, err: "bounds" };
        cells.push(y * w + x);
      }
      p += nbytes;
      cells.reverse();                      // kuyruk -> kafa
      if (len >= 2) {
        const a = cells[len - 2], b = cells[len - 1];
        const real = b - a === -w ? "U" : b - a === w ? "D" : b - a === -1 ? "L" : "R";
        if (real !== dir) return { ok: false, err: "dir" };
      }
      for (const c of cells) { if (occ[c] >= 0) return { ok: false, err: "overlap" }; occ[c] = id; }
      const arrow = { id, cells, dir, type: "normal", color: id % 6, keyColor: null, lc: null };
      if (t !== T_NORMAL) {
        need(1);
        const e = bytes[p++];
        const lc = e >> 5, kc = (e >> 2) & 7;
        if (t === T_LOCK || t === T_LOCKKEY) { if (lc >= KEY_COLORS) return { ok: false, err: "key" }; arrow.type = "lock"; arrow.lc = lc; }
        if (t === T_KEY || t === T_LOCKKEY) { if (kc >= KEY_COLORS) return { ok: false, err: "key" }; arrow.keyColor = kc; }
        if (t === T_LOCKKEY && lc === kc) return { ok: false, err: "key" };
      }
      arrows.push(arrow);
    }
    const floor = [];
    if (hasFloor) {
      need(1);
      const fc = bytes[p++];
      if (fc < 1 || fc > w * h) return { ok: false, err: "floor" };
      const seen = new Set();
      for (let i = 0; i < fc; i++) {
        need(2);
        const cell = bytes[p++], kb = bytes[p++];
        const kindF = kb >> 5, param = kb & 31;
        if (kindF !== 0) return { ok: false, err: "unsupported" };      // portal: faz 2
        if (cell >= w * h || occ[cell] >= 0 || seen.has(cell) || param > 1) return { ok: false, err: "floor" };
        seen.add(cell);
        floor.push({ cell, kind: "mirror", orient: param ? "back" : "fwd" });
      }
    }
    let name = "";
    if (hasName) {
      need(1);
      const nl = bytes[p++];
      if (nl < 1 || nl > 20) return { ok: false, err: "name" };
      need(nl);
      name = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(p, p + nl));
      p += nl;
      if (cleanName(name) !== name) return { ok: false, err: "name" };
    }
    if (p !== body) return { ok: false, err: "trailing" };
    // anahtar kuralları: renk başına en fazla bir anahtar; her kilidin anahtarı olmalı
    const keys = new Array(KEY_COLORS).fill(0);
    for (const a of arrows) if (a.keyColor != null) keys[a.keyColor]++;
    if (keys.some(k => k > 1)) return { ok: false, err: "key" };
    for (const a of arrows) if (a.type === "lock" && !keys[a.lc]) return { ok: false, err: "lock" };
    return {
      ok: true,
      kind: ["normal", "daily", "picture"][kind],
      level: { v: 1, w, h, arrows, floor, art: null, meta: { title: name, author: "", gen: 0 } },
    };
  } catch (e) {
    if (e && e.trunc) return { ok: false, err: "truncated" };
    if (e instanceof TypeError || e instanceof RangeError) return { ok: false, err: e instanceof TypeError ? "name" : "format" };
    return { ok: false, err: "format" };
  }
}


// ---------- v2: büyük tahta biçimi (VERSION_BIG) ----------
// Bayt 0: (2<<4)|(tür<<2)|ayna<<1|ad. Sonra bit akışı: w-1 (6) · h-1 (6) · n (11) · her ok (kafa hücresine göre sıralı):
//   kafa aralığı (Exp-Golomb, önceki kafadan beri boş hücre sayısı+1) · boy-1 (3) · yön (2) · özel (1)
//   [özel: tür 2 bit (1 anahtar, 2 kilit, 3 kilit+anahtar) · kilit rengi 2 · anahtar rengi 2] · boy-2 geri adım (2'şer, ilk adım yönün tersi).
//   Ayna varsa: sayı (EG) · her ayna: hücre aralığı (EG) · yön (1). Bit akışı bayta tamamlanır; sonra [ad uzunluğu, ad] ve CRC16.
// Ok kimlikleri kafa sırasına göre yeniden atanır (oyun için fark etmez; renkler çözümde yeniden hesaplanır).
class BitW {
  constructor() { this.out = []; this.acc = 0; this.nb = 0; }
  put(v, b) { for (let i = b - 1; i >= 0; i--) { this.acc = (this.acc << 1) | ((v >> i) & 1); if (++this.nb === 8) { this.out.push(this.acc); this.acc = 0; this.nb = 0; } } }
  eg(v) { v += 1; const b = 31 - Math.clz32(v); this.put(0, b); this.put(v, b + 1); }     // v >= 0
  flush() { if (this.nb) { this.out.push(this.acc << (8 - this.nb)); this.acc = 0; this.nb = 0; } }
}
class BitR {
  constructor(bytes, p, end) { this.b = bytes; this.pos = p * 8; this.end = end * 8; }
  get(n) { let v = 0; for (let i = 0; i < n; i++) { if (this.pos >= this.end) throw { trunc: true }; v = (v << 1) | ((this.b[this.pos >> 3] >> (7 - (this.pos & 7))) & 1); this.pos++; } return v; }
  eg() { let z = 0; while (this.get(1) === 0) { if (++z > 20) throw { trunc: true }; } return ((1 << z) | (z ? this.get(z) : 0)) - 1; }
  bytePos() { return (this.pos + 7) >> 3; }
}
export function encodeBig(level, opts = {}) {
  const { w, h } = level, floor = level.floor || [];
  const name = cleanName(opts.name ?? level.meta?.title ?? "");
  const kind = KIND[opts.kind || "normal"];
  const arrows = level.arrows.slice().sort((a, b) => a.cells[a.cells.length - 1] - b.cells[b.cells.length - 1]);
  const bw = new BitW();
  bw.put(w - 1, 6); bw.put(h - 1, 6); bw.put(arrows.length, 11);
  let prev = -1;
  for (const a of arrows) {
    const len = a.cells.length, head = a.cells[len - 1];
    bw.eg(head - prev - 1); prev = head;
    bw.put(len - 1, 3); bw.put(DIRV[a.dir], 2);
    if (len >= 2 && stepDir(a.cells[len - 2], head, w) !== [0, 1, 2, 3][DIRV[a.dir]]) throw new Error("yön gövdeyle uyuşmuyor");
    const isKey = a.keyColor != null, isLock = a.type === "lock";
    if (isKey || isLock) { bw.put(1, 1); bw.put(isLock ? (isKey ? 3 : 2) : 1, 2); bw.put(a.lc ?? 0, 2); bw.put(a.keyColor ?? 0, 2); } else bw.put(0, 1);
    for (let i = len - 2; i >= 1; i--) bw.put(stepDir(a.cells[i], a.cells[i - 1], w), 2);
  }
  if (floor.length) {
    const fl = floor.slice().sort((a, b) => a.cell - b.cell);
    bw.eg(fl.length - 1); let pc = -1;
    for (const f of fl) { bw.eg(f.cell - pc - 1); pc = f.cell; bw.put(f.orient === "back" ? 1 : 0, 1); }
  }
  bw.flush();
  const out = [(VERSION_BIG << 4) | (kind << 2) | (floor.length ? 2 : 0) | (name ? 1 : 0), ...bw.out];
  if (name) { const b = enc.encode(name); out.push(b.length, ...b); }
  const c = crc16(out);
  out.push(c >> 8, c & 255);
  return Uint8Array.from(out);
}
export function decodeBig(bytes) {
  try {
    const L = bytes.length;
    if (L < 8) return { ok: false, err: "truncated" };
    if (crc16(bytes, L - 2) !== ((bytes[L - 2] << 8) | bytes[L - 1])) return { ok: false, err: "crc" };
    const body = L - 2, b0 = bytes[0];
    const kind = (b0 >> 2) & 3, hasName = b0 & 1, hasFloor = b0 & 2;
    if (kind === 2) return { ok: false, err: "unsupported" };
    if (kind === 3) return { ok: false, err: "format" };
    const r = new BitR(bytes, 1, body);
    const w = r.get(6) + 1, h = r.get(6) + 1, n = r.get(11);
    if (w < 2 || h < 2 || w > BIG_MAX_W || h > BIG_MAX_H) return { ok: false, err: "bounds" };
    if (n < 1 || n > BIG_MAX_ARROWS || n > w * h) return { ok: false, err: "bounds" };
    const occ = new Int16Array(w * h).fill(-1), arrows = [];
    const OPP = { U: "D", D: "U", L: "R", R: "L" };
    let prev = -1;
    for (let id = 0; id < n; id++) {
      const head = prev + 1 + r.eg(); prev = head;
      if (head >= w * h) return { ok: false, err: "bounds" };
      const len = r.get(3) + 1, dir = DIR_LIST[r.get(2)];
      let t = 0, lc = 0, kc = 0;
      if (r.get(1)) { t = r.get(2); lc = r.get(2); kc = r.get(2); if (t === 0) return { ok: false, err: "format" }; }
      const cells = [head];
      let x = head % w, y = (head / w) | 0;
      const step = (d) => { const [dx, dy] = DIRS[d]; x += dx; y += dy; if (x < 0 || y < 0 || x >= w || y >= h) throw { bounds: true }; cells.push(y * w + x); };
      if (len >= 2) { step(OPP[dir]); for (let s = 0; s < len - 2; s++) step(DIR_LIST[r.get(2)]); }
      cells.reverse();
      for (const c of cells) { if (occ[c] >= 0) return { ok: false, err: "overlap" }; occ[c] = id; }
      const arrow = { id, cells, dir, type: "normal", color: id % 6, keyColor: null, lc: null };
      if (t === 2 || t === 3) { if (lc >= KEY_COLORS) return { ok: false, err: "key" }; arrow.type = "lock"; arrow.lc = lc; }
      if (t === 1 || t === 3) { if (kc >= KEY_COLORS) return { ok: false, err: "key" }; arrow.keyColor = kc; }
      if (t === 3 && lc === kc) return { ok: false, err: "key" };
      arrows.push(arrow);
    }
    const floor = [];
    if (hasFloor) {
      const fc = r.eg() + 1;
      if (fc > w * h) return { ok: false, err: "floor" };
      let pc = -1;
      for (let i = 0; i < fc; i++) {
        const cell = pc + 1 + r.eg(); pc = cell; const orient = r.get(1) ? "back" : "fwd";
        if (cell >= w * h || occ[cell] >= 0) return { ok: false, err: "floor" };
        floor.push({ cell, kind: "mirror", orient });
      }
    }
    let p = r.bytePos(), name = "";
    if (hasName) {
      if (p >= body) return { ok: false, err: "truncated" };
      const nl = bytes[p++];
      if (nl < 1 || nl > 20 || p + nl > body) return { ok: false, err: "name" };
      name = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(p, p + nl));
      p += nl;
      if (cleanName(name) !== name) return { ok: false, err: "name" };
    }
    if (p !== body) return { ok: false, err: "trailing" };
    const keys = new Array(KEY_COLORS).fill(0);
    for (const a of arrows) if (a.keyColor != null) keys[a.keyColor]++;
    if (keys.some(k => k > 1)) return { ok: false, err: "key" };
    for (const a of arrows) if (a.type === "lock" && !keys[a.lc]) return { ok: false, err: "lock" };
    return { ok: true, kind: ["normal", "daily", "picture"][kind], level: { v: 1, w, h, arrows, floor, art: null, meta: { title: name, author: "", gen: 0 } } };
  } catch (e) {
    if (e && e.trunc) return { ok: false, err: "truncated" };
    if (e && e.bounds) return { ok: false, err: "bounds" };
    if (e instanceof TypeError) return { ok: false, err: "name" };
    return { ok: false, err: "format" };
  }
}

// ---------- yarış sonucu ----------
export function encodeResult(r) {
  const nameB = enc.encode(cleanName(r.name || "").slice(0, 12));
  const sec = Math.max(0, Math.min(65535, r.sec | 0));
  const bytes = Uint8Array.from([r.misses & 255, r.undos & 255, r.hints & 255, sec >> 8, sec & 255, nameB.length, ...nameB]);
  return b64urlEncode(bytes);
}
export function decodeResult(s) {
  const b = b64urlDecode(s);
  if (!b || b.length < 6 || b.length !== 6 + b[5] || b[5] > 24) return null;
  let name = "";
  try { name = new TextDecoder("utf-8", { fatal: true }).decode(b.subarray(6)); } catch { return null; }
  return { misses: b[0], undos: b[1], hints: b[2], sec: (b[3] << 8) | b[4], name: cleanName(name) };
}

// ---------- link ----------
export function levelToHash(level, opts) { return "#L=" + b64urlEncode(encodeLevel(level, opts)); }

export const ERR_TR = {
  format: "Bu link tanınmadı.",
  length: "Bu link çok uzun.",
  base64: "Link kopyalanırken bozulmuş olabilir.",
  crc: "Link kopyalanırken bozulmuş olabilir.",
  truncated: "Link eksik kopyalanmış olabilir.",
  newer: "Bu link daha yeni bir sürümle yapılmış, uygulamayı güncelle.",
  version: "Bu link eski bir sürümden, açılamıyor.",
  unsupported: "Bu bölüm henüz bu sürümde olmayan bir ok türü kullanıyor.",
  bookRange: "Bu bölüm kitapta yok. İlk Kıvrım’da 100 bölüm var.", expertRange: "Bu Yılan Ustası bölümü yok. Yılan Ustası’nda 100 bölüm var.", dailyRange: "Bu günlük bulmaca yok.", future: "Bu günlük bulmacanın günü henüz gelmedi.",
  bounds: "Bu bölüm bozuk.", overlap: "Bu bölüm bozuk.", dir: "Bu bölüm bozuk.",
  floor: "Bu bölüm bozuk.", key: "Bu bölüm bozuk.", lock: "Bu bölüm bozuk.",
  name: "Bu bölüm bozuk.", trailing: "Bu bölüm bozuk.",
};

// İlk Kıvrım'da 100 bölüm var (v0.3.0), Yılan Ustası'nda 100 (#X=); günlük linkleri en fazla 10 yıl ileri (uygulama gelecekteki günü ayrıca reddeder).
export const BOOK_MAX = 100, EXPERT_MAX = 100, DAILY_MAX = 3650;
export function decodeLink(hash) {
  try {
    if (typeof hash !== "string") return { ok: false, err: "format" };
    if (hash.length > MAX_HASH + 80) return { ok: false, err: "length" };
    let m = /^#R=([LDBEX])=([A-Za-z0-9_-]{1,2400})\.([A-Za-z0-9_-]{1,64})$/.exec(hash);
    if (m) {
      const ref = decodeLink("#" + m[1] + "=" + m[2]);
      if (!ref.ok) return ref;
      const result = decodeResult(m[3]);
      if (!result) return { ok: false, err: "base64" };
      return { ok: true, type: "race", ref, result };
    }
    m = /^#([LDBEX])=([A-Za-z0-9_-]{1,2400})$/.exec(hash);
    if (!m) return { ok: false, err: "format" };
    const [, t, v] = m;
    if (t === "D" || t === "B" || t === "X") {
      if (!/^\d{1,5}$/.test(v)) return { ok: false, err: "format" };
      const num = +v;
      if (num < 1 || (t === "B" && num > BOOK_MAX) || (t === "X" && num > EXPERT_MAX) || (t === "D" && num > DAILY_MAX)) return { ok: false, err: t === "B" ? "bookRange" : t === "X" ? "expertRange" : "dailyRange" };
      return { ok: true, type: t === "D" ? "daily" : t === "X" ? "expert" : "book", num };
    }
    if (t === "E") {
      if (!/^[0-9a-z]{1,7}$/.test(v)) return { ok: false, err: "format" };
      const seed = parseInt(v, 36);
      if (!(seed >= 0 && seed <= 0xffffffff)) return { ok: false, err: "bounds" };
      return { ok: true, type: "endless", seed };
    }
    const bytes = b64urlDecode(v);
    if (!bytes) return { ok: false, err: "base64" };
    const r = decodeLevel(bytes);
    return r.ok ? { ok: true, type: "level", kind: r.kind, level: r.level } : r;
  } catch {
    return { ok: false, err: "format" };
  }
}
