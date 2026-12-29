// Oyun ekranı denetleyicisi: dokunma, animasyon, can/ipucu/geri al, süre, yakınlaştırma, mini harita (v0.3.0).
import { prepare, newState, tap, undo, canUndo, restart, checkExit, freeArrows, heartsFor } from "./rules.js";
import { prepareDugum, cloneState as dClone, checkExit as dCheckExit, applyMove as dApplyMove, detectStructuralDeadlock as dDeadlock, suggestHint as dSuggestHint, previewRockDrop, detectDeadlockDeep, isSafeMove, stateKey as dStateKey } from "./dugum-engine.js";
import { Board } from "./board.js";
import { fx } from "./fx.js";
import { store } from "./store.js";
import { setupMinimapToggle } from "./minimap-toggle.js";
import { fmtTime } from "./share.js";

const $ = (id) => document.getElementById(id);
// v0.3.5 yıldız: süre değil, hata + ipucu. Öğretici hep 3.
// 3★ hata yok ve ipucu yok · 2★ hata + ipucu toplamı 1 · 1★ hata + ipucu toplamı 2 ya da daha çok.
// Eski kayıtlı yıldızlar yeniden hesaplanmaz; kayıtta olduğu gibi kalır.
export function starsFor({ misses, hints, tutorial }) {
  if (tutorial) return 3;
  const k = (misses || 0) + (hints || 0);
  return k === 0 ? 3 : k === 1 ? 2 : 1;
}
const heartSvg = (full, lost) => `<svg class="${lost ? "lost" : ""}"><use href="#i-heart${full ? "" : "-broken"}"/></svg>`;

export class Game {
  // parmak bu kadar (px) kayarsa dokunuş değil, sürükleme sayılır (3 px ve altı parmak titremesi sayılır; kontrol: 2 px titremeli dokunuş hâlâ çalışır)
  static TAP_SLOP = 3;
  constructor(app) {
    this.app = app;
    this.wrap = $("g-wrap"); this.zoomEl = $("g-zoom"); this.svg = $("g-board");
    this.pointers = new Map();
    this.z = { s: 1, tx: 0, ty: 0 };
    this.svg.addEventListener("pointerdown", (e) => this.onDown(e));
    this.wrap.addEventListener("pointerdown", (e) => { if (e.target === this.wrap || e.target === this.zoomEl) this.onDown(e); });
    window.addEventListener("pointermove", (e) => this.onMove(e), { passive: true });
    window.addEventListener("pointerup", (e) => this.onUp(e));
    window.addEventListener("pointercancel", (e) => { this.endRockHold(); this.pointers.delete(e.pointerId); if (!this.pointers.size) this.gesture = null; });
    this.mmT = setupMinimapToggle($("g-minimap"), () => { if (this.active && this.P) this.applyZoom(); });
    const mm = $("g-minimap");
    mm.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); this._mmDrag = true; this.minimapJump(e); });
    mm.addEventListener("pointermove", (e) => { if (this._mmDrag) this.minimapJump(e); });
    window.addEventListener("pointerup", () => { this._mmDrag = false; });
    $("g-undo").onclick = () => this.doUndo();
    $("g-deadlock").onclick = () => this.doDeadlockRevert();
    $("g-hint").onclick = () => this.doHint();
    $("g-restart").onclick = () => this.doRestart(false);
    $("nh-retry").onclick = () => { this.doRestart(true); $("g-nohearts").hidden = true; };
    window.addEventListener("resize", () => this.active && this.fit());
    this.wrap.addEventListener("wheel", (e) => this.wheelZoom(e), { passive: false });
    document.addEventListener("visibilitychange", () => {
      if (!this.active) return;
      if (document.hidden) { this.pauseClock(); this.saveRun(); } else this.resumeClock();
      this.deepVisibility(document.hidden);   // v0.4.4: oyun gizliyken derin arama işçisi durur
    });
    setInterval(() => this.tick(), 500);
  }

  // spec: { mode, ref, hash, level, title, tutorial, coach, timerOnStart, resume, noLose, hearts }
  start(spec) {
    this.stopDeepWorker();
    this.spec = spec;
    this.active = true;
    this.isDugum = !!spec.dugumLevel || spec.mode === "dugum" || spec.mode === "usta2"; // Usta II, Efsane I ve Günlük aynı motorla oynar
    this.D = this.isDugum ? prepareDugum(spec.dugumLevel) : null;
    this.DS = this.isDugum ? dClone(this.D.init) : null;
    this.dugumUndoStack = [];
    this.dugumDeadlock = null;
    this.dugumTutFreeUsed = false;
    this.u2Solvable = true;   // Usta II: bölüm başı çözülebilir (üretici garantisi); riskli hamlelerden sonra derin denetim
    this._deepTok = 0;
    this.endRockHold();
    this.P = prepare(spec.level);
    this.maxHearts = spec.hearts || heartsFor(spec.level);
    this.S = newState(this.P, { tutorial: !!spec.tutorial, noLose: !!spec.noLose, hearts: this.maxHearts });
    if (this.isDugum) this.S.dugum = this.DS;
    this._lastBlk = null;
    $("s-game").classList.toggle("mode-daily", !!spec.noLose);
    this.log = [];
    this.ms = 0; this.clockOn = false; this.t0 = 0;
    this.hintId = null;
    this.reduce = document.documentElement.classList.contains("reduce-motion");
    const st = store.get("settings");
    this.board = new Board(this.svg, spec.level, { cb: st.colorblind, eyes: true, pad: 30 });
    this.board.onBuilt = () => { if (this.z && this.z.s > 1) this.applyZoom(); };   // yeniden çizim (geri al, tema) görünümü bozmasın
    this.zoomable = Math.max(spec.level.w, spec.level.h) >= 9;
    this.minimap = $("g-minimap");
    this.mmT.setAvailable(Math.max(spec.level.w, spec.level.h) >= 23);
    this.z = { s: 1, tx: 0, ty: 0 }; this._vb = false; this.fitW = 0; this.fitH = 0;
    $("g-title").textContent = spec.title;
    $("g-sub").textContent = spec.sub || "";
    $("g-sub").hidden = !spec.sub;
    $("g-nohearts").hidden = true;
    $("g-toast").hidden = true;
    const coach = $("g-coach");
    coach.hidden = !spec.coach; coach.textContent = spec.coach || "";
    // kayıtlı deneme varsa kaldığı yerden (sekme kapanmış / geri çıkılmış)
    const run = store.get("run");
    if (spec.resume !== false && run && run.ref === spec.ref && run.h === (spec.hash || "") && run.n === this.P.arrows.length && run.alive.length === this.P.arrows.length) {
      run.alive.forEach((v, i) => { this.S.alive[i] = v ? 1 : 0; });
      this.S.aliveCount = run.alive.filter(Boolean).length;
      Object.assign(this.S, { keyOpen: run.keyOpen, hearts: Math.min(this.maxHearts, run.hearts), taps: run.taps, moves: run.moves, undos: run.undos, hintsUsed: run.hintsUsed, mistakes: run.mistakes || 0 });
      this.log = run.log || []; this.ms = run.ms || 0;
      if (this.ms > 0) this.startClock();
    }
    if (spec.timerOnStart) this.startClock();
    this.board.build(this.S);
    requestAnimationFrame(() => this.fit());
    this.hud();
    if (spec.autoHint) setTimeout(() => { const f = freeArrows(this.P, this.S); if (f.length && !this.S.over) { this.hintId = f[0]; this.board.setHint(f[0], this.S); } }, 400);
  }
  stop() { this.saveRun(); this.active = false; this.pauseClock(); clearTimeout(this._winT); this._winT = null; this.stopDeepWorker(); }
  fit() { if (this.board && (!this.wrap.clientWidth || !this.wrap.clientHeight)) return;   // v0.3.3: gizli ekranda sığdırma yok (0'a bölme)
    if (this.board) { this.cell = this.board.fit(this.wrap); this.fitW = parseFloat(this.svg.style.width); this.fitH = parseFloat(this.svg.style.height);
    const pd = this.board.pad; this._br = Math.max(28, pd * 1.4) * this.fitW / (this.P.w * 100 + 2 * pd) + "px"; this._vb = true; this.applyZoom(); } }
  // en büyük yakınlaştırma: bir hücre ~46 px olana kadar (40×40'ta ~5×), küçük tahtada 3×
  maxZoom() { const c = this.cell || 20; return Math.max(3, Math.min(8, 46 / c)); }
  // mini harita: tüm tahta + görünen alan çerçevesi. Dokun/sürükle: o bölgeye git.
  drawMinimap() {
    const m = this.minimap; if (!m || !this.mmT.visible || !this.P) return;
    const { w, h } = this.P, S = this.S;
    const maxS = 92, k = Math.max(1.5, Math.min(maxS / w, maxS / h));
    const cw = Math.round(w * k), ch = Math.round(h * k), dpr = Math.min(2, window.devicePixelRatio || 1);
    if (m.width !== cw * dpr) { m.width = cw * dpr; m.height = ch * dpr; m.style.width = cw + "px"; m.style.height = ch + "px"; }
    const g = m.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cw, ch);
    const cols = this.board.cols;
    g.lineCap = "round"; g.lineJoin = "round"; g.lineWidth = Math.max(1, k * .55);
    for (const a of this.P.arrows) {
      if (!S.alive[a.id]) continue;
      g.strokeStyle = cols[a.color % 6]; g.beginPath();
      a.cells.forEach((c, i) => { const x = (c % w + .5) * k, y = ((c / w | 0) + .5) * k; i ? g.lineTo(x, y) : g.moveTo(x, y); });
      if (a.cells.length === 1) g.lineTo((a.cells[0] % w + .5) * k + .1, ((a.cells[0] / w | 0) + .5) * k);
      g.stroke();
    }
    // görünen alan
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
  // ---------- süre ----------
  startClock() { if (!this.clockOn) { this.clockOn = true; this.t0 = performance.now(); } }
  pauseClock() { if (this.clockOn) { this.ms += performance.now() - this.t0; this.clockOn = false; this.paused = true; } }
  resumeClock() { if (this.paused && !this.S.over) { this.paused = false; this.startClock(); } }
  elapsed() { return this.ms + (this.clockOn ? performance.now() - this.t0 : 0); }
  tick() { if (this.active && !document.hidden) $("g-time").textContent = fmtTime(this.elapsed() / 1000); }

  hud(lostIdx) {
    const S = this.S;
    if (S.noLose) {
      $("g-hearts").innerHTML = `<span class="mistakes${lostIdx != null ? " bump" : ""}"><b>${S.mistakes}</b> hata</span>`;
      $("g-hearts").setAttribute("aria-label", `${S.mistakes} hata`);
    } else {
      $("g-hearts").innerHTML = Array.from({ length: this.maxHearts }, (_, i) => heartSvg(i < S.hearts, i === lostIdx)).join("");
      $("g-hearts").setAttribute("aria-label", S.tutorial ? "Öğretici: can gitmez" : `${S.hearts} / ${this.maxHearts} can`);
    }
    $("g-hearts").classList.toggle("many", this.maxHearts > 3);
    $("g-left").textContent = `${S.aliveCount} yılan kaldı`;
    const n = this.P.arrows.length; $("g-prog-i").style.width = `${Math.round(100 * (n - S.aliveCount) / n)}%`;
    if (this.minimap && this.mmT.visible) requestAnimationFrame(() => this.drawMinimap());
    const cap = this.spec.hintCap;
    const hints = cap != null ? Math.min(store.get("save").hints, Math.max(0, cap - S.hintsUsed)) : store.get("save").hints;
    const hn = $("g-hint-n"); hn.textContent = hints; hn.classList.toggle("zero", hints <= 0);
    // v0.3.4: ipucu olmayan bölümde (çift Yılan Ustası) düğme baştan soluk.
    // v0.3.5: bölümün ipucu hakkı kullanıldıysa (tek Yılan Ustası bölümünde 1 ipucu) düğme soluklaşır ve kapalı görünür.
    const usedUp = cap != null && cap > 0 && S.hintsUsed >= cap;
    $("g-hint").classList.toggle("cap-zero", cap === 0 || usedUp);
    $("g-hint").classList.toggle("used-up", usedUp);
    $("g-hint").setAttribute("aria-disabled", String(cap === 0 || usedUp));
    const u = $("g-undo");
    const dl = $("g-deadlock");
    const showDl = !!(this.isDugum && this.dugumDeadlock && !S.over);
    const showUndo = !!(this.isDugum && !showDl && !S.over);
    u.hidden = !showUndo;
    if (showUndo) {
      u.disabled = !this.dugumUndoStack.length || !this.canUseDugumUndo();
      $("g-undo-cost").textContent = "Ücretsiz";
    }
    dl.hidden = !showDl;
    if (showDl) {
      $("g-deadlock-cost").textContent = this.dugumUndoStack.length ? "Geri al" : "Baştan";
    }
    const bar = $("s-game").querySelector(".game-bar");
    const hasThird = (showDl || showUndo) && !S.noLose;
    bar.classList.toggle("three", hasThird);
    bar.classList.toggle("two", !hasThird && !S.noLose);
    $("g-restart").hidden = !!S.noLose;                      // günlükte baştan da yok: hata sayısı silinmesin
    bar.classList.toggle("one", !!S.noLose);
    this.tick();
  }
  toast(msg, kind = "bad", ms = 1600) {
    const t = $("g-toast");
    t.textContent = msg; t.className = "toast" + (kind === "info" ? " info" : ""); t.hidden = false;
    clearTimeout(this._tt); this._tt = setTimeout(() => { t.hidden = true; }, ms);
  }

  // ---------- dokunma ----------
  onDown(e) {
    if (!this.active || !this.app.isScreen("game")) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    fx.prime && fx.prime();
    if (this.pointers.size >= 2 && this.zoomable) this._multi = true;   // v0.3.3: iki parmak görüldü -> bu dokunuş dizisi asla hamle sayılmaz
    if (this.pointers.size === 2 && this.zoomable) {
      const [a, b] = [...this.pointers.values()];
      const r = this.wrap.getBoundingClientRect();
      this.gesture = { type: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2 - r.left, cy: (a.y + b.y) / 2 - r.top, s0: this.z.s, tx0: this.z.tx, ty0: this.z.ty };
      return;
    }
    if (this.pointers.size > 1) return;
    if (this.isDugum && this.tryStartRockHold(e.clientX, e.clientY)) { e.preventDefault(); return; }
    if (!this.zoomable) { e.preventDefault(); this.handleTap(e.clientX, e.clientY); return; }
    this.gesture = { type: "maybe-tap", x: e.clientX, y: e.clientY, t: performance.now(), tx0: this.z.tx, ty0: this.z.ty, moved: 0 };
  }
  onMove(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = this.gesture; if (!g) return;
    if (g.x != null) g.moved = Math.max(g.moved || 0, Math.hypot(e.clientX - g.x, e.clientY - g.y));
    if (g.type === "pinch" && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const r = this.wrap.getBoundingClientRect();
      const s = Math.max(1, Math.min(this.maxZoom(), g.s0 * Math.hypot(a.x - b.x, a.y - b.y) / g.d0));
      const cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top;
      this.z.s = s;
      this.z.tx = cx - (g.cx - g.tx0) * (s / g.s0);
      this.z.ty = cy - (g.cy - g.ty0) * (s / g.s0);
      this.gestureOn(); this.applyZoom();
    } else if ((g.type === "maybe-tap" || g.type === "pan") && this.z.s > 1) {
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (g.type === "pan" || Math.hypot(dx, dy) > 10) { g.type = "pan"; this.z.tx = g.tx0 + dx; this.z.ty = g.ty0 + dy; this.gestureOn(); this.applyZoom(); }
    } else if (g.type === "maybe-tap" && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 14) g.type = "moved";
  }
  onUp(e) {
    if (this._rockHold) { this.endRockHold(); this.pointers.delete(e.pointerId); return; }
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    const g = this.gesture;
    if (this.pointers.size === 0) {
      this.gesture = null; if (this.wrap.classList.contains("gesturing")) this.gestureOff();
      const multi = this._multi; this._multi = false;
      // v0.3.3: sürükleme/kaydırma/yakınlaştırma asla ok dokunuşu sayılmaz.
      // Parmak TAP_SLOP px'ten fazla kaydıysa (geri dönse bile) ya da ikinci parmak kullanıldıysa hamle yok.
      const dragged = !!multi || (!!g && (g.moved || 0) > Game.TAP_SLOP) || (e.type === "pointercancel");
      if (g && g.type === "maybe-tap" && !dragged && performance.now() - g.t < 600) this.handleTap(g.x, g.y);
    } else if (g && g.type === "pinch") this.gesture = { type: "after-pinch" };
  }
  // v0.3.1: kaydırma/yakınlaştırma sırasında pahalı süsler (gece gölge + parlama yolları, tahta gölgesi) kapatılır; el çekilince ~150 ms sonra geri gelir
  gestureOn() { this.wrap.classList.add("gesturing"); clearTimeout(this._gt); this._gt = null; }
  gestureOff() { clearTimeout(this._gt); this._gt = setTimeout(() => { this.wrap.classList.remove("gesturing"); this._gt = null; }, 150); }
  // tahtanın yakınlaştırma katmanı içindeki ölçeksiz yeri (katman wrap'i doldurur, tahta ortalanır)
  boardBox() {
    const W = this.wrap.clientWidth, H = this.wrap.clientHeight;
    const bw = this.fitW || W, bh = this.fitH || H;
    return { W, H, bw, bh, bx: (W - bw) / 2, by: (H - bh) / 2 };
  }
  applyZoom() {
    const { W, H, bw, bh, bx, by } = this.boardBox(), s = this.z.s;
    if (!W || !H || !bw || !bh) return;   // v0.3.3: gizli/ölçüsüz kapta viewBox hesaplanmaz (0'a bölme -> Infinity)
    // kaydırma sınırı: tahtanın kenarı ekranın kenarına kadar gelir, boş zemine kaçmaz
    // mini harita açıksa sağ/alt kenara ~harita kadar pay: köşedeki yılan haritanın altından çıkarılabilsin
    const ex = this.mmT ? this.mmT.extra() : 0;
    const clamp = (t, V, b0, bl) => s * bl >= V ? Math.min(-s * b0, Math.max(V - s * (b0 + bl) - ex, t)) : (V - s * bl) / 2 - s * b0;
    this.z.tx = clamp(this.z.tx, W, bx, bw);
    this.z.ty = clamp(this.z.ty, H, by, bh);
    if (s <= 1.001) { this.z.s = 1; this.z.tx = 0; this.z.ty = 0; }
    // v0.3.0: yakınlaştırma CSS ölçeği yerine SVG viewBox ile. Büyük tahtada (40×40, ~5000 öğe) CSS ölçeği her karede
    // dev bir katmanı yeniden çiziyordu (ölçüm: kare 50-200 ms); viewBox ile yalnızca ekrandaki bölge çizilir (16.7 ms).
    const svg = this.svg, P = this.P;
    if (!P) return;
    const pd = this.board.pad, VW = P.w * 100 + 2 * pd, VH = P.h * 100 + 2 * pd;
    if (this.z.s === 1) {
      if (this._vb) { svg.style.width = bw + "px"; svg.style.height = bh + "px"; svg.setAttribute("viewBox", `${-pd} ${-pd} ${VW} ${VH}`); this._vb = false; svg.style.borderRadius = this._br || ""; }
    } else {
      const k = VW / bw, s2 = this.z.s;
      svg.style.width = W + "px"; svg.style.height = H + "px"; this._vb = true;
      svg.setAttribute("viewBox", `${((-this.z.tx) / s2 - bx) * k - pd} ${((-this.z.ty) / s2 - by) * k - pd} ${W / s2 * k} ${H / s2 * k}`);
      svg.style.borderRadius = "0";
    }
    this.zoomEl.style.transform = "";
    if (this.minimap && this.mmT.visible) { cancelAnimationFrame(this._mmRaf); this._mmRaf = requestAnimationFrame(() => this.drawMinimap()); }
  }
  // fare tekerleği / trackpad (masaüstü testi ve tablet klavyesi için)
  wheelZoom(e) {
    if (!this.zoomable || !this.active) return;
    e.preventDefault();
    const r = this.wrap.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top;
    const s0 = this.z.s, s = Math.max(1, Math.min(this.maxZoom(), s0 * Math.exp(-e.deltaY * 0.0015)));
    this.z.tx = cx - (cx - this.z.tx) * (s / s0); this.z.ty = cy - (cy - this.z.ty) * (s / s0); this.z.s = s;
    this.applyZoom();
  }

  // Parmak altındaki ok: gövde + her yandan 8 px. Birden fazla aday varsa çıkabilen kazanır.
  pickArrow(clientX, clientY) {
    const hit = this.board.cellAt(clientX, clientY);
    if (!hit) return null;
    const { P, S } = this;
    const tol = 8 * this.board.unitsPerPx() / 100;          // hücre biriminde
    const cands = new Map();
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = hit.x + dx, y = hit.y + dy;
      if (x < 0 || y < 0 || x >= P.w || y >= P.h) continue;
      const o = P.occ[y * P.w + x];
      if (o < 0 || !S.alive[o]) continue;
      // nokta bu hücreye ne kadar uzak (hücre biriminde)
      const ddx = dx < 0 ? hit.fx : dx > 0 ? 1 - hit.fx : 0, ddy = dy < 0 ? hit.fy : dy > 0 ? 1 - hit.fy : 0;
      const dist = Math.hypot(dx ? ddx : 0, dy ? ddy : 0);
      if (dist > tol) continue;
      if (!cands.has(o) || cands.get(o) > dist) cands.set(o, dist);
    }
    if (!cands.size) return null;
    if (cands.size === 1) return [...cands.keys()][0];
    const list = [...cands.entries()].sort((a, b) => a[1] - b[1]);
    const free = list.filter(([id]) => this.isDugum ? dCheckExit(this.D, this.DS, id).exits : checkExit(P, S, id).exits);
    return (free.length ? free[0] : list[0])[0];
  }

  handleTap(clientX, clientY) {
    if (!this.active || this.S.over || !$("g-nohearts").hidden) return;
    // büyük tahtada hücre parmaktan çok küçükse yanlış oka dokunup can yakmasın: önce yakınlaştır
    if (this.spec.tapGuard && (this.cell || 99) * this.z.s < 13) { this.toast("Önce iki parmakla yakınlaştır", "info", 1600); return; }
    // Düğüm: kapı veya şalter karesine dokununca o kanaldaki tüm eşler 1,5 sn parlar
    if (this.isDugum && this.D) {
      const hit = this.board.cellAt(clientX, clientY);
      if (hit && hit.cell >= 0) {
        // Usta II: makas karesine dokununca şu anki ve sonraki yönü söyler
        const sk = this.D.hasSw ? this.D.swAt[hit.cell] : -1;
        if (sk >= 0) {
          const sw = this.D.sw[sk], on = (this.DS.m >> sk) & 1;
          const nm = { U: "yukarı", D: "aşağı", L: "sola", R: "sağa" };
          this.board.pulseSwitch && this.board.pulseSwitch(sk);
          this.toast(`Makas şimdi ${nm[on ? sw.b : sw.a]} · buradan geçen yılan çıkınca ${nm[on ? sw.a : sw.b]} döner`, "info", 2200);
          return;
        }
        const chG = this.D.gateCh[hit.cell];
        const chT = this.D.trigCh[hit.cell];
        if (chG >= 0 || chT >= 0) {
          const ch = chG >= 0 ? chG : chT;
          this.board.highlightChannel(ch, 1500);
          const chNames = ["Turuncu · Daire", "Mavi · Üçgen", "Mor · Kare"];
          const isOpen = !!(this.DS.g & (1 << ch));
          this.toast(`Kanal ${ch + 1} (${chNames[ch % 3]}) · ${isOpen ? "açık" : "kapalı"}`, "info", 1500);
          return;
        }
      }
    }
    const id = this.pickArrow(clientX, clientY);
    if (id == null) return;
    this.startClock();
    if (this.isDugum) { this.handleDugumTap(id); return; }
    const { P, S } = this;
    // çift dokunma: aynı engelli oka 450 ms içinde ikinci dokunuş can yakmaz
    const now = performance.now();
    if (this._lastBlk && this._lastBlk.id === id && now - this._lastBlk.t < 450 && !checkExit(P, S, id).exits) return;
    const r = tap(P, S, id);
    if (r.kind === "ignored") return;
    clearTimeout(this._mt);
    if (r.kind === "exit") {
      this.log.push(id === this.hintId ? "Y" : "G");
      if (id === this.hintId) this.hintId = null;
      this.board.clearMarks(S);
      if (!this.board.animateExitPath(id, r.ray, this.reduce)) this.board.animateExit(id, r.ray.length, this.reduce);
      const mi = r.ray.findIndex(c => P.floorAt[c] && P.floorAt[c].kind === "mirror");
      if (mi >= 0) fx.mirror(Math.min(300, 40 + mi * 28));
      const a = P.arrows[id];
      if (a.keyColor != null) { this.board.refreshLocks(S); fx.unlock(); }
      fx.exit();
      $("g-toast").hidden = true;
      this.hud();
      if (r.win) this.onWin();
      return;
    }
    // engelli
    this._lastBlk = { id, t: now };
    this.log.push("R");
    this.board.markFail(id, r.blockedBy, r.ray, S);
    this.board.bump(id, this.reduce);
    if (!this.reduce) this.wrap.animate([{ transform: "translateX(0)" }, { transform: "translateX(-3px)" }, { transform: "translateX(3px)" }, { transform: "translateX(-3px)" }, { transform: "translateX(0)" }], { duration: 240 });
    fx.bump();
    if (!r.lose && !S.tutorial && !S.noLose) fx.heart();
    this.toast(r.reason === "lock" ? "Kilitli · önce parlayan anahtar ok çıkmalı" : r.reason === "loop" ? "Yol kapalı · ışın aynalarda dönüp duruyor" : r.reason === "self" ? "Yol kapalı · ok kendi gövdesine çarpıyor" : "Yol kapalı · önündeki ok parlıyor");
    this.hud(S.tutorial ? undefined : S.noLose ? 0 : S.hearts);
    this._mt = setTimeout(() => { if (this.active) this.board.clearMarks(this.S); }, 1400);
    if (r.lose) {
      fx.lose();
      this.pauseClock(); this.paused = false;
      store.remove("run");
      // tahta, kayıp sayfası açılana kadar olduğu gibi kalır; "Tekrar dene" basılınca sıfırlanır
      // v0.3.5: kayıp sayfası, kayıp kaydı (onLose) hata verse bile açılır; önce sayfa zamanlanır, kayıt ayrıca korunur
      setTimeout(() => { if (this.active && this.S.over === "lose") { $("g-nohearts").hidden = false; this.app.syncTrap && this.app.syncTrap(); } }, this.reduce ? 150 : 600);
      try { this.app.onLose && this.app.onLose(this.spec, { log: this.log.slice() }); } catch (e) { console.warn("kayıp kaydı yazılamadı", e); }
    }
  }


  tryStartRockHold(clientX, clientY) {
    if (!this.isDugum || !this.active || this.S.over || !$("g-nohearts").hidden) return false;
    const hit = this.board.cellAt(clientX, clientY);
    if (!hit || hit.cell < 0 || !this.DS.rocks.includes(hit.cell)) return false;
    const cell = hit.cell;
    this._rockHold = { cell, shown: false };
    clearTimeout(this._rockHoldT);
    const show = () => {
      if (!this._rockHold || this._rockHold.cell !== cell) return;
      this._rockHold.shown = true;
      const pv = previewRockDrop(this.D, this.DS, cell);
      this.board.showRockPreview(pv);
      const msg = pv && pv.to !== pv.from
        ? (pv.kind === "gate" ? "Kapı açılırsa taş gösterilen yere düşer" : "Altındaki yılan çıkarsa taş gösterilen yere düşer")
        : "Bu taş şimdilik sağlam zeminde duruyor";
      this.toast(msg, "info", 1800);
    };
    this._rockHoldT = setTimeout(show, 120);
    return true;
  }
  endRockHold() {
    clearTimeout(this._rockHoldT);
    this._rockHoldT = null;
    if (this._rockHold) {
      this._rockHold = null;
      this.board && this.board.clearRockPreview && this.board.clearRockPreview();
    }
  }
  handleDugumTap(id) {
    const { D, DS, S } = this;
    const now = performance.now();
    const ex = dCheckExit(D, DS, id);
    if (this._lastBlk && this._lastBlk.id === id && now - this._lastBlk.t < 450 && !ex.exits) return;
    clearTimeout(this._mt);
    if (ex.exits) {
      // hamleden önce açık olan ve ışının geçtiği kapılar (geçiş efekti için)
      const openGatesBefore = [];
      if (D.gateCh) for (const c of ex.cells) { const gk = D.gateCh[c]; if (gk >= 0 && (DS.g & (1 << gk)) && !openGatesBefore.includes(c)) openGatesBefore.push(c); }
      const snap = {
        ds: dClone(DS),
        alive: S.alive.slice(),
        aliveCount: S.aliveCount,
        moves: S.moves,
        taps: S.taps,
        u2s: this.u2Solvable
      };
      this.dugumUndoStack.push(snap);
      this.stopDeepWorker();   // v0.4.4: önceki durumun arka plan araması biter
      const safeMove = D.hasSw ? isSafeMove(D, DS, id, ex) : true;

      const res = dApplyMove(D, DS, id);
      S.taps++; S.moves++;
      S.alive[id] = 0; S.aliveCount--;
      this.DS = res.next;
      S.dugum = this.DS;
      this.log.push(id === this.hintId ? "Y" : "G");
      if (id === this.hintId) this.hintId = null;
      this.board.clearMarks(S);
      this.board.clearRockPreview();
      // v0.4.4: portaldan geçen çıkış da yol boyunca akar (animateExitPath portal sıçramasını bilir); iki portal parlar.
      const viaPortal = !!(ex.ports && ex.ports.length);
      if (!this.board.animateExitPath(id, ex.cells, this.reduce, ex.exitDir)) this.board.animateExit(id, ex.cells.length, this.reduce);
      this.board.drawDugum(S, res.swFlipped && res.swFlipped.length ? { swFlip: res.swFlipped } : {});
      if (viaPortal && this.board.pulsePortals) this.board.pulsePortals(ex.ports, this.reduce);
      if (this.board.gatePassFx) this.board.gatePassFx(ex.cells, openGatesBefore, this.reduce);
      if (res.drops.length) this.board.animateRockDrops(res.drops, this.reduce, { id, ray: ex.cells });
      if (res.flipped.length || (res.swFlipped && res.swFlipped.length)) fx.unlock();
      fx.exit();

      if (this.DS.aliveCount === 0) {
        S.over = "win";
        this.dugumDeadlock = null;
        this.stopDeepWorker();
        $("g-toast").hidden = true;
        this.hud();
        this.onWin();
        return;
      }

      const dl = dDeadlock(D, this.DS);
      if (dl) {
        if (S.tutorial && !this.dugumTutFreeUsed) {
          this.dugumTutFreeUsed = true;
          const tip = this.spec.n === 1
            ? "Bu hamle kapıyı kilitledi · öğreticide ilk çıkmaz ücretsiz geri alındı"
            : "Düşen taş çıkışı kalıcı kapattı · öğreticide ilk çıkmaz ücretsiz geri alındı";
          setTimeout(() => {
            if (!this.active || S.over) return;
            const prev = this.dugumUndoStack.pop() || snap;
            this.DS = dClone(prev.ds);
            S.dugum = this.DS;
            S.alive.set(prev.alive);
            S.aliveCount = prev.aliveCount;
            S.moves = prev.moves;
            this.dugumDeadlock = null;
            this.board.build(S);
            fx.undo();
            this.toast(tip, "info", 3200);
            this.hud();
          }, this.reduce ? 120 : 380);
          this.hud();
          return;
        }
        this.dugumDeadlock = dl;
        this.toast(dl.reason + " · Çıkmazdan dön veya Baştan", "bad", 2800);
      } else {
        this.dugumDeadlock = null;
        $("g-toast").hidden = true;
        // Usta II: makas/şalterden geçen ya da taş altındaki hamleden sonra durum hâlâ çözülebilir mi (animasyon sonrası)
        if (D.hasSw && !(safeMove && this.u2Solvable === true)) this.scheduleDeepCheck();
      }
      this.hud();
      return;
    }

    this._lastBlk = { id, t: now };
    S.taps++;
    S.mistakes++;
    this.log.push("R");
    let lose = false;
    if (!S.tutorial && !S.noLose) {
      S.hearts = Math.max(0, S.hearts - 1);
      if (S.hearts === 0) { S.over = "lose"; lose = true; }
    }
    if (ex.reason === "snake" && ex.blockerId >= 0) {
      this.board.markFail(id, ex.blockerId, ex.cells, S);
    } else {
      this.board.markFail(id, -1, ex.cells, S);
      this.board.drawDugum(S, { blockedCell: ex.blockedBy });
    }
    this.board.bump(id, this.reduce);
    if (!this.reduce) this.wrap.animate([{ transform: "translateX(0)" }, { transform: "translateX(-3px)" }, { transform: "translateX(3px)" }, { transform: "translateX(-3px)" }, { transform: "translateX(0)" }], { duration: 240 });
    fx.bump();
    if (!lose && !S.tutorial && !S.noLose) fx.heart();
    const msg = ex.reason === "loop" && ex.ports && ex.ports.length && !(ex.sws && ex.sws.length) ? "Yol kapalı · portallar yolu kendi içine döndürüyor"
      : ex.reason === "loop" ? "Yol kapalı · makaslar yolu kendi içine döndürüyor"
      : ex.reason === "self" && ex.sws && ex.sws.length ? "Yol kapalı · makas yılanı kendi gövdesine çeviriyor"
      : ex.reason === "gate" ? "Yol kapalı · kapalı kapı (önce şalterden geç)"
      : ex.reason === "rock" ? "Yol kapalı · taş yolu kesiyor"
      : ex.reason === "self" ? "Yol kapalı · yılan kendi gövdesine çarpıyor"
      : "Yol kapalı · önündeki yılan parlıyor";
    this.toast(msg);
    this.hud(S.tutorial ? undefined : S.hearts);
    this._mt = setTimeout(() => { if (this.active) { this.board.clearMarks(this.S); this.board.drawDugum(this.S); } }, 1400);
    if (lose) {
      fx.lose();
      this.pauseClock(); this.paused = false;
      setTimeout(() => { if (this.active && this.S.over === "lose") { $("g-nohearts").hidden = false; this.app.syncTrap && this.app.syncTrap(); } }, this.reduce ? 150 : 600);
      try { this.app.onLose && this.app.onLose(this.spec, { log: this.log.slice() }); } catch (e) { console.warn("kayıp kaydı yazılamadı", e); }
    }
  }
  // Usta II derin çıkmaz denetimi: kısa bütçeli çözücü. Süre dolarsa çıkmaz denmez (yanlış alarm yok).
  scheduleDeepCheck() {
    const tok = ++this._deepTok;
    this.stopDeepWorker();
    this.u2Solvable = null;
    setTimeout(() => {
      if (tok !== this._deepTok || !this.active || this.S.over || this.dugumDeadlock || !this.D || !this.D.hasSw) return;
      const c = this.deepCacheGet();
      if (c === "dead") { this.u2Solvable = false; this.dugumDeadlock = { kind: "unsolvable", reason: "Çıkmaz: bu makas sırasıyla bölüm artık bitmez" }; this.toast(this.dugumDeadlock.reason + " · Çıkmazdan dön veya Baştan", "bad", 3000); this.hud(); return; }
      if (c === "solved") { this.u2Solvable = true; return; }
      const out = {};
      const dl = detectDeadlockDeep(this.D, this.DS, 250, out);
      if (tok !== this._deepTok) return;
      if (dl) { this.deepCacheSet(this.deepKey(), "dead"); this.u2Solvable = false; this.dugumDeadlock = dl; this.toast(dl.reason + " · Çıkmazdan dön veya Baştan", "bad", 3000); this.hud(); }
      else { this.u2Solvable = out.solved ? true : null; if (out.solved) this.deepCacheSet(this.deepKey(), "solved"); if (out.timedOut) this.deepWorkerCheck(tok); }
    }, this.reduce ? 60 : 480);
  }
  // v0.4.4: büyük karma tahtalarda 250 ms yetmeyebiliyor. Arka plan işçisi aynı kesin aramayı süre sınırı olmadan,
  // küçük dilimlerle sürdürür (oyuncu düşünürken); yalnız kanıtlanmış çıkmazda uyarır, kanıt yoksa sessiz kalır.
  // Kanıtlanan durumlar oturum boyunca hatırlanır: aynı tahtaya dönülürse (ör. geri al) uyarı hemen gelir.
  deepKey() { return (this.spec.ref || this.spec.mode || "") + "#" + dStateKey(this.DS); }
  deepCacheGet() { return this._deepCache ? this._deepCache.get(this.deepKey()) : undefined; }
  deepCacheSet(key, v) {
    if (!this._deepCache) this._deepCache = new Map();
    if (this._deepCache.size > 4000) this._deepCache.clear();
    this._deepCache.set(key, v);
  }
  stopDeepWorker() {
    this._dwBusy = false;
    if (this._dw) { try { this._dw.postMessage({ cmd: "cancel" }); } catch {} }
  }
  deepVisibility(hidden) {
    if (!this._dw || !this._dwBusy) return;
    try { this._dw.postMessage({ cmd: hidden ? "pause" : "resume" }); } catch {}
  }
  deepWorkerCheck(tok) {
    try {
      if (!this._dw) {
        this._dw = new Worker(new URL("./deep-worker.js", import.meta.url), { type: "module" });
        this._dw.onmessage = (e) => this.onDeepWorker(e.data);
        this._dw.onerror = () => { try { this._dw.terminate(); } catch {} this._dw = null; this._dwLv = null; this._dwBusy = false; };
      }
      const lv = this.spec.dugumLevel, send = this._dwLv !== lv;
      this._dwLv = lv;
      this._dwKey = this.deepKey();
      this._dwBusy = true;
      this._dw.postMessage({ tok, level: send ? lv : null, st: dClone(this.DS), paused: document.hidden });
    } catch { this._dw = null; this._dwLv = null; this._dwBusy = false; }
  }
  onDeepWorker(m) {
    if (!m || m.tok !== this._deepTok) return;
    this._dwBusy = false;
    if (m.dl || m.solved) this.deepCacheSet(this._dwKey, m.dl ? "dead" : "solved");
    if (!this.active || this.S.over || this.dugumDeadlock || !this.D || !this.D.hasSw) return;
    if (m.dl) { this.u2Solvable = false; this.dugumDeadlock = m.dl; this.toast(m.dl.reason + " · Çıkmazdan dön veya Baştan", "bad", 3000); this.hud(); }
    else if (m.solved) this.u2Solvable = true;
  }
  // Geri al / Çıkmazdan dön sonrası: dönülen durum hatırlanan bir çıkmazsa hemen uyar, bilinmiyorsa arka planda ara.
  deepAfterRestore() {
    if (!this.D || !this.D.hasSw || this.S.over || !this.DS.aliveCount) return;
    const c = this.deepCacheGet();
    if (c === "dead") {
      this.u2Solvable = false;
      this.dugumDeadlock = { kind: "unsolvable", reason: "Çıkmaz: bu makas sırasıyla bölüm artık bitmez" };
      return;
    }
    if (c === "solved") { this.u2Solvable = true; if (this.dugumDeadlock && this.dugumDeadlock.kind === "unsolvable") this.dugumDeadlock = null; return; }
    if (this.dugumDeadlock || this.u2Solvable === true) return;
    this.scheduleDeepCheck();
  }
  deadlockOf() {
    const dl = dDeadlock(this.D, this.DS);
    if (dl || !this.D.hasSw || this.u2Solvable === true) return dl;
    const c = this.deepCacheGet();
    if (c === "dead") { this.u2Solvable = false; return { kind: "unsolvable", reason: "Çıkmaz: bu makas sırasıyla bölüm artık bitmez" }; }
    if (c === "solved") { this.u2Solvable = true; return null; }
    const out = {};
    const deep = detectDeadlockDeep(this.D, this.DS, 250, out);
    this.u2Solvable = deep ? false : out.solved ? true : null;
    if (deep) this.deepCacheSet(this.deepKey(), "dead"); else if (out.solved) this.deepCacheSet(this.deepKey(), "solved");
    return deep;
  }
  // İleride reklam / premium Geri Al kilidi için tek kontrol noktası
  canUseDugumUndo() {
    return true;
  }

  doDugumUndo() {
    if (!this.isDugum || this.S.over || !this.dugumUndoStack.length) return;
    if (!this.canUseDugumUndo()) return;
    const S = this.S;
    const prev = this.dugumUndoStack.pop();
    this.DS = dClone(prev.ds);
    S.dugum = this.DS;
    S.alive.set(prev.alive);
    S.aliveCount = prev.aliveCount;
    S.moves = prev.moves;
    S.undos++;
    this._deepTok++;
    this.stopDeepWorker();
    this.u2Solvable = prev.u2s === undefined ? true : prev.u2s;
    this.dugumDeadlock = this.deadlockOf();
    this.deepAfterRestore();
    this.log.push("B");
    this.board.marks = null;
    this.board.build(S);
    if (this.hintId != null && S.alive[this.hintId]) this.board.setHint(this.hintId, S);
    fx.undo();
    this.toast(this.dugumDeadlock ? "1 hamle geri alındı · bir adım daha geri alabilirsin" : "1 hamle geri alındı", "info", 1400);
    this.hud();
  }

  doDeadlockRevert() {
    if (!this.isDugum || this.S.over) return;
    if (!this.dugumUndoStack.length) { this.doRestart(false); return; }
    // Çıkmaz uyarısından sonra hamle sürdüyse tek adım yetmez: son çözülebilir duruma kadar geri sar.
    const S = this.S; let steps = 0;
    while (this.dugumUndoStack.length) {
      const prev = this.dugumUndoStack.pop(); steps++;
      this.DS = dClone(prev.ds);
      S.dugum = this.DS;
      S.alive.set(prev.alive);
      S.aliveCount = prev.aliveCount;
      S.moves = prev.moves;
      this._deepTok++;
      this.u2Solvable = prev.u2s === undefined ? null : prev.u2s;
      if (dDeadlock(this.D, this.DS)) continue;
      if (this.D.hasSw && this.u2Solvable !== true) {
        const cc = this.deepCacheGet();
        if (cc === "dead") { this.u2Solvable = false; continue; }
        if (cc === "solved") { this.u2Solvable = true; break; }
        const out = {};
        const deep = detectDeadlockDeep(this.D, this.DS, 250, out);
        if (deep) { this.u2Solvable = false; continue; }
        // süre dolduysa durum belirsiz: burada durma, geriye doğru kesin çözülebilir duruma kadar tara
        if (out.timedOut || !out.solved) { this.u2Solvable = null; continue; }
        this.u2Solvable = true;
      }
      break;
    }
    this.stopDeepWorker();
    this.dugumDeadlock = this.deadlockOf();
    this.deepAfterRestore();
    S.undos++;
    this.log.push("B");
    this.board.marks = null;
    this.board.build(S);
    if (this.hintId != null && S.alive[this.hintId]) this.board.setHint(this.hintId, S);
    fx.undo();
    this.toast(steps > 1 ? steps + " hamle geri alındı · son çözülebilir duruma dönüldü" : "1 hamle geri alındı", "info", 1600);
    this.hud();
  }

  doUndo() {
    if (this.isDugum) { this.doDugumUndo(); return; }
    const S = this.S;
    if (S.tutorial) {
      if (S.over || !S.undoStack.length) return;
      S.hearts++; undo(S);                     // öğreticide geri al ücretsiz
    } else if (!undo(S)) return;
    this.log.push("B");
    this.board.marks = null;
    this.board.build(S);
    if (this.hintId != null && S.alive[this.hintId]) this.board.setHint(this.hintId, S);
    fx.undo();
    this.hud();
  }
  // v0.3.3: ipucu oku ekranda (görünür alanda) değilse görünümü ona getirir. Hamle yapmaz, yalnızca kamerayı kaydırır.
  revealHint(id) {
    if (!this.zoomable || id == null) return;
    const P = this.P, a = P.arrows[id]; if (!a) return;
    const cells = a.cells;
    const xs = cells.map(c => c % P.w), ys = cells.map(c => Math.floor(c / P.w));
    const fx = (Math.min(...xs) + Math.max(...xs) + 1) / 2 / P.w, fy = (Math.min(...ys) + Math.max(...ys) + 1) / 2 / P.h;
    const { W, H, bw, bh, bx, by } = this.boardBox(), s = this.z.s;
    // okun ekrandaki kutusu
    const px = (x) => this.z.tx + (bx + x * bw) * s, py = (y) => this.z.ty + (by + y * bh) * s;
    const m = 28;
    const x0 = px(Math.min(...xs) / P.w), x1 = px((Math.max(...xs) + 1) / P.w), y0 = py(Math.min(...ys) / P.h), y1 = py((Math.max(...ys) + 1) / P.h);
    if (x0 >= m && x1 <= W - m && y0 >= m && y1 <= H - m && s > 1.001) return;
    if (s <= 1.001) { // sığdırılmış görünümde tahta zaten tümüyle görünür; yine de kenar kırpılması varsa ortala
      if (x0 >= 0 && x1 <= W && y0 >= 0 && y1 <= H) return;
    }
    this.z.tx = W / 2 - (bx + fx * bw) * s;
    this.z.ty = H / 2 - (by + fy * bh) * s;
    this.applyZoom();
  }
  doHint() {
    const S = this.S;
    if (S.over) return;
    const save = store.get("save");
    // v0.3.5: hak bittiyse uyarı her zaman gösterilir. Önceden bu denetim aşağıdaki "gösterilen ipucu hâlâ tahtada"
    // dalından SONRA geliyordu: ipucu alan yılan (oyuncu başka yılanları çıkarsa da) tahtada durdukça düğmeye
    // basmak yalnızca aynı ipucunu yeniden gösteriyor, "hakkın bitti" / "ipucun kalmadı" uyarısı hiç çıkmıyordu.
    if (this.spec.hintCap != null && S.hintsUsed >= this.spec.hintCap) { this.toast(this.spec.hintCap ? "Bu bölümde ipucu hakkın bitti" : "Bu bölümde ipucu yok", "info", 2000); return; }
    if (save.hints <= 0) { this.toast("İpucun kalmadı · kusursuz 5 bölümde ve her günlükte +1", "info", 2400); return; }
    if (this.hintId != null && S.alive[this.hintId]) {
      // v0.3.3: gösterilen ipucu artık geçerli bir hamle değilse yenisi seçilir, hak düşmez
      if ((this.isDugum ? dCheckExit(this.D, this.DS, this.hintId).exits : checkExit(this.P, S, this.hintId).exits)) { this.board.setHint(this.hintId, S); this.revealHint(this.hintId); return; }
      this.hintId = null; this.board.setHint(null, S);
    }
    if (this.isDugum) {
      if (this.dugumDeadlock) { this.toast("Önce Çıkmazdan dön’e bas", "info", 1800); return; }
      const pick = dSuggestHint(this.D, this.DS);
      if (pick < 0) return;
      store.update("save", s => { s.hints = Math.max(0, s.hints - 1); });
      S.hintsUsed++;
      this.hintId = pick;
      this.board.setHint(this.hintId, S);
      this.revealHint(this.hintId);
      fx.hint();
      this.hud();
      return;
    }
        const free = freeArrows(this.P, S);
    if (!free.length) return;
    const keyFirst = free.find(i => this.P.arrows[i].keyColor != null);
    const id = keyFirst ?? free[0];
    store.update("save", s => { s.hints = Math.max(0, s.hints - 1); });
    S.hintsUsed++;
    this.hintId = id;
    this.board.setHint(id, S);
    this.revealHint(id);
    fx.hint();
    this.hud();
  }
  doRestart(fromLose) {
    restart(this.P, this.S);
    if (this.isDugum) {
      this.DS = dClone(this.D.init);
      this.S.dugum = this.DS;
      this.dugumUndoStack = [];
      this.dugumDeadlock = null;
      this.dugumTutFreeUsed = false;
      this.u2Solvable = true; this._deepTok++;
      this.stopDeepWorker();
      this.endRockHold();
    }
    this.log = [];
    this.hintId = null;
    store.remove("run");
    this.board.marks = null;
    this.board.build(this.S);
    if (!fromLose) $("g-toast").hidden = true;
    if (fromLose && this.clockOn === false) this.startClock();
    this.hud();
  }
  saveRun() {
    if (!this.active || !this.S || this.S.over || this.spec.mode === "test" || this.isDugum) return;
    if (this.S.aliveCount === this.P.arrows.length && !this.log.length) return;
    const S = this.S;
    store.set("run", { ref: this.spec.ref, h: this.spec.hash || "", mistakes: S.mistakes, n: this.P.arrows.length, alive: Array.from(S.alive), keyOpen: S.keyOpen, hearts: S.hearts, taps: S.taps, moves: S.moves, undos: S.undos, hintsUsed: S.hintsUsed, log: this.log, ms: Math.round(this.elapsed()), savedAt: Date.now() });
  }
  onWin() {
    this.pauseClock(); this.paused = false;
    store.remove("run");
    const S = this.S;
    const sec = Math.max(1, Math.round(this.elapsed() / 1000));
    const misses = this.log.filter(k => k === "R").length;
    const M = this.maxHearts;
    const spent = S.tutorial || S.noLose ? 0 : M - S.hearts;
    const stars = starsFor({ misses, hints: S.hintsUsed, tutorial: S.tutorial });
    const result = { par: this.spec.par || 0, heartsSpent: spent, hearts: S.hearts, maxHearts: M, mistakes: misses, moves: S.taps, sec, hints: S.hintsUsed, undos: S.undos, misses, stars, log: this.log.slice(),
      flawless: misses === 0 && !S.undos && !S.hintsUsed };
    fx.win();
    if (!this.reduce) this.board.celebrate && this.board.celebrate();
    // v0.3.3: kutlama sırasında oyuncu bölümden çıktıysa (geri vb.) sonuç ekranı artık açılmaz; yoksa çıkılan yerin üstüne sonuç ekranı gelirdi
    const spec = this.spec;
    clearTimeout(this._winT);
    this._winT = setTimeout(() => { this._winT = null; if (!this.active || this.spec !== spec || !this.app.isScreen("game")) return; this.active = false; this.app.onWin(spec, result); }, this.reduce ? 200 : 900);
  }
}
