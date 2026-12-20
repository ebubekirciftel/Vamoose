// Bölüm yapıcı: çiz, kilit/anahtar/ayna, sil; her değişiklikte Worker'da üç durumlu doğrulama.
import { Board, S as CELL } from "./board.js";
import { verifyInWorker, fillInWorker } from "./verify.js";
import { colorize } from "./generator.js";
import { THINK_LABELS as DIFFS } from "./think.js";
import { bookWarnings } from "./creator-rules.js";
import { BANK_MIN, loadBank, pickBoard } from "./bank.js";
import { encodeLevel, b64urlEncode } from "./codec.js";
import { store } from "./store.js";
import { setupMinimapToggle } from "./minimap-toggle.js";

const $ = (id) => document.getElementById(id);
const DIRV = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
const ROT = { U: "R", R: "D", D: "L", L: "U" };
export const MAX_LINK = 2000;          // v0.3.2: 1500 -> 2000 (40x40 bölüm kodu en çok ~1500 karakter)
let lastDiff = 1;                      // son seçilen zorluk (oturum boyunca)
export const SIZES = [12, 16, 20, 25, 30, 35, 40];   // v0.3.2: 5/7/9 kaldırıldı (yalnız bankası olan boyutlar)
export const BIG_FROM = 16;            // bu boy ve üstü: "büyük tahta" (yakınlaştırma + Worker'da rastgele doldurma)
export const MAX_ARROWS_CREATOR = 1200;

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
      this.tool = b.dataset.t; this.setMode("draw");
      document.querySelectorAll("#cr-tools .tool").forEach(t => t.classList.toggle("sel", t === b));
    });
    $("cr-sizes").addEventListener("click", () => this.openSizes());
    this.redo = [];
    $("cr-undo").onclick = () => { const p = this.hist.pop(); if (p) { this.redo.push(JSON.stringify(this.L)); this.L = JSON.parse(p); this.changed(true); } };
    $("cr-redo").onclick = () => { const p = this.redo.pop(); if (p) { this.hist.push(JSON.stringify(this.L)); this.L = JSON.parse(p); this.changed(true); } };
    $("cr-random").onclick = () => this.openRandom();
    this.pointers = new Map(); this.z = { s: 1, tx: 0, ty: 0 }; this.zoomEl = this.wrap.querySelector(".zoom");
    this.mode = "draw"; this.minimap = $("cr-minimap");
    this.mmT = setupMinimapToggle(this.minimap, () => { if (this.L && this.board) { this.drawMinimap(); this.refit(); } });   // önce harita boyutu kesinleşsin, sonra alt şeride göre sığdır   // aç/kapa: alt şerit değişir -> sığdırma yeniden
    $("cr-ctl").querySelector(".cr-modes").addEventListener("click", (e) => { const b = e.target.closest("button[data-m]"); if (b) this.setMode(b.dataset.m); });
    $("cr-zin").onclick = () => this.zoomBy(1.6);
    $("cr-zout").onclick = () => this.zoomBy(1 / 1.6);
    $("cr-zfit").onclick = () => { this.z = { s: 1, tx: 0, ty: 0 }; this.applyZoom(); };
    const mm = this.minimap;
    mm.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); this._mmDrag = true; try { mm.setPointerCapture(e.pointerId); } catch {} this.minimapJump(e); });
    mm.addEventListener("pointermove", (e) => { if (this._mmDrag) this.minimapJump(e); });
    const mmEnd = () => { this._mmDrag = false; };
    mm.addEventListener("pointerup", mmEnd); mm.addEventListener("pointercancel", mmEnd);
    this.wrap.addEventListener("wheel", (e) => this.wheelZoom(e), { passive: false });
    window.addEventListener("pagehide", () => { if (this._ds) { clearTimeout(this._ds); this._ds = null; store.set("draft", this.L); } });
    $("cr-play").onclick = () => {
      if (this.L.arrows.length < 1) { this.toast("Önce birkaç ok çiz"); return; }
      app.playTest(this.snapshot());
    };
    $("cr-share").onclick = () => { if (this.status && this.status.status === "solvable") app.openCreatorShare(this.snapshot(), this.status); };
    this.svg.addEventListener("pointerdown", (e) => this.down(e));
    this.svg.addEventListener("pointermove", (e) => this.move(e));
    this.svg.addEventListener("pointerup", (e) => this.up(e));
    this.svg.addEventListener("pointercancel", (e) => { this.pointers.delete(e.pointerId); if (!this.pointers.size) this.gesture = null; this.drag = null; this.press = null; this.renderDrag(); });
    window.addEventListener("resize", () => this.active && this.board && this.refit());
  }
  open(level) {
    this.active = true;
    const d = level || store.get("draft");
    this.L = d && d.w ? d : { v: 1, w: 12, h: 12, arrows: [], floor: [], art: null, meta: { title: "", author: "", gen: 0 } };
    // eski kayıtlı taslak 5/7/9 (ya da listede olmayan boyut): güvenle 12×12 boş tahtaya düş
    // v0.3.5: düzenlemek için açılan eski 5/7/9 bölüm de 12×12 boş tahtaya düşer (Bölüm yap artık bu boyutları tanımıyor)
    if (!(this.L.w === this.L.h && SIZES.includes(this.L.w))) this.L = { v: 1, w: 12, h: 12, arrows: [], floor: [], art: null, meta: { title: "", author: "", gen: 0 } };
    this.hist = []; this.redo = []; this.mode = "draw"; this._zw = null;
    this.st = store.get("settings");
    this.changed(true);
    // büyük tahta boşsa çizilebilir boyda başla (hücre ~30 px); doluysa tamamını göster
    if (!this.L.arrows.length) this.focusStart();
    requestAnimationFrame(() => this.active && this.board && this.refit());
  }
  close() { this.active = false; clearTimeout(this._v); clearTimeout(this._ds); if (this._ds) { this._ds = null; store.set("draft", this.L); } }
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
  isBig() { return Math.max(this.L.w, this.L.h) >= BIG_FROM; }
  // opt.added: yalnızca sona bir ok eklendi -> tahtayı baştan kurmadan o oku ekle (40x40'ta her çizimde 50-120 ms kazandırır)
  changed(noPush, opt) {
    this.normalize();
    this._occ = null;
    // taslak: büyük tahtada her dokunuşta değil, kısa gecikmeyle yazılır (localStorage eşzamanlı)
    clearTimeout(this._ds);
    if (this.isBig()) this._ds = setTimeout(() => { this._ds = null; store.set("draft", this.L); }, 400); else { this._ds = null; store.set("draft", this.L); }
    $("cr-sizes").innerHTML = `<span>${this.L.w}×${this.L.h}</span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 L6 8 L9.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    $("cr-sizes").setAttribute("aria-label", `Tahta boyutu: ${this.L.w}×${this.L.h}. Değiştirmek için dokun`);
    $("cr-undo").disabled = !this.hist.length;
    $("cr-redo").disabled = !this.redo.length;
    this.zoomable = Math.max(this.L.w, this.L.h) >= 12;
    $("cr-ctl").hidden = !this.zoomable;
    this.mmT.setAvailable(Math.max(this.L.w, this.L.h) >= 20);
    this.updateHint();
    let sizeChanged = false;
    if (this._zw !== this.L.w) { this._zw = this.L.w; this.z = { s: 1, tx: 0, ty: 0 }; sizeChanged = true; }
    const hadStuck = !!this.stuck;
    this.stuck = null;
    if (opt && opt.added && !sizeChanged && !hadStuck && this.board && this.board.L === this.L && this.board.groups.size === this.L.arrows.length - 1) {
      const a = this.L.arrows[this.L.arrows.length - 1];
      const g = this.board.drawArrow(a, {});
      this.board.arrowLayer.appendChild(g); this.board.groups.set(a.id, g);
      this.renderDrag(); this.drawMinimap();
    } else { this.render(); if (sizeChanged) this.refit(); }
    clearTimeout(this._v);
    this.setStatus(null);
    this._v = setTimeout(() => this.validate(), this.isBig() ? 320 : 220);
  }
  render() {
    const st = this.st || store.get("settings");
    this._dragEls = null;
    this.svg.classList.remove("big");
    this.board = new Board(this.svg, this.L, { cb: st.colorblind, eyes: st.eyes, edit: true });
    this.refit();
    if (this.stuck) for (const id of this.stuck) this.board.redraw(id, { stuck: true });
    this.renderDrag();
    this.drawMinimap();
  }
  // sürükleme önizlemesi: tahtayı baştan kurmadan yalnızca iki çizgiyi günceller
  renderDrag() {
    if (this._dragEls) { for (const e of this._dragEls) e.remove(); this._dragEls = null; }
    if (!this.board || !this.drag || !this.drag.cells.length) return;
    const NS = "http://www.w3.org/2000/svg", w = this.L.w;
    const pts = this.drag.cells.map(c => `${(c % w) * CELL + CELL / 2},${Math.floor(c / w) * CELL + CELL / 2}`).join(" ");
    const mk = (attrs) => { const e = document.createElementNS(NS, "polyline"); for (const k in attrs) e.setAttribute(k, attrs[k]); this.board.topLayer.appendChild(e); return e; };
    this._dragEls = [
      mk({ points: pts, fill: "none", stroke: "var(--brand)", "stroke-width": 50, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: .35 }),
      mk({ points: pts, fill: "none", stroke: "var(--brand)", "stroke-width": 6, "stroke-dasharray": "14 12", "stroke-linecap": "round" }),
    ];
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
      if (this.board && this.board.L === L) for (const id of this.stuck) this.board.redraw(id, { stuck: true });   // tahtayı baştan kurmadan yalnızca takılanları işaretle
      else this.render();
      this.drawMinimap();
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
      solvable: ["ok", "i-ok", "Çözülebilir", () => `${this.L.arrows.length} hamlede biter · zorluk: ${r.difficulty ? r.difficulty.label + (r.difficulty.score != null ? " (" + r.difficulty.score + "/100)" : "") : "Orta"}`],
      unsolvable: ["bad", "i-bad", "Çözülemez", () => (r.cycle && r.cycle.length) ? `Kırmızı çizgili ${r.cycle.length} ok birbirini kilitliyor` : `Kırmızı çizgili ${(r.stuck || []).length} ok hiç çıkamıyor`],
      unverified: ["unk", "i-unk", "Doğrulanamadı", () => "Tahta çok karmaşık, süre doldu. Biraz sadeleştir."],
      draft: ["unk", "i-unk", "Taslak", () => "Paylaşmak için en az 3 ok çiz."],
      toolong: ["bad", "i-bad", "Link çok uzun", () => "Biraz ok sil ya da tahtayı küçült."],
    }[r.status] || ["unk", "i-unk", "Doğrulanamadı", () => "Tahta kontrol edilemedi."];
    el.innerHTML = `<div class="status ${S[0]}" role="status"><svg><use href="#${S[1]}"/></svg><div><div class="lbl">${S[2]}</div><div class="sub"></div></div></div>`;
    el.querySelector(".sub").textContent = S[3]();
    // kitap kuralı uyarıları (engel değil)
    let W = r.warnings; if (!W) { try { W = bookWarnings(this.L); } catch { W = []; } }
    if (W.length) {
      const d = document.createElement("div"); d.className = "rule-warn"; d.setAttribute("role", "note");
      const h = document.createElement("div"); h.className = "rw-h"; h.textContent = "Kitap kurallarına uymayan yerler (engel değil, paylaşabilirsin)"; d.appendChild(h);
      for (const x of W) { const p = document.createElement("div"); p.dataset.k = x.k; p.textContent = "• " + x.t; d.appendChild(p); }
      el.appendChild(d);
    }
  }

  // ---------- rastgele doldur ----------
  // v0.3.2: tüm boyutlarda gen(boyut, zorluk) — Worker'da, ilerleme çubuğuyla. Kitap kuralları: en uzun seri <=3, şerit kuyruğu <=2, süpürme <=%34, paralel yığın yok.
  openRandom() {
    const opt = { diff: lastDiff, sp: 0 };
    const seg = (name, items, key, cls = "") => `<div class="opt-row"><span class="small muted">${name}</span><div class="seg ${cls}" data-k="${key}">${items.map((t, i) => `<button data-v="${i}" class="${opt[key] === i ? "on" : ""}">${t}</button>`).join("")}</div></div>`;
    const N = Math.max(this.L.w, this.L.h), small = N <= 9;
    // Tüm boyutlar önce hazır bölüm bankasından gelir (zorluk seçilir). 5/7/9: kilit/ayna istenirse ya da banka yoksa canlı üretici (yalnızca Kolay).
    this.app.openSheet(`<div class="sheet-h"><div class="h2">Rastgele doldur</div><button class="icon-btn" aria-label="Kapat" data-act="close-sheet"><svg><use href="#i-close"/></svg></button></div>
      <p class="small muted">${this.L.w}×${this.L.h} tahta, hazır bölüm bankasından gelir: çözülebilir, kitap kurallarına uygun ve seçtiğin zorlukta. Zorluk ok sayısına değil, ne kadar düşünmen gerektiğine bakar (tuzak oklar, aynı anda açık ok sayısı). Her seferinde farklı bir yönde (döndürülmüş/yansıtılmış) gelir. Mevcut çizimin geri al ile geri gelir.${small ? " Kilit ya da ayna seçersen tahta bankadan değil, canlı üretilir ve Kolay olur." : ""}</p>
      ${seg("Zorluk", DIFFS, "diff", "diff4")}${small ? seg("Özel öğe", ["Yok", "Kilit", "Ayna"], "sp") : ""}
      <button class="btn primary block" id="rnd-go"><svg><use href="#i-dice"/></svg>Doldur</button>`);
    const body = $("sheet-body");
    body.onclick = (e) => {
      const b = e.target.closest(".seg button"); if (!b) return;
      const k = b.parentElement.dataset.k; opt[k] = +b.dataset.v;
      b.parentElement.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
    };
    $("rnd-go").onclick = () => { lastDiff = opt.diff; this.app.closeSheet(); this.randomFill({ difficulty: DIFFS[opt.diff], sp: small ? opt.sp : 0 }); };
  }
  // İlerleme kartı (tahtanın üstünde): süre çubuğu + en yakın deneme + İptal
  genCard(show, txt, frac) {
    let el = $("cr-gen");
    if (!el) {
      el = document.createElement("div"); el.id = "cr-gen"; el.className = "gen-card"; el.setAttribute("role", "status");
      el.innerHTML = `<div class="gen-t"></div><div class="gen-bar"><i></i></div><div class="gen-s small muted"></div><button class="btn" id="cr-gen-x">İptal</button>`;
      this.wrap.appendChild(el);
      for (const ev of ["pointerdown", "touchstart", "touchmove"]) el.addEventListener(ev, (e) => e.stopPropagation());
      $("cr-gen-x").onclick = () => { this._cancelled = true; this._genP && this._genP.cancel(); };
    }
    el.hidden = !show;
    if (show) { el.querySelector(".gen-t").textContent = txt[0]; el.querySelector(".gen-s").textContent = txt[1]; el.querySelector(".gen-bar i").style.width = Math.round(100 * Math.min(1, frac)) + "%"; }
  }
  // 12–40: bankadan çek, D4 varyantı uygula, tahtaya koy. Boyut bankada yoksa / yüklenemezse dürüst mesaj.
  async randomFillBank({ difficulty }) {
    if (this._filling) return;
    const { w, h } = this.L, N = Math.max(w, h);
    this._filling = true; $("cr-random").disabled = true;
    this.toast("Bölüm bankası yükleniyor…", 8000);
    let bank = null;
    try { bank = await loadBank(N); } catch { bank = null; }
    this._filling = false; $("cr-random").disabled = false;
    if (!this.active) return;
    if (!bank) {
      if (N <= 9) { this.randomFillLive({ difficulty: "Kolay", sp: 0, note: `${N}×${N} bankada yok: Kolay, canlı dolduruldu` }); return; }
      this.toast(`${N}×${N} için bölüm bankası yüklenemedi. Bağlantını kontrol edip tekrar dene.`, 4200); return;
    }
    if (this.L.w !== w || this.L.h !== h) { this.toast("Tahta boyutu değişti, doldurma iptal", 2200); return; }
    const pick = pickBoard(bank, difficulty, Math.random, N);
    if (!pick) { this.toast("Bankada uygun bölüm yok", 3000); return; }
    const L = pick.level;
    if (L.w !== w || L.h !== h) { this.toast("Bankadaki bölüm boyutu uymuyor", 3000); return; }
    this.push();
    this.L = { v: 1, w, h, arrows: L.arrows, floor: L.floor || [], art: null, meta: { title: "", author: "", gen: 1 } };
    this.lastFill = { difficulty, bank: true, picked: pick.difficulty, boardIdx: pick.boardIdx, variant: pick.variant, bankScore: pick.score };
    this.changed(true);
    store.update("stats", s => { s.randomFills++; });
    this.toast(pick.note || `${pick.difficulty} · ${this.L.arrows.length} ok (bankadan)`, pick.note ? 4000 : 2400);
  }
  randomFill({ difficulty, sp }) {
    if (!sp && Math.max(this.L.w, this.L.h) >= BANK_MIN) return this.randomFillBank({ difficulty });
    return this.randomFillLive({ difficulty: "Kolay", sp });
  }
  // canlı üretici (yalnızca 5/7/9): Worker'da gen(); düşünme ölçüsü bu boyutta yalnızca Kolay verir
  async randomFillLive({ difficulty, sp, note: preNote }) {
    if (this._filling) return;
    const { w, h } = this.L, N = Math.max(w, h);
    const budgetMs = N >= 36 ? 14000 : N >= 28 ? 11000 : N >= 16 ? 7000 : 2500;
    this._filling = true; $("cr-random").disabled = true;
    const seed = (Date.now() ^ (Math.random() * 4294967296)) >>> 0, t0 = performance.now();
    this._genStat = null; this._cancelled = false;
    this.genCard(true, [`${difficulty} bölüm hazırlanıyor…`, "Başlıyor"], 0);
    const tick = setInterval(() => { const st = this._genStat; this.genCard(true, [`${difficulty} bölüm hazırlanıyor…`, st ? `Deneme ${st.tries} · en yakın: ${st.label || "—"} (${st.best ?? "—"}/100)` : "Deneme 1…"], (performance.now() - t0) / budgetMs); }, 250);
    const P = this._genP = fillInWorker({ w, h, difficulty, sp, seed, budgetMs }, budgetMs + 6000, (m) => { this._genStat = m; });
    const r = await P;
    clearInterval(tick); this._genP = null;
    this._filling = false; $("cr-random").disabled = false; this.genCard(false);
    if (!this.active) return;
    if (!r) { const quick = performance.now() - t0 < budgetMs - 500; this.toast(this._cancelled ? "Doldurma iptal edildi" : quick ? "Doldurulamadı, tekrar dene" : `${w}×${h} tahtada ${difficulty} için kurallara uyan bir tahta bulunamadı. Bir üst zorluğu dene.`, 3600); return; }
    if (this.L.w !== w || this.L.h !== h) { this.toast("Tahta boyutu değişti, doldurma iptal", 2200); return; }
    const L = r.level;
    this.push();
    this.L = { v: 1, w, h, arrows: L.arrows, floor: L.floor, art: null, meta: { title: "", author: "", gen: 1 } };
    this.lastFill = { difficulty, rating: r.rating, sweep: r.sweep, stacks: r.stacks, stats: r.stats };
    this.changed(true);
    const nl = this.L.arrows.filter(a => a.type === "lock").length, nm = (this.L.floor || []).length;
    store.update("stats", s => { s.randomFills++; });
    const got = r.rating && r.rating.label;
    const msg = r.note || preNote || (got === difficulty ? `${difficulty} · ${this.L.arrows.length} ok` : `${difficulty} istendi, ${got} çıktı (bu boyutta tutmadı) · ${this.L.arrows.length} ok`) + (nl ? ` · ${nl} kilit` : "") + (nm ? ` · ${nm} ayna` : "");
    this.toast(msg, 3400);
  }

  // ---------- düzenleme ----------
  at(e) { return this.board.cellAt(e.clientX, e.clientY); }
  occ() {
    if (this._occ) return this._occ;
    const o = new Int16Array(this.L.w * this.L.h).fill(-1);
    this.L.arrows.forEach((a, i) => a.cells.forEach(c => { o[c] = i; }));
    return (this._occ = o);
  }
  mirrorAt(c) { return this.L.floor.findIndex(f => f.cell === c); }

  // ---------- yakınlaştırma / kaydırma (Yılan Ustası ile aynı yöntem: CSS ölçeği değil SVG viewBox; 40x40'ta kare süresi 16.7 ms) ----------
  // v0.3.2: mini harita / düğme tahtanın üstüne binmesin: büyük tahtada (>=20) altta şerit ayrılır.
  // Tahta eski yerinden (tam ortalı) yukarı kaydırılmaz; yalnız gerekirse küçülür ve ÜST kenarı eski yerinde kalır.
  mmReserve() {
    if (!this.mmT || !this.mmT.available || !this.mmT.dock.offsetHeight) return 0;
    const wr = this.wrap.getBoundingClientRect(), dr = this.mmT.dock.getBoundingClientRect();
    return Math.max(0, wr.bottom - dr.top + 10);
  }
  refit() {
    if (!this.board) return;
    const W = this.wrap.clientWidth, H = this.wrap.clientHeight, pd = this.board.pad;
    // v0.3.3: ekran gizliyken (0×0) sığdırma yapılmaz; yoksa yakınlaşmış tahtada viewBox "Infinity/NaN" olur.
    // Tekrar görünür olunca open() yeniden sığdırır.
    if (!W || !H) return;
    const vw = this.L.w * CELL + 2 * pd, vh = this.L.h * CELL + 2 * pd;
    const k0 = Math.min(W / vw, H / vh), bw0 = vw * k0, bh0 = vh * k0;       // eski sığdırma (tam alan, ortalı)
    const rb = this.mmReserve();
    let k = k0, top = (H - bh0) / 2;
    if (rb > 0) {
      // üst kenar eski yerinde kalsın; alttan küçülsün (gerekirse)
      top = (H - bh0) / 2;
      k = Math.min(k0, Math.max(0.05, (H - rb - top) / vh));
    }
    const bw = Math.floor(vw * k), bh = Math.floor(vh * k);
    this.svg.style.width = bw + "px"; this.svg.style.height = bh + "px";
    this.cell = k * CELL;
    this.fitW = bw; this.fitH = bh;
    this._bx = (W - bw) / 2; this._by = rb > 0 ? top : (H - bh) / 2;
    this._vb = true; this.applyZoom();
  }
  maxZoom() { const c = this.cell || 20; return Math.max(3, Math.min(8, 46 / c)); }
  boardBox() {
    const W = this.wrap.clientWidth, H = this.wrap.clientHeight;
    const bw = this.fitW || W, bh = this.fitH || H;
    return { W, H, bw, bh, bx: this._bx ?? (W - bw) / 2, by: this._by ?? (H - bh) / 2 };
  }
  applyZoom() {
    const { W, H, bw, bh, bx, by } = this.boardBox(); let s = this.z.s;
    if (!W || !H || !bw || !bh) return;   // v0.3.3: gizli/ölçüsüz kapta viewBox hesaplanmaz (0'a bölme -> Infinity)
    const ex = this.mmT ? this.mmT.extra() : 0;
    // sağ kenar payı: açıkken kapatma düğmesi haritanın solunda -> yatay kaplanan alan daha geniş
    const exX = this.mmT && this.mmT.available && this.mmT.dock.offsetWidth ? Math.max(ex, this.wrap.getBoundingClientRect().right - this.mmT.dock.getBoundingClientRect().left + 6) : ex;
    // tahta görünümden küçükse: ortalı; alt şerit varsa şeritli alana ortalı (üst kenarı eski yerinden aşağı inmez)
    const clamp = (t, V, b0, bl, e) => s * bl >= V ? Math.min(-s * b0, Math.max(V - s * (b0 + bl) - e, t)) : b0 - s * b0;
    this.z.tx = clamp(this.z.tx, W, bx, bw, exX);
    this.z.ty = clamp(this.z.ty, H, by, bh, ex);
    if (s <= 1.001) { this.z.s = 1; this.z.tx = 0; this.z.ty = 0; }
    const svg = this.svg, pd = this.board.pad, VW = this.L.w * CELL + 2 * pd, VH = this.L.h * CELL + 2 * pd;
    // sığdırılmış tahtanın dikey konumu (alt şerit varsa üstte kalır): ortalamadan sapma kadar kaydır
    svg.style.position = "relative";
    svg.style.top = this.z.s === 1 && this.mmReserve() > 0 ? (by - (H - bh) / 2).toFixed(1) + "px" : "";
    if (this.z.s === 1) {
      if (this._vb) { svg.style.width = bw + "px"; svg.style.height = bh + "px"; svg.setAttribute("viewBox", `${-pd} ${-pd} ${VW} ${VH}`); this._vb = false; }
    } else {
      const k = VW / bw, s2 = this.z.s;
      svg.style.width = W + "px"; svg.style.height = H + "px"; this._vb = true;
      svg.setAttribute("viewBox", `${((-this.z.tx) / s2 - bx) * k - pd} ${((-this.z.ty) / s2 - by) * k - pd} ${W / s2 * k} ${H / s2 * k}`);
    }
    this.zoomEl.style.transform = "";
    this.updateHint();
    if (this.minimap && this.mmT.visible) { cancelAnimationFrame(this._mmRaf); this._mmRaf = requestAnimationFrame(() => this.drawMinimap()); }
  }
  gestureOn() { this.wrap.classList.add("gesturing"); clearTimeout(this._gt); this._gt = null; }
  gestureOff() { clearTimeout(this._gt); this._gt = setTimeout(() => { this.wrap.classList.remove("gesturing"); this._gt = null; }, 150); }
  zoomBy(f) {
    if (!this.zoomable) return;
    const { W, H } = this.boardBox(), cx = W / 2, cy = H / 2, s0 = this.z.s, s = Math.max(1, Math.min(this.maxZoom(), s0 * f));
    this.z.tx = cx - (cx - this.z.tx) * (s / s0); this.z.ty = cy - (cy - this.z.ty) * (s / s0); this.z.s = s;
    this.applyZoom();
  }
  wheelZoom(e) {
    if (!this.zoomable || !this.active) return;
    e.preventDefault();
    const r = this.wrap.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top;
    const s0 = this.z.s, s = Math.max(1, Math.min(this.maxZoom(), s0 * Math.exp(-e.deltaY * 0.0015)));
    this.z.tx = cx - (cx - this.z.tx) * (s / s0); this.z.ty = cy - (cy - this.z.ty) * (s / s0); this.z.s = s;
    this.applyZoom();
  }
  // boş büyük tahtada çizilebilir yakınlık: hücre ~30 px, tahtanın ortası
  focusStart() {
    if (!this.zoomable || !this.board) return;
    this.refit();
    const c = this.cell || 20;
    if (c >= 22) return;
    const s = Math.min(this.maxZoom(), Math.max(1, 30 / c));
    const { W, H, bw, bh, bx, by } = this.boardBox();
    this.z.s = s; this.z.tx = W / 2 - (bx + bw / 2) * s; this.z.ty = H / 2 - (by + bh / 2) * s;
    this.applyZoom();
  }
  setMode(m) {
    if (m === "move" && !this.zoomable) m = "draw";
    this.mode = m;
    for (const b of $("cr-ctl").querySelectorAll(".cr-modes button")) { const on = b.dataset.m === m; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); }
    this.wrap.classList.toggle("move-mode", m === "move");
    this.updateHint();
  }
  updateHint() {
    const el = $("cr-hint"); if (!el) return;
    el.hidden = !this.zoomable;
    if (!this.zoomable) return;
    const big = this.cell && this.cell < 22 && this.z.s <= 1.001;
    el.textContent = this.mode === "move" ? "✋ Gezinme açık: 1 parmak kaydırır, 2 parmak yakınlaştırır. Çizmek için ✏️ ya da bir araç seç."
      : big ? "Çizmek için yakınlaştır: 2 parmak aç/kapa, köşedeki harita ya da + / −." : "1 parmak çizer · 2 parmak kaydırır ve yakınlaştırır";
    el.classList.toggle("warn", !!big && this.mode !== "move");
  }
  drawMinimap() {
    const m = this.minimap; if (!m || !this.mmT.visible || !this.L) return;
    const { w, h } = this.L;
    const maxS = 92, k = Math.max(1.5, Math.min(maxS / w, maxS / h));
    const cw = Math.round(w * k), ch = Math.round(h * k), dpr = Math.min(2, window.devicePixelRatio || 1);
    if (m.width !== cw * dpr) { m.width = cw * dpr; m.height = ch * dpr; m.style.width = cw + "px"; m.style.height = ch + "px"; }
    const g = m.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cw, ch);
    const cols = this.board ? this.board.cols : [];
    g.lineCap = "round"; g.lineJoin = "round"; g.lineWidth = Math.max(1, k * .55);
    for (const a of this.L.arrows) {
      g.strokeStyle = (this.stuck && this.stuck.includes(a.id)) ? "#ff5d6c" : (cols[a.color % 6] || "#888"); g.beginPath();
      a.cells.forEach((c, i) => { const x = (c % w + .5) * k, y = ((c / w | 0) + .5) * k; i ? g.lineTo(x, y) : g.moveTo(x, y); });
      if (a.cells.length === 1) g.lineTo((a.cells[0] % w + .5) * k + .1, ((a.cells[0] / w | 0) + .5) * k);
      g.stroke();
    }
    const { W, H, bw, bh, bx, by } = this.boardBox(), s = this.z.s;
    if (s > 1.001) {
      const x0 = (-this.z.tx / s - bx) / bw, y0 = (-this.z.ty / s - by) / bh, fw = W / s / bw, fh = H / s / bh;
      const X0 = Math.max(0, x0), Y0 = Math.max(0, y0), X1 = Math.min(1, x0 + fw), Y1 = Math.min(1, y0 + fh);
      g.strokeStyle = document.documentElement.dataset.theme === "night" ? "#d6d3cc" : "#ffffff"; g.lineWidth = 1.5;
      g.strokeRect(X0 * cw + .75, Y0 * ch + .75, (X1 - X0) * cw - 1.5, (Y1 - Y0) * ch - 1.5);
    }
  }
  minimapJump(e) {
    const m = this.minimap, r = m.getBoundingClientRect();
    const fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), fy = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    if (this.z.s <= 1.001) this.z.s = Math.min(this.maxZoom(), 3.5);
    const { W, H, bw, bh, bx, by } = this.boardBox(), s = this.z.s;
    this.z.tx = W / 2 - (bx + fx * bw) * s;
    this.z.ty = H / 2 - (by + fy * bh) * s;
    this.applyZoom();
  }

  // ---------- boyut seçici ----------
  openSizes() {
    const chip = (s) => `<button class="size-chip${this.L.w === s ? " on" : ""}" data-s="${s}" aria-label="${s}×${s} tahta">${s}×${s}</button>`;
    this.app.openSheet(`<div class="sheet-h"><div class="h2">Tahta boyutu</div><button class="icon-btn" aria-label="Kapat" data-act="close-sheet"><svg><use href="#i-close"/></svg></button></div>
      <div class="eyebrow">Küçük</div><div class="size-grid" id="sz-small">${SIZES.filter(s => s < BIG_FROM).map(chip).join("")}</div>
      <div class="eyebrow">Büyük · iki parmakla yakınlaştır, kaydır</div><div class="size-grid" id="sz-big">${SIZES.filter(s => s >= BIG_FROM).map(chip).join("")}</div>
      <p class="small muted">Boyutu değiştirince tahta boşalır; eski çizimini Geri al ile getirebilirsin.</p>`);
    $("sheet-body").onclick = (e) => {
      const b = e.target.closest(".size-chip"); if (!b) return;
      this.app.closeSheet(); this.setSize(+b.dataset.s);
    };
  }
  setSize(s) {
    if (s === this.L.w && s === this.L.h) return;
    this.push();
    this.L = { v: 1, w: s, h: s, arrows: [], floor: [], art: null, meta: { title: "", author: "", gen: 0 } };
    this.setMode("draw");
    if (this.hist.length) this.toast("Yeni tahta. Eski çizimi geri al ile getirebilirsin.");
    this.changed();
    this.focusStart();
  }

  // ---------- dokunma ----------
  down(e) {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2 && this.zoomable) {
      // iki parmak: yakınlaştır + kaydır. Yarım kalan çizim/dokunuş iptal (can yakmaz, ok eklenmez).
      const [a, b] = [...this.pointers.values()], r = this.wrap.getBoundingClientRect();
      this.stopAutoPan(); this.drag = null; this.press = null;
      this.gesture = { type: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx0: (a.x + b.x) / 2 - r.left, my0: (a.y + b.y) / 2 - r.top, s0: this.z.s, tx0: this.z.tx, ty0: this.z.ty };
      this.renderDrag(); return;
    }
    if (this.pointers.size > 1) return;
    if (this.mode === "move" && this.zoomable) {
      e.preventDefault();
      try { this.svg.setPointerCapture(e.pointerId); } catch {}
      this.gesture = { type: "pan", x: e.clientX, y: e.clientY, tx0: this.z.tx, ty0: this.z.ty };
      return;
    }
    const h = this.at(e); if (!h || h.cell < 0) return;
    e.preventDefault();
    try { this.svg.setPointerCapture(e.pointerId); } catch {}
    const occ = this.occ();
    this.press = { cell: h.cell, moved: false };
    if (this.tool === "draw" && occ[h.cell] < 0 && this.mirrorAt(h.cell) < 0) { this.drag = { cells: [h.cell] }; this.renderDrag(); }
  }
  move(e) {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = this.gesture;
    if (g && g.type === "pinch" && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()], r = this.wrap.getBoundingClientRect();
      const k = Math.max(1, Math.min(this.maxZoom(), g.s0 * Math.hypot(a.x - b.x, a.y - b.y) / g.d0));
      const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
      this.z.s = k;
      this.z.tx = mx - (g.mx0 - g.tx0) * (k / g.s0);
      this.z.ty = my - (g.my0 - g.ty0) * (k / g.s0);
      this.gestureOn(); this.applyZoom(); return;
    }
    if (g && g.type === "pan" && this.pointers.size === 1) {
      this.z.tx = g.tx0 + e.clientX - g.x; this.z.ty = g.ty0 + e.clientY - g.y;
      this.gestureOn(); this.applyZoom(); return;
    }
    if (!this.drag || this.pointers.size > 1) return;
    this.lastPt = { x: e.clientX, y: e.clientY };
    this.extendDrag(e.clientX, e.clientY);
    this.edgePan(e.clientX, e.clientY);
  }
  // parmağın altındaki hücreye kadar çizgiyi uzat (hızlı düz çizgide atlanan hücreleri de doldurur)
  extendDrag(cx, cy) {
    const h = this.board.cellAt(cx, cy); if (!h || h.cell < 0 || !this.drag) return;
    const cells = this.drag.cells, w = this.L.w;
    let guard = 0;
    for (;;) {
      const last = cells[cells.length - 1];
      if (h.cell === last) return;
      if (cells.length >= 2 && h.cell === cells[cells.length - 2]) { cells.pop(); this.renderDrag(); return; }
      const lx = last % w, ly = Math.floor(last / w), x = h.cell % w, y = Math.floor(h.cell / w);
      let nx = lx, ny = ly;
      if (Math.abs(lx - x) + Math.abs(ly - y) === 1) { nx = x; ny = y; }
      else if (lx === x) ny = ly + Math.sign(y - ly);      // aynı sütunda/satırda atlanan hücreler
      else if (ly === y) nx = lx + Math.sign(x - lx);
      else return;
      const nc = ny * w + nx;
      if (cells.includes(nc) || this.occ()[nc] >= 0 || this.mirrorAt(nc) >= 0) return;
      if (cells.length >= 8) { this.toast("Bir ok en fazla 8 hücre"); return; }
      cells.push(nc); this.press.moved = true; this.renderDrag();
      if (++guard > 8) return;
    }
  }
  // çizerken parmak tahta kenarına yaklaşınca görünüm kendiliğinden kayar (yakınlaştırılmışken uzun ok çizilebilsin)
  edgePan(cx, cy) {
    if (this.z.s <= 1.001 || !this.drag) { this.stopAutoPan(); return; }
    const r = this.wrap.getBoundingClientRect(), E = 34;
    const vx = cx < r.left + E ? (E - (cx - r.left)) : cx > r.right - E ? -(E - (r.right - cx)) : 0;
    const vy = cy < r.top + E ? (E - (cy - r.top)) : cy > r.bottom - E ? -(E - (r.bottom - cy)) : 0;
    this._apv = { x: vx / E * 9, y: vy / E * 9 };
    if ((vx || vy) && !this._ap) {
      const tick = () => {
        if (!this.drag || !this._apv || (!this._apv.x && !this._apv.y)) { this._ap = null; return; }
        this.z.tx += this._apv.x; this.z.ty += this._apv.y; this.applyZoom();
        if (this.lastPt) this.extendDrag(this.lastPt.x, this.lastPt.y);
        this._ap = requestAnimationFrame(tick);
      };
      this._ap = requestAnimationFrame(tick);
    }
  }
  stopAutoPan() { if (this._ap) cancelAnimationFrame(this._ap); this._ap = null; this._apv = null; }
  up(e) {
    this.pointers.delete(e.pointerId);
    this.stopAutoPan();
    if (this.gesture) { if (!this.pointers.size) { this.gesture = null; this.gestureOff(); } this.press = null; this.drag = null; this.renderDrag(); return; }   // dokunma yalnızca parmak kalkınca ve tek parmakken
    const press = this.press; this.press = null;
    if (!press) return;
    if (this.drag) {
      const cells = this.drag.cells; this.drag = null;
      if (this.L.arrows.length >= MAX_ARROWS_CREATOR) { this.toast(`En fazla ${MAX_ARROWS_CREATOR} ok`); this.renderDrag(); return; }
      this.push();
      this.L.arrows.push({ id: 0, cells, dir: cells.length >= 2 ? dirOf(cells, this.L.w) : "U", type: "normal", color: 0, keyColor: null, lc: null });
      if (cells.length === 1) this.toast("Tek hücreli ok: yönünü çevirmek için ona dokun");
      this.changed(false, { added: true }); return;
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
