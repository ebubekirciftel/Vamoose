// Vamoose v0.3 bölüm paketi: büyük tahtalar (64x64'e kadar, 2047 yılana kadar) için sıkı bit biçimi.
// Kitap, Yılan Ustası ve günlük havuzu bu biçimde gelir. Arkadaş linkleri (#L=) eski codec.js biçiminde kalır.
// Bitler: w-1 (6) · h-1 (6) · n (11) · her yılan: kafa hücresi (ceil(log2(w*h))) · boy-2 (2) · yön (2) · (boy-2) geri adım (2'şer)
import { b64urlEncode, b64urlDecode } from "./codec.js";
const DL = ["U", "D", "L", "R"];
const DV = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
const OPP = { U: "D", D: "U", L: "R", R: "L" };
const bitsFor = (N) => { let b = 1; while ((1 << b) < N) b++; return b; };

export function encodePack(level) {
  const { w, h, arrows } = level, cb = bitsFor(w * h), out = [];
  let acc = 0, nb = 0;
  const put = (v, b) => { for (let i = b - 1; i >= 0; i--) { acc = (acc << 1) | ((v >> i) & 1); nb++; if (nb === 8) { out.push(acc); acc = 0; nb = 0; } } };
  put(w - 1, 6); put(h - 1, 6); put(arrows.length, 11);
  for (const a of arrows) {
    const cs = a.cells, L = cs.length, hd = cs[L - 1];
    put(hd, cb); put(L - 2, 2); put(DL.indexOf(a.dir), 2);
    for (let i = L - 2; i >= 1; i--) {           // cs[i] -> cs[i-1] (kafadan kuyruğa), ilk adım (kafa->cs[L-2]) yönün tersi
      const d = cs[i - 1] - cs[i];
      put(d === -w ? 0 : d === w ? 1 : d === -1 ? 2 : 3, 2);
    }
  }
  if (nb) out.push(acc << (8 - nb));
  return b64urlEncode(Uint8Array.from(out));
}

// Her zaman { ok, level } ya da { ok:false } döner; fırlatmaz.
export function decodePack(str) {
  try {
    const bytes = b64urlDecode(str); if (!bytes) return { ok: false };
    let p = 0;
    const get = (b) => { let v = 0; for (let i = 0; i < b; i++) { const byte = bytes[p >> 3]; if (byte === undefined) throw 0; v = (v << 1) | ((byte >> (7 - (p & 7))) & 1); p++; } return v; };
    const w = get(6) + 1, h = get(6) + 1, n = get(11), cb = bitsFor(w * h);
    const occ = new Int16Array(w * h).fill(-1), arrows = [];
    for (let id = 0; id < n; id++) {
      const hd = get(cb), L = get(2) + 2, dir = DL[get(2)];
      if (hd >= w * h) return { ok: false };
      const cells = [hd];
      let x = hd % w, y = (hd / w) | 0;
      const step = (d) => { x += DV[d][0]; y += DV[d][1]; if (x < 0 || y < 0 || x >= w || y >= h) throw 0; cells.push(y * w + x); };
      step(OPP[dir]);
      for (let i = 0; i < L - 2; i++) step(DL[get(2)]);
      cells.reverse();
      for (const c of cells) { if (occ[c] >= 0) return { ok: false }; occ[c] = id; }
      arrows.push({ id, cells, dir, type: "normal", color: id % 6, keyColor: null, lc: null });
    }
    return { ok: true, level: { v: 1, w, h, arrows, floor: [], art: null, meta: { title: "", author: "", gen: 3 } } };
  } catch { return { ok: false }; }
}
