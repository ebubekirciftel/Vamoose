// Oyun ekranı denetleyicisi: dokunma, animasyon, can/ipucu/geri al, süre, yakınlaştırma.
import { prepare, newState, tap, undo, canUndo, restart, checkExit, freeArrows, heartsFor } from "./rules.js";
import { Board } from "./board.js";
import { fx } from "./fx.js";
import { store } from "./store.js";
import { fmtTime } from "./share.js";

const $ = (id) => document.getElementById(id);
const heartSvg = (full, lost) => `<svg class="${lost ? "lost" : ""}"><use href="#i-heart${full ? "" : "-broken"}"/></svg>`;

export class Game {
  constructor(app) {
    this.app = app;
    this.wrap = $("g-wrap"); this.zoomEl = $("g-zoom"); this.svg = $("g-board");
    this.pointers = new Map();
    this.z = { s: 1, tx: 0, ty: 0 };
    this.svg.addEventListener("pointerdown", (e) => this.onDown(e));
    this.wrap.addEventListener("pointerdown", (e) => { if (e.target === this.wrap || e.target === this.zoomEl) this.onDown(e); });
    window.addEventListener("pointermove", (e) => this.onMove(e), { passive: true });
    window.addEventListener("pointerup", (e) => this.onUp(e));
    window.addEventListener("pointercancel", (e) => { this.pointers.delete(e.pointerId); if (!this.pointers.size) this.gesture = null; });
    $("g-undo").onclick = () => this.doUndo();
    $("g-hint").onclick = () => this.doHint();
    $("g-restart").onclick = () => this.doRestart(false);
    $("nh-retry").onclick = () => { this.doRestart(true); $("g-nohearts").hidden = true; };
    window.addEventListener("resize", () => this.active && this.fit());
    document.addEventListener("visibilitychange", () => {
      if (!this.active) return;
      if (document.hidden) { this.pauseClock(); this.saveRun(); } else this.resumeClock();
    });
    setInterval(() => this.tick(), 500);
  }

  // spec: { mode, ref, hash, level, title, tutorial, coach, timerOnStart, resume, noLose, hearts }
  start(spec) {
    this.spec = spec;
    this.active = true;
    this.P = prepare(spec.level);
    this.maxHearts = spec.hearts || heartsFor(spec.level);
    this.S = newState(this.P, { tutorial: !!spec.tutorial, noLose: !!spec.noLose, hearts: this.maxHearts });
    this._lastBlk = null;
    $("s-game").classList.toggle("mode-daily", !!spec.noLose);
    this.log = [];
    this.ms = 0; this.clockOn = false; this.t0 = 0;
    this.hintId = null;
    this.reduce = document.documentElement.classList.contains("reduce-motion");
    const st = store.get("settings");
    this.board = new Board(this.svg, spec.level, { cb: st.colorblind, eyes: st.eyes });
    this.zoomable = Math.max(spec.level.w, spec.level.h) >= 9;
    this.z = { s: 1, tx: 0, ty: 0 }; this.applyZoom();
    $("g-title").textContent = spec.title;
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
  stop() { this.saveRun(); this.active = false; this.pauseClock(); }
  fit() { if (this.board) this.cell = this.board.fit(this.wrap); }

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
    $("g-left").textContent = `${S.aliveCount} ok kaldı`;
    const hints = store.get("save").hints;
    const hn = $("g-hint-n"); hn.textContent = hints; hn.classList.toggle("zero", hints <= 0);
    const u = $("g-undo");
    u.hidden = !!S.noLose;                                   // günlükte geri al yok (kurallar tek yönlü: işe yaramaz)
    u.disabled = !(S.tutorial ? (!S.over && S.undoStack.length > 0) : canUndo(S));
    $("g-undo-cost").textContent = S.tutorial ? "ücretsiz" : "1 can";
    $("g-restart").hidden = !!S.noLose;                      // günlükte baştan da yok: hata sayısı silinmesin
    $("s-game").querySelector(".game-bar").classList.toggle("one", !!S.noLose);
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
    if (this.pointers.size === 2 && this.zoomable) {
      const [a, b] = [...this.pointers.values()];
      const r = this.wrap.getBoundingClientRect();
      this.gesture = { type: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2 - r.left, cy: (a.y + b.y) / 2 - r.top, s0: this.z.s, tx0: this.z.tx, ty0: this.z.ty };
      return;
    }
    if (this.pointers.size > 1) return;
    if (!this.zoomable) { e.preventDefault(); this.handleTap(e.clientX, e.clientY); return; }
    this.gesture = { type: "maybe-tap", x: e.clientX, y: e.clientY, t: performance.now(), tx0: this.z.tx, ty0: this.z.ty };
  }
  onMove(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = this.gesture; if (!g) return;
    if (g.type === "pinch" && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const r = this.wrap.getBoundingClientRect();
      const s = Math.max(1, Math.min(3, g.s0 * Math.hypot(a.x - b.x, a.y - b.y) / g.d0));
      const cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top;
      this.z.s = s;
      this.z.tx = cx - (g.cx - g.tx0) * (s / g.s0);
      this.z.ty = cy - (g.cy - g.ty0) * (s / g.s0);
      this.applyZoom();
    } else if ((g.type === "maybe-tap" || g.type === "pan") && this.z.s > 1) {
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (g.type === "pan" || Math.hypot(dx, dy) > 10) { g.type = "pan"; this.z.tx = g.tx0 + dx; this.z.ty = g.ty0 + dy; this.applyZoom(); }
    } else if (g.type === "maybe-tap" && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 14) g.type = "moved";
  }
  onUp(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    const g = this.gesture;
    if (this.pointers.size === 0) {
      this.gesture = null;
      if (g && g.type === "maybe-tap" && performance.now() - g.t < 600) this.handleTap(g.x, g.y);
    } else if (g && g.type === "pinch") this.gesture = { type: "after-pinch" };
  }
  applyZoom() {
    const W = this.wrap.clientWidth, H = this.wrap.clientHeight, s = this.z.s;
    this.z.tx = Math.min(0, Math.max(W - W * s, this.z.tx));
    this.z.ty = Math.min(0, Math.max(H - H * s, this.z.ty));
    if (s <= 1.001) { this.z.s = 1; this.z.tx = 0; this.z.ty = 0; }
    this.zoomEl.style.transform = this.z.s === 1 ? "" : `translate(${this.z.tx}px,${this.z.ty}px) scale(${this.z.s})`;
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
    const free = list.filter(([id]) => checkExit(P, S, id).exits);
    return (free.length ? free[0] : list[0])[0];
  }

  handleTap(clientX, clientY) {
    if (!this.active || this.S.over || !$("g-nohearts").hidden) return;
    const id = this.pickArrow(clientX, clientY);
    if (id == null) return;
    this.startClock();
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
      this.app.onLose && this.app.onLose(this.spec, { log: this.log.slice() });
      this.pauseClock(); this.paused = false;
      store.remove("run");
      // tahta, kayıp sayfası açılana kadar olduğu gibi kalır; "Tekrar dene" basılınca sıfırlanır
      setTimeout(() => { if (this.active) { $("g-nohearts").hidden = false; this.app.syncTrap && this.app.syncTrap(); } }, this.reduce ? 150 : 600);
    }
  }

  doUndo() {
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
  doHint() {
    const S = this.S;
    if (S.over) return;
    if (this.hintId != null && S.alive[this.hintId]) { this.board.setHint(this.hintId, S); return; }
    const save = store.get("save");
    if (save.hints <= 0) { this.toast("İpucun kalmadı · kusursuz 5 bölümde ve her günlükte +1", "info", 2400); return; }
    const free = freeArrows(this.P, S);
    if (!free.length) return;
    const keyFirst = free.find(i => this.P.arrows[i].keyColor != null);
    const id = keyFirst ?? free[0];
    store.update("save", s => { s.hints = Math.max(0, s.hints - 1); });
    S.hintsUsed++;
    this.hintId = id;
    this.board.setHint(id, S);
    fx.hint();
    this.hud();
  }
  doRestart(fromLose) {
    restart(this.P, this.S);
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
    if (!this.active || !this.S || this.S.over || this.spec.mode === "test") return;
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
    // yıldız: 0 can kaybı 3, 1 kayıp 2, fazlası 1 (can sayısından bağımsız); günlükte hata sayısına göre
    let stars = S.tutorial ? 3 : S.noLose ? (misses === 0 ? 3 : misses <= 2 ? 2 : 1) : spent === 0 ? 3 : spent === 1 ? 2 : 1;
    if (S.hintsUsed) stars = Math.min(stars, 2);
    const result = { heartsSpent: spent, hearts: S.hearts, maxHearts: M, mistakes: misses, moves: S.taps, sec, hints: S.hintsUsed, undos: S.undos, misses, stars, log: this.log.slice(),
      flawless: misses === 0 && !S.undos && !S.hintsUsed };
    fx.win();
    if (!this.reduce) this.board.celebrate && this.board.celebrate();
    setTimeout(() => { this.active = false; this.app.onWin(this.spec, result); }, this.reduce ? 200 : 900);
  }
}
