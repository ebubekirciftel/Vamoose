// Bölüm yapıcı: çiz, kilit/anahtar/ayna, sil; her değişiklikte Worker'da üç durumlu doğrulama.
import { Board, S as CELL } from "./board.js";
import { verifyInWorker } from "./verify.js";
import { colorize, generate } from "./generator.js";
import { encodeLevel, b64urlEncode } from "./codec.js";
import { store } from "./store.js";

const $ = (id) => document.getElementById(id);
const DIRV = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
const ROT = { U: "R", R: "D", D: "L", L: "U" };
export const MAX_LINK = 1500;

function dirOf(cells, w) {
  const a = cells[cells.length - 2], b = cells[cells.length - 1];
  const d = b - a;
  return d === -w ? "U" : d === w ? "D" : d === -1 ? "L" : "R";
}
export function levelCode(level, name) { return b64urlEncode(encodeLevel(level, { name: name || "" })); }

export class Creator {
  constructor(app) {
    this.app = app;
    this.svg = $("cr-board"); this.wrap = $("cr-wrap");
    this.tool = "draw";
    this.hist = [];
    $("cr-tools").addEventListener("click", (e) => {
      const b = e.target.closest(".tool"); if (!b) return;
      this.tool = b.dataset.t;
      document.querySelectorAll("#cr-tools .tool").forEach(t => t.classList.toggle("sel", t === b));
    });
    $("cr-sizes").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      const s = +b.dataset.s;
      if (s === this.L.w) return;
      this.push();
      this.L = { v: 1, w: s, h: s, arrows: [], floor: [], art: null, meta: { title: "", author: "", gen: 0 } };
      if (this.hist.length) this.toast("Yeni tahta. Eski çizimi geri al ile getirebilirsin.");
      this.changed();
    });
    this.redo = [];
    $("cr-undo").onclick = () => { const p = this.hist.pop(); if (p) { this.redo.push(JSON.stringify(this.L)); this.L = JSON.parse(p); this.changed(true); } };
    $("cr-redo").onclick = () => { const p = this.redo.pop(); if (p) { this.hist.push(JSON.stringify(this.L)); this.L = JSON.parse(p); this.changed(true); } };
    $("cr-random").onclick = () => this.openRandom();
    this.pointers = new Map(); this.z = { s: 1, tx: 0, ty: 0 }; this.zoomEl = this.wrap.querySelector(".zoom");
    $("cr-play").onclick = () => {
      if (this.L.arrows.length < 1) { this.toast("Önce birkaç ok çiz"); return; }
      app.playTest(this.snapshot());
    };
    $("cr-share").onclick = () => { if (this.status && this.status.status === "solvable") app.openCreatorShare(this.snapshot(), this.status); };
    this.svg.addEventListener("pointerdown", (e) => this.down(e));
    this.svg.addEventListener("pointermove", (e) => this.move(e));
    this.svg.addEventListener("pointerup", (e) => this.up(e));
    this.svg.addEventListener("pointercancel", (e) => { this.pointers.delete(e.pointerId); this.drag = null; this.press = null; this.render(); });
    window.addEventListener("resize", () => this.active && this.board && this.board.fit(this.wrap));
  }
  open(level) {
    this.active = true;
    const d = level || store.get("draft");
    this.L = d && d.w ? d : { v: 1, w: 7, h: 7, arrows: [], floor: [], art: null, meta: { title: "", author: "", gen: 0 } };
    this.hist = []; this.redo = [];
    this.changed(true);
  }
  close() { this.active = false; }
  snapshot() { return JSON.parse(JSON.stringify(this.L)); }
  push() { this.hist.push(JSON.stringify(this.L)); this.redo = []; if (this.hist.length > 30) this.hist.shift(); }
  toast(msg, ms = 1800) {
    const t = $("cr-toast"); t.textContent = msg; t.className = "toast info"; t.hidden = false;
    clearTimeout(this._t); this._t = setTimeout(() => { t.hidden = true; }, ms);
  }
  normalize() {
    this.L.arrows.forEach((a, i) => { a.id = i; });
    // anahtarı olmayan kilitleri normale çevir
    const keys = new Set(this.L.arrows.filter(a => a.keyColor != null).map(a => a.keyColor));
    for (const a of this.L.arrows) if (a.type === "lock" && (!keys.has(a.lc) || a.keyColor === a.lc)) { a.type = "normal"; a.lc = null; }
    colorize(this.L);
  }
  changed(noPush) {
    this.normalize();
    store.set("draft", this.L);
    document.querySelectorAll("#cr-sizes button").forEach(b => b.classList.toggle("on", +b.dataset.s === this.L.w));
    $("cr-undo").disabled = !this.hist.length;
    $("cr-redo").disabled = !this.redo.length;
    this.zoomable = this.L.w >= 12 || this.L.h >= 12;
    if (this._zw !== this.L.w) { this._zw = this.L.w; this.z = { s: 1, tx: 0, ty: 0 }; this.applyZoom(); }
    this.stuck = null;
    this.render();
    clearTimeout(this._v);
    this.setStatus(null);
    this._v = setTimeout(() => this.validate(), 220);
  }
  render() {
    const st = store.get("settings");
    this.board = new Board(this.svg, this.L, { cb: st.colorblind, eyes: st.eyes, edit: true });
    if (this.stuck) for (const id of this.stuck) this.board.redraw(id, { stuck: true });
    this.board.fit(this.wrap);
    if (this.drag && this.drag.cells.length) {
      const NS = "http://www.w3.org/2000/svg";
      const w = this.L.w;
      const pts = this.drag.cells.map(c => `${(c % w) * CELL + CELL / 2},${Math.floor(c / w) * CELL + CELL / 2}`).join(" ");
      const mk = (attrs) => { const e = document.createElementNS(NS, "polyline"); for (const k in attrs) e.setAttribute(k, attrs[k]); this.board.topLayer.appendChild(e); };
      mk({ points: pts, fill: "none", stroke: "var(--brand)", "stroke-width": 50, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: .35 });
      mk({ points: pts, fill: "none", stroke: "var(--brand)", "stroke-width": 6, "stroke-dasharray": "14 12", "stroke-linecap": "round" });
    }
  }
  async validate() {
    const L = this.L;
    const ver = this._ver = (this._ver || 0) + 1;
    if (L.arrows.length < 3) { this.setStatus({ status: "draft" }); return; }
    const code = levelCode(L);
    if (code.length + 3 + 45 > MAX_LINK) { this.setStatus({ status: "toolong" }); return; }
    const r = await verifyInWorker(L, 900);
    if (ver !== this._ver) return;
    if (r.status === "unsolvable") {
      this.stuck = (r.cycle && r.cycle.length ? r.cycle : r.stuck) || [];
      this.render();
    }
    this.setStatus(r);
  }
  setStatus(r) {
    this.status = r;
    const el = $("cr-status");
    const sh = $("cr-share");
    const ok = r && r.status === "solvable";
    sh.disabled = !ok;
    sh.innerHTML = ok ? `<svg><use href="#i-share"/></svg>Linki paylaş` : `<svg><use href="#t-lock"/></svg>Paylaşım kapalı`;
    if (!r) { el.innerHTML = `<div class="status unk" role="status" style="border-color:var(--stroke);background:var(--surface)"><svg><use href="#i-hint"/></svg><div><div class="lbl" style="color:var(--text-2)">Kontrol ediliyor</div><div class="sub">Çözücü tahtana bakıyor</div></div></div>`; return; }
    const S = {
      solvable: ["ok", "i-ok", "Çözülebilir", () => `${this.L.arrows.length} hamlede biter · zorluk: ${r.difficulty ? r.difficulty.label : "Orta"}`],
      unsolvable: ["bad", "i-bad", "Çözülemez", () => (r.cycle && r.cycle.length) ? `Kırmızı çizgili ${r.cycle.length} ok birbirini kilitliyor` : `Kırmızı çizgili ${(r.stuck || []).length} ok hiç çıkamıyor`],
      unverified: ["unk", "i-unk", "Doğrulanamadı", () => "Tahta çok karmaşık, süre doldu. Biraz sadeleştir."],
      draft: ["unk", "i-unk", "Taslak", () => "Paylaşmak için en az 3 ok çiz."],
      toolong: ["bad", "i-bad", "Link çok uzun", () => "Biraz ok sil ya da tahtayı küçült."],
    }[r.status] || ["unk", "i-unk", "Doğrulanamadı", () => "Tahta kontrol edilemedi."];
    el.innerHTML = `<div class="status ${S[0]}" role="status"><svg><use href="#${S[1]}"/></svg><div><div class="lbl">${S[2]}</div><div class="sub"></div></div></div>`;
    el.querySelector(".sub").textContent = S[3]();
  }

  // ---------- rastgele doldur ----------
  openRandom() {
    const opt = { dens: 2, sp: 0 };
    const seg = (name, items, key) => `<div class="opt-row"><span class="small muted">${name}</span><div class="seg" data-k="${key}">${items.map((t, i) => `<button data-v="${i}" class="${opt[key] === i ? "on" : ""}">${t}</button>`).join("")}</div></div>`;
    this.app.openSheet(`<div class="sheet-h"><div class="h2">Rastgele doldur</div><button class="icon-btn" aria-label="Kapat" data-act="close-sheet"><svg><use href="#i-close"/></svg></button></div>
      <p class="small muted">${this.L.w}×${this.L.h} tahta, çözülebilir olacak şekilde dolar. Mevcut çizimin geri al ile geri gelir.</p>
      ${seg("Yoğunluk", ["Seyrek", "Orta", "Sık"], "dens")}${seg("Özel öğe", ["Yok", "Kilit", "Ayna"], "sp")}
      <button class="btn primary block" id="rnd-go"><svg><use href="#i-dice"/></svg>Doldur</button>`);
    const body = $("sheet-body");
    body.onclick = (e) => {
      const b = e.target.closest(".seg button"); if (!b) return;
      const k = b.parentElement.dataset.k; opt[k] = +b.dataset.v;
      b.parentElement.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
    };
    $("rnd-go").onclick = () => { this.app.closeSheet(); this.randomFill(opt); };
  }
  randomFill({ dens, sp }) {
    const { w, h } = this.L;
    const keep = [0.4, 0.68, 1][dens], lenAvg = [2.6, 2.4, 2.3][dens];
    let g = null, seed = (Date.now() ^ (Math.random() * 4294967296)) >>> 0;
    const params = { w, h, lenAvg, maxLen: 6, locks: sp === 1 ? (w >= 9 ? 2 : 1) : 0, mirrors: sp === 2 ? Math.max(1, Math.round(w * h / 40)) : 0, maxHoles: Math.max(2, Math.round(w * h * 0.04)), attempts: 40 };
    const wantOk = (x) => x && (!params.locks || x.level.arrows.some(a => a.type === "lock")) && (!params.mirrors || (x.level.floor || []).length > 0);
    for (let k = 0; k < 12 && !wantOk(g); k++) g = generate((seed + k * 7919) >>> 0, params);
    if (!wantOk(g)) g = null;
    let note = "";
    if (!g && sp) { g = generate(seed, { ...params, locks: 0, mirrors: 0 }); note = sp === 1 ? "Bu tahtaya kilit sığmadı: kilitsiz dolduruldu" : "Bu tahtaya ayna sığmadı: aynasız dolduruldu"; }
    if (!g) { this.toast("Doldurulamadı, tekrar dene"); return; }
    const L = g.level;
    // Seyrek/Orta: bazı okları çıkar. Ok çıkarmak çözülebilirliği bozmaz (hiçbir şey tahtaya ok eklemez); anahtarı giden kilit normale döner.
    if (keep < 1) {
      const rnd = ((a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; })(seed ^ 0x5bd1e995);
      const target = Math.max(3, Math.round(L.arrows.length * keep));
      // kilitli ok ve anahtarı asla çıkarılmaz: seçilen özel öğe tahtada kalsın
      const idx = L.arrows.map((_, i) => i).filter(i => L.arrows[i].type !== "lock" && L.arrows[i].keyColor == null);
      for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
      const drop = new Set(idx.slice(0, Math.max(0, L.arrows.length - target)));
      L.arrows = L.arrows.filter((_, i) => !drop.has(i));
    }
    this.push();
    this.L = { v: 1, w, h, arrows: L.arrows, floor: L.floor, art: null, meta: { title: "", author: "", gen: 1 } };
    this.changed(true);
    const nl = this.L.arrows.filter(a => a.type === "lock").length, nm = (this.L.floor || []).length;
    store.update("stats", s => { s.randomFills++; });
    this.toast(note || `${this.L.arrows.length} ok yerleştirildi` + (nl ? ` · ${nl} kilit` : "") + (nm ? ` · ${nm} ayna` : ""), note ? 3200 : undefined);
  }

  // ---------- düzenleme ----------
  at(e) { return this.board.cellAt(e.clientX, e.clientY); }
  occ() { const o = new Int16Array(this.L.w * this.L.h).fill(-1); this.L.arrows.forEach((a, i) => a.cells.forEach(c => { o[c] = i; })); return o; }
  mirrorAt(c) { return this.L.floor.findIndex(f => f.cell === c); }
  applyZoom() {
    const W = this.wrap.clientWidth, H = this.wrap.clientHeight, k = this.z.s;
    this.z.tx = Math.min(0, Math.max(W - W * k, this.z.tx));
    this.z.ty = Math.min(0, Math.max(H - H * k, this.z.ty));
    if (k <= 1.001) { this.z.s = 1; this.z.tx = 0; this.z.ty = 0; }
    this.zoomEl.style.transform = this.z.s === 1 ? "" : `translate(${this.z.tx}px,${this.z.ty}px) scale(${this.z.s})`;
  }
  down(e) {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2 && this.zoomable) {
      // iki parmak: yakınlaştır + kaydır. Yarım kalan çizim/dokunuş iptal (can yakmaz, ok eklenmez).
      const [a, b] = [...this.pointers.values()], r = this.wrap.getBoundingClientRect();
      this.drag = null; this.press = null;
      this.gesture = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx0: (a.x + b.x) / 2 - r.left, my0: (a.y + b.y) / 2 - r.top, s0: this.z.s, tx0: this.z.tx, ty0: this.z.ty };
      this.render(); return;
    }
    if (this.pointers.size > 1) return;
    const h = this.at(e); if (!h || h.cell < 0) return;
    e.preventDefault();
    try { this.svg.setPointerCapture(e.pointerId); } catch {}
    const occ = this.occ();
    this.press = { cell: h.cell, moved: false };
    if (this.tool === "draw" && occ[h.cell] < 0 && this.mirrorAt(h.cell) < 0) { this.drag = { cells: [h.cell] }; this.render(); }
  }
  move(e) {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.gesture && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()], r = this.wrap.getBoundingClientRect(), g = this.gesture;
      const k = Math.max(1, Math.min(3, g.s0 * Math.hypot(a.x - b.x, a.y - b.y) / g.d0));
      const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
      this.z.s = k;
      this.z.tx = mx - (g.mx0 - g.tx0) * (k / g.s0);
      this.z.ty = my - (g.my0 - g.ty0) * (k / g.s0);
      this.applyZoom(); return;
    }
    if (!this.drag || this.pointers.size > 1) return;
    const h = this.at(e); if (!h || h.cell < 0) return;
    const cells = this.drag.cells, last = cells[cells.length - 1], w = this.L.w;
    if (h.cell === last) return;
    if (cells.length >= 2 && h.cell === cells[cells.length - 2]) { cells.pop(); this.render(); return; }
    const lx = last % w, ly = Math.floor(last / w), x = h.cell % w, y = Math.floor(h.cell / w);
    if (Math.abs(lx - x) + Math.abs(ly - y) !== 1) return;
    if (cells.includes(h.cell) || this.occ()[h.cell] >= 0 || this.mirrorAt(h.cell) >= 0) return;
    if (cells.length >= 8) { this.toast("Bir ok en fazla 8 hücre"); return; }
    cells.push(h.cell); this.press.moved = true; this.render();
  }
  up(e) {
    this.pointers.delete(e.pointerId);
    if (this.gesture) { if (!this.pointers.size) this.gesture = null; this.press = null; this.drag = null; return; }   // dokunma yalnızca parmak kalkınca ve tek parmakken
    const press = this.press; this.press = null;
    if (!press) return;
    if (this.drag) {
      const cells = this.drag.cells; this.drag = null;
      if (this.L.arrows.length >= 150) { this.toast("En fazla 150 ok"); this.render(); return; }
      this.push();
      this.L.arrows.push({ id: 0, cells, dir: cells.length >= 2 ? dirOf(cells, this.L.w) : "U", type: "normal", color: 0, keyColor: null, lc: null });
      if (cells.length === 1) this.toast("Tek hücreli ok: yönünü çevirmek için ona dokun");
      this.changed(); return;
    }
    const c = press.cell, occ = this.occ(), ai = occ[c], A = ai >= 0 ? this.L.arrows[ai] : null, mi = this.mirrorAt(c);
    const keysIn = () => this.L.arrows.filter(a => a.keyColor != null).map(a => a.keyColor);
    switch (this.tool) {
      case "draw":
        if (!A) return;
        this.push();
        if (A.cells.length === 1) A.dir = ROT[A.dir];
        else { A.cells.reverse(); A.dir = dirOf(A.cells, this.L.w); }
        break;
      case "key":
        if (!A) { this.toast("Anahtar yapmak için bir oka dokun"); return; }
        this.push();
        if (A.keyColor != null) { A.keyColor = null; }
        else {
          const used = new Set(keysIn());
          const free = [0, 1, 2, 3].find(k => !used.has(k) && k !== A.lc);
          if (free == null) { this.hist.pop(); this.toast("En fazla 4 anahtar rengi"); return; }
          A.keyColor = free;
        }
        break;
      case "lock": {
        if (!A) { this.toast("Kilitlemek için bir oka dokun"); return; }
        const keys = keysIn().filter(k => k !== A.keyColor).sort();
        if (!keys.length) { this.toast("Önce Anahtar aracıyla bir oku anahtar yap"); return; }
        this.push();
        if (A.type !== "lock") { A.type = "lock"; A.lc = keys[0]; }
        else {
          const i = keys.indexOf(A.lc);
          if (i >= 0 && i < keys.length - 1) A.lc = keys[i + 1];
          else { A.type = "normal"; A.lc = null; }
        }
        break;
      }
      case "mirror":
        if (A) { this.toast("Ayna boş hücreye konur"); return; }
        this.push();
        if (mi < 0) this.L.floor.push({ cell: c, kind: "mirror", orient: "fwd" });
        else if (this.L.floor[mi].orient === "fwd") this.L.floor[mi].orient = "back";
        else this.L.floor.splice(mi, 1);
        break;
      case "erase":
        if (A) { this.push(); this.L.arrows.splice(ai, 1); }
        else if (mi >= 0) { this.push(); this.L.floor.splice(mi, 1); }
        else return;
        break;
    }
    this.changed();
  }
}
