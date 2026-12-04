// Vamoose v0.2.1 — uygulama: ekranlar, ilerleme, günlük, linkler, paylaşım.
import { decodeLink, encodeResult, ERR_TR } from "./codec.js";
import { colorize } from "./generator.js";
import { dayNumber, weekdayOf, generateDaily } from "./daily.js";
import { verifyInWorker } from "./verify.js";
import { rate } from "./calibrate.js";
import { CONFIG } from "./config.js";
import { store } from "./store.js";
import { Game } from "./game.js";
import { Creator, levelCode } from "./creator.js";
import { Board } from "./board.js";
import { PRESETS, fmtTime, baseUrl, dailyCard, shareText, copyText, softBreak } from "./share.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const BOOK_N = 40;
const COACH = {
  1: "Bir oka dokun: önü boşsa kayıp gider.",
  2: "Önü kapalı ok çıkamaz. Önce yolunu kesen oku çıkar.",
  3: "Ok yalnızca baktığı yöne gider. Hangisinin önü boş, bak.",
  4: "Uzun oklar da tek dokunuşla çıkar. Sırayı dışarıdan içeriye kur.",
  5: "Son öğretici bölüm. Bundan sonra her çarpma 1 can.",
  21: "Yeni: kilitli ok. Aynı renk ve şekildeki anahtar ok çıkmadan çıkamaz.",
  31: "Yeni: ayna. Okun yolunu 90° çevirir, ışını aynadan takip et.",
};
const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const DAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

function decodeCode(code) {
  const r = decodeLink("#L=" + code);
  if (!r.ok) return null;
  return colorize(r.level);
}
const levelTypes = (L) => L.arrows.some(a => a.type === "lock") ? "Kilit" : (L.floor || []).length ? "Ayna" : "Temel oklar";
const better = (a, b) => !b || a.heartsSpent < b.heartsSpent || (a.heartsSpent === b.heartsSpent && (a.moves < b.moves || (a.moves === b.moves && a.sec < b.sec)));
const recStr = (r) => `${r.heartsSpent} can · ${r.moves} hamle · ${fmtTime(r.sec)}`;
const starsSvg = (n) => [0, 1, 2].map(i => `<svg><use href="#i-star${i < n ? "" : "-off"}"/></svg>`).join("");
const raceScore = (r) => [r.misses + r.undos, r.hints, r.sec];
function raceWinner(me, them) {
  const a = raceScore(me), b = raceScore(them);
  for (let i = 0; i < 3; i++) { if (a[i] < b[i]) return 1; if (a[i] > b[i]) return -1; }
  return 0;
}

class App {
  constructor() {
    this.screen = null;
    this.game = new Game(this);
    this.creator = new Creator(this);
    this.applySettings();
    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-act]"); if (!b) return;
      if (b.id === "home-continue") e.stopPropagation();
      this.act(b.dataset.act, b);
    });
    $("ds-seg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) this.renderDailyShare(+b.dataset.cb === 1); });
    window.addEventListener("popstate", () => this.back());
    this.deferredInstall = null;
    window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); this.deferredInstall = e; this.renderInstallCard(); });
    window.addEventListener("appinstalled", () => { store.update("install", v => { v.installed = true; }); this.deferredInstall = null; this.renderInstallCard(); if (!$("sheet").hidden && this._installOpen) this.closeSheet(); });
    this._ignore = 0;
    window.addEventListener("hashchange", () => this.openHash());
  }
  async init() {
    const [lv, dl] = await Promise.all([fetch("levels.json").then(r => r.json()), fetch("dailies.json").then(r => r.json())]);
    this.levelCodes = lv.levels.map(l => l.code);
    this.dailyCodes = dl.dailies;
    this.book = [];
    if (!this.openHash()) this.show("home");
  }
  bookLevel(n) { return this.book[n] || (this.book[n] = decodeCode(this.levelCodes[n - 1])); }
  today() {
    const dn = dayNumber(Date.now(), CONFIG.DAY1);
    const pn = dn >= 1 ? dn : ((dn - 1) % 120 + 120) % 120 + 1;     // yayından önce: deneme günlüğü
    return { dn, pn, practice: dn < 1 };
  }
  dailyLevel(pn) {
    const code = this.dailyCodes[pn - 1];
    return code ? decodeCode(code) : colorize(generateDaily(pn, CONFIG.DAY1));
  }

  // ---------- ekran yönetimi ----------
  isScreen(s) { return this.screen === s; }
  show(name) {
    if (this.screen === "game" && name !== "game") this.game.stop();
    if (this.screen === "creator" && name !== "creator") this.creator.close();
    this.screen = name;
    document.querySelectorAll(".screen").forEach(s => s.classList.toggle("on", s.id === "s-" + name));
    this.closeSheet(true);
    if (name === "home") { this.renderHome(); this.renderInstallCard(); }
    if (name === "game") requestAnimationFrame(() => this.game.fit());
    this.syncTrap();
  }
  // --- Geri tuşu ---
  // Ana sayfa dışındayken (ya da alt sayfa açıkken) geçmişte tek bir "tuzak" kayıt tutulur. Geri tuşu onu tüketir,
  // biz de önce alt sayfayı/modalı kapatırız, sonra bir ekran geri döneriz ve tuzağı yeniden kurarız.
  // Ana sayfada tuzak yoktur: geri tuşu normal şekilde uygulamadan çıkar. Bölüm ortasında asla doğrudan çıkmaz (onay sorar).
  syncTrap() {
    const need = this.screen !== "home" || !$("sheet").hidden;
    const has = !!(history.state && history.state.vt);
    if (need && !has) { if (this._ignore > 0) { setTimeout(() => this.syncTrap(), 60); return; } history.pushState({ vt: 1 }, ""); }
    else if (!need && has) { this._ignore = (this._ignore || 0) + 1; history.back(); }
  }
  isMidLevel() {
    const g = this.game;
    return this.screen === "game" && g.active && g.S && !g.S.over && g.spec.mode !== "test" && (g.S.taps > 0 || g.log.length > 0);
  }
  parentScreen() {
    if (this.screen === "game") { const m = this.game.spec && this.game.spec.mode; return m === "test" ? "creator" : m === "book" ? "book" : "home"; }
    return "home";
  }
  goParent() {
    const p = this.parentScreen();
    if (p === "creator") this.openCreator();
    else if (p === "book") { this.renderBook(); this.show("book"); }
    else this.show("home");
  }
  confirmLeave() {
    this.openSheet(`<div class="h2">Bölümden çıkılsın mı?</div><p class="muted">İlerlemen ve sürede geçen zaman kayıtlı kalır, sonra kaldığın yerden devam edersin.</p>
      <button class="btn primary block" id="lv-stay">Devam et</button><button class="btn ghost block" id="lv-go">Çık</button>`);
    $("lv-stay").onclick = () => this.closeSheet();
    $("lv-go").onclick = () => { this.closeSheet(); this.goParent(); };
  }
  back() {
    if (this._ignore > 0) { this._ignore--; return; }          // kendi history.back() çağrımız
    if (!$("sheet").hidden) { this.closeSheet(true); this.syncTrap(); return; }
    if (this.screen === "game" && !$("g-nohearts").hidden) { $("g-nohearts").hidden = true; this.syncTrap(); return; }
    if (this.isMidLevel()) { this.confirmLeave(); this.syncTrap(); return; }
    if (this.screen !== "home") { this.goParent(); this.syncTrap(); }
  }
  act(a) {
    switch (a) {
      case "home": this.show("home"); break;
      case "settings": this.openSettings(); break;
      case "book": this.renderBook(); this.show("book"); break;
      case "continue": this.playBook(Math.min(BOOK_N, store.get("save").maxLevel + 1)); break;
      case "daily": this.openDaily(); break;
      case "creator": this.openCreator(); break;
      case "duel": this.renderDuel(); this.show("list"); break;
      case "mylevels": this.renderMine(); this.show("list"); break;
      case "leave-game": if (this.isMidLevel()) this.confirmLeave(); else this.goParent(); break;
      case "close-sheet": this.closeSheet(); break;
      case "install": this.installNow(); break;
      case "install-steps": this.openInstallSteps(); break;
      case "install-dismiss": store.update("install", v => { v.dismissed = true; }); this.renderInstallCard(); this.toast("Ayarlar’dan istediğin zaman ekleyebilirsin"); break;
    }
  }
  toast(msg, ms = 1800) {
    const t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(this._t); this._t = setTimeout(() => { t.hidden = true; }, ms);
  }
  applySettings() {
    const s = store.get("settings");
    const rm = s.reduceMotion || matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.documentElement.classList.toggle("reduce-motion", rm);
    document.documentElement.classList.toggle("cb", s.colorblind);
  }

  // ---------- ana sayfa ----------
  renderHome() {
    const save = store.get("save"), daily = store.get("daily");
    const next = Math.min(BOOK_N, save.maxLevel + 1);
    const done = save.maxLevel >= BOOK_N;
    $("home-book-count").textContent = `${Math.min(save.maxLevel, BOOK_N)} / ${BOOK_N}`;
    $("home-book-title").textContent = done ? "Kitap bitti" : `Bölüm ${next}`;
    $("home-book-prog").style.width = (Math.min(save.maxLevel, BOOK_N) / BOOK_N * 100) + "%";
    $("home-book-note").textContent = done ? "Yeni bölümler 2. fazda" : next <= 5 ? "Öğretici: can gitmez" : next < 21 ? "Kilitli oklar bölüm 21’de geliyor" : next < 31 ? "Aynalar bölüm 31’de geliyor" : "Kitabın son bölümleri";
    $("home-continue").textContent = done ? "Tekrar" : save.maxLevel ? "Devam" : "Başla";
    const { dn, pn, practice } = this.today();
    const streak = this.streakNow();
    $("home-streak").querySelector("span").textContent = `${streak} gün`;
    $("home-streak").setAttribute("aria-label", `${streak} günlük seri`);
    const now = new Date();
    $("home-daily-date").textContent = `${now.getDate()} ${MONTHS[now.getMonth()]}`;
    $("home-daily-eyebrow").textContent = practice ? "Günlük bulmaca · deneme" : "Günlük bulmaca";
    const res = daily.results[dn];
    const won = daily.wins.includes(dn);
    $("home-daily-title").textContent = won ? `Günlük #${pn} tamam` : "Bugünün bölümü";
    if (this._dailyDiff?.pn !== pn) this._dailyDiff = { pn, label: (() => { try { return rate(this.dailyLevel(pn)).label || ""; } catch { return ""; } })() };
    $("home-daily-diff").textContent = won ? "Kartı paylaş" : this._dailyDiff.label;
    const wd = (new Date().getDay() + 6) % 7;
    $("home-week").innerHTML = DAYS.map((d, i) => {
      const k = dn - wd + i;
      const cls = daily.wins.includes(k) ? "done" : (daily.results[k] && daily.results[k].lost) ? "lost" : "";
      return `<span class="${cls}${k === dn ? " today" : ""}">${d}</span>`;
    }).join("");
    const mine = store.get("custom");
    $("home-my-count").textContent = mine.length ? `Yaptığın ${mine.length} bölüm · en fazla 50` : "Henüz bölüm yapmadın";
    $("home-hints").innerHTML = `<b>${save.hints} ipucu</b> <span class="muted">· 5 kusursuz bölümde +1</span>`;
    void res;
  }
  streakNow() {
    const d = store.get("daily"), { dn } = this.today();
    return d.lastWinDay >= dn - 1 && d.lastWinDay !== 0 ? d.streak : 0;
  }

  // ---------- kitap ----------
  renderBook() {
    const save = store.get("save");
    $("book-sub").textContent = `${Math.min(save.maxLevel, BOOK_N)} / ${BOOK_N} bölüm bitti · yıldızlar kalan candan gelir`;
    const next = save.maxLevel + 1;
    $("book-grid").innerHTML = Array.from({ length: BOOK_N }, (_, i) => {
      const n = i + 1, r = save.records["B" + n];
      const locked = n > next;
      const skipped = !r && (save.skipped || []).includes(n);
      const tag = skipped ? "atlandı" : n <= 5 ? "öğretici" : n === 21 ? "kilit" : n === 31 ? "ayna" : "";
      return `<button class="lvl${n === next ? " next" : ""}${locked ? " locked" : ""}" data-n="${n}" ${locked ? "disabled aria-disabled=true" : ""} aria-label="Bölüm ${n}${r ? ", " + r.stars + " yıldız" : ""}">${n}<span class="st">${r ? "★".repeat(r.stars) + "☆".repeat(3 - r.stars) : ""}</span>${tag && !r ? `<span class="tag">${tag}</span>` : ""}</button>`;
    }).join("");
    $("book-grid").onclick = (e) => { const b = e.target.closest(".lvl"); if (b && !b.disabled) this.playBook(+b.dataset.n); };
  }
  playBook(n, extra = {}) {
    const L = this.bookLevel(n);
    this.game.start({ mode: "book", ref: "B" + n, n, level: L, title: `Bölüm ${n}`, tutorial: n <= 5, coach: COACH[n], autoHint: n === 1, ...extra });
    this.show("game");
  }

  // ---------- günlük ----------
  openDaily() {
    const { dn, pn, practice } = this.today();
    if (store.get("daily").wins.includes(dn)) { this.renderDailyShare(store.get("settings").colorblind); this.show("daily-share"); return; }
    this.playDaily(pn, { dn, practice });
  }
  playDaily(pn, o = {}) {
    const L = this.dailyLevel(pn);
    const wd = weekdayOf(pn, CONFIG.DAY1);
    const special = L.arrows.some(a => a.type === "lock") ? "Bugün kilitli ok var: aynı renk anahtar ok önce çıkmalı." : (L.floor || []).length ? "Bugün ayna var: ışını 90° çevirir." : null;
    this.game.start({ mode: o.dn != null ? "daily" : "daily-old", ref: "D" + pn, pn, dn: o.dn, practice: o.practice, level: L, title: `Günlük #${pn}`, coach: special, timerOnStart: o.timerOnStart, resume: o.resume, race: o.race });
    void wd;
    this.show("game");
  }
  renderDailyShare(cb) {
    const { dn, pn, practice } = this.today();
    const d = store.get("daily");
    const r = d.results[dn];
    $("ds-title").textContent = `Günlük #${pn} ${r && !r.lost ? "tamam" : ""}`.trim();
    if (!r) return;
    $("ds-hearts").textContent = r.lost ? 0 : r.hearts;
    $("ds-time").textContent = fmtTime(r.sec);
    $("ds-streak").textContent = this.streakNow();
    const text = dailyCard({ n: pn, hearts: r.lost ? 0 : r.hearts, sec: r.sec, log: r.log, hints: r.hints, streak: this.streakNow(), lost: r.lost, cb, practice });
    this.dsText = text;
    $("ds-bubble").textContent = softBreak(text);
    const now = new Date();
    $("ds-meta").textContent = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")} ✓✓`;
    document.querySelectorAll("#ds-seg button").forEach(b => b.classList.toggle("on", (+b.dataset.cb === 1) === !!cb));
    $("ds-copy").onclick = () => copyText(this.dsText, (m) => this.toast(m));
    $("ds-share").onclick = () => this.share(this.dsText);
  }
  async share(text) {
    const r = await shareText(text, (m) => this.toast(m));
    if (r !== "cancel") store.update("stats", s => { s.shares++; });
  }

  // ---------- sonuçlar ----------
  onLose(spec, { log }) {
    if (spec.mode === "book") {
      const v = store.update("save", s => { s.losses = s.losses || {}; s.losses[spec.n] = (s.losses[spec.n] || 0) + 1; });
      const k = v.losses[spec.n], canSkip = k >= 3 && spec.n < BOOK_N && !(v.records["B" + spec.n]);
      $("nh-skip").hidden = !canSkip;
      $("nh-note").hidden = spec.n >= BOOK_N || canSkip || !!v.records["B" + spec.n];
      $("nh-skip").onclick = () => {
        store.update("save", s => { s.skipped = s.skipped || []; if (!s.skipped.includes(spec.n)) s.skipped.push(spec.n); s.maxLevel = Math.max(s.maxLevel, spec.n); });
        this.playBook(spec.n + 1);
      };
    } else { $("nh-skip").hidden = true; $("nh-note").hidden = true; }
    if (spec.mode === "daily") store.update("daily", d => { if (!d.results[spec.dn]) d.results[spec.dn] = { lost: true, log, hearts: 0, sec: Math.round(this.game.elapsed() / 1000), hints: this.game.S.hintsUsed }; });
  }
  onWin(spec, res) {
    let prev = null, isRecord = false;
    if (spec.mode === "test") { this.openCreator(); this.creator.toast("Çözdün! Şimdi paylaşabilirsin."); return; }
    const recKey = spec.mode === "book" ? "B" + spec.n : spec.mode.startsWith("daily") ? "D" + spec.pn : "L" + (spec.code || "").slice(0, 24);
    store.update("save", s => {
      prev = s.records[recKey] || null;
      if (better(res, prev)) { s.records[recKey] = { stars: Math.max(res.stars, prev ? prev.stars : 0), heartsSpent: res.heartsSpent, moves: res.moves, sec: res.sec }; isRecord = !!prev; }
      else s.records[recKey].stars = Math.max(prev.stars, res.stars);
      if (spec.mode === "book") {
        if (spec.n <= s.maxLevel + 1) s.maxLevel = Math.max(s.maxLevel, spec.n);
        if (res.flawless && !s.flawless.includes(spec.n)) {
          s.flawless.push(spec.n); s.flawlessProgress++;
          if (s.flawlessProgress % 5 === 0) { s.hints++; this.toast("5 kusursuz bölüm: +1 ipucu"); }
        }
      }
    });
    if (spec.mode === "daily") {
      let bonus = 0;
      store.update("daily", d => {
        const first = !d.wins.includes(spec.dn);
        if (!d.results[spec.dn]) d.results[spec.dn] = { lost: false, log: res.log, hearts: res.hearts, sec: res.sec, hints: res.hints };
        if (first) {
          d.streak = d.lastWinDay === spec.dn - 1 && d.lastWinDay !== 0 ? d.streak + 1 : 1;
          d.lastWinDay = spec.dn; d.best = Math.max(d.best, d.streak); d.wins.push(spec.dn);
          if (d.wins.length > 400) d.wins = d.wins.slice(-400);
          bonus = 1 + (d.streak === 7 ? 1 : 0) + (d.streak === 30 ? 3 : 0);
        }
      });
      if (bonus) { store.update("save", s => { s.hints += bonus; }); this.toast(`Günlük tamam: +${bonus} ipucu`); }
      if (!spec.race) { this.renderDailyShare(store.get("settings").colorblind); this.show("daily-share"); return; }
    }
    this.renderComplete(spec, res, prev, isRecord);
    this.show("complete");
  }
  refOf(spec) { return spec.mode === "book" ? "B=" + spec.n : spec.mode.startsWith("daily") ? "D=" + spec.pn : "L=" + spec.code; }
  renderComplete(spec, res, prev, isRecord) {
    $("c-eyebrow").textContent = spec.title;
    $("c-stars").innerHTML = starsSvg(res.stars);
    $("c-stars").setAttribute("aria-label", `3 üzerinden ${res.stars} yıldız`);
    $("c-record-wrap").hidden = !isRecord;
    $("c-hearts").textContent = res.heartsSpent;
    $("c-moves").textContent = res.moves;
    $("c-time").textContent = fmtTime(res.sec);
    $("c-prev").textContent = prev ? `Önceki rekor: ${recStr(prev)}` : "";
    const name = store.get("save").name || "";
    const mine = { misses: res.misses, undos: res.undos, hints: res.hints, sec: res.sec, name };
    const link = baseUrl() + "#R=" + this.refOf(spec) + "." + encodeResult(mine);
    const race = $("c-race");
    race.hidden = !spec.race;
    if (spec.race) {
      const them = spec.race, w = raceWinner(mine, them);
      const tn = them.name || "Arkadaşın";
      race.innerHTML = `<div class="eyebrow">Düello</div><div class="vs"><div class="who${w === 1 ? " win" : ""}"><span class="cap muted">Sen</span><b></b><span class="cap"></span></div><div class="who${w === -1 ? " win" : ""}"><span class="cap muted"></span><b></b><span class="cap"></span></div></div><div class="h2"></div>`;
      const who = race.querySelectorAll(".who");
      const fill = (el, r) => { el.querySelector("b").textContent = `${r.misses} hata · ${fmtTime(r.sec)}`; el.querySelector("span.cap:not(.muted)").textContent = `${r.undos} geri al · ${r.hints} ipucu`; };
      fill(who[0], mine); fill(who[1], them); who[1].querySelector(".muted").textContent = tn;
      race.querySelector(".h2").textContent = w === 1 ? "Sen kazandın!" : w === -1 ? `${tn} kazandı` : "Berabere";
    }
    let sel = 0;
    const line2 = () => {
      const what = spec.mode === "book" ? `Bölüm ${spec.n}` : spec.mode.startsWith("daily") ? `Günlük #${spec.pn}` : (spec.level.meta.title ? `“${spec.level.meta.title}”` : `${spec.level.arrows.length} ok`);
      return `Vamoose · ${what} · ben: ${res.heartsSpent ? res.heartsSpent + " can" : "hatasız"}, ${fmtTime(res.sec)}`;
    };
    const card = () => `${PRESETS[sel]}\n${line2()}\n${link}`;
    const pr = $("c-presets");
    pr.innerHTML = PRESETS.map((p, i) => `<button class="preset${i === sel ? " sel" : ""}" role="radio" aria-checked="${i === sel}" data-i="${i}">${esc(p)}</button>`).join("");
    pr.onclick = (e) => { const b = e.target.closest(".preset"); if (!b) return; sel = +b.dataset.i; pr.querySelectorAll(".preset").forEach((q, i) => { q.classList.toggle("sel", i === sel); q.setAttribute("aria-checked", i === sel); }); $("c-card").textContent = softBreak(card()); };
    $("c-card").textContent = softBreak(card());
    $("c-share").innerHTML = `<svg><use href="#i-share"/></svg>${spec.race ? "Düello at" : "Meydan oku"}`;
    $("c-share").onclick = () => this.share(card());
    const nx = $("c-next");
    if (spec.mode === "book" && spec.n < BOOK_N) { nx.textContent = "Sonraki"; nx.onclick = () => this.playBook(spec.n + 1); }
    else { nx.textContent = "Ana sayfa"; nx.onclick = () => this.show("home"); }
  }

  // ---------- yapıcı ----------
  openCreator(level) { this.show("creator"); this.creator.open(level); }
  playTest(level) {
    this.game.start({ mode: "test", ref: "T", level: colorize(level), title: "Test: bölümün", resume: false });
    this.show("game");
  }
  openCreatorShare(level, status) {
    let sel = 0;
    const draftName = store.get("save").lastTitle || "";
    this.openSheet(`<div class="sheet-h"><div class="h2">Linki paylaş</div><button class="icon-btn" aria-label="Kapat" data-act="close-sheet"><svg><use href="#i-close"/></svg></button></div>
      <label class="small muted" for="sh-name">Bölüm adı (isteğe bağlı, en fazla 20 harf)</label>
      <input class="field" id="sh-name" maxlength="20" autocomplete="off" placeholder="Örn. Çılgın Şerit">
      <div class="eyebrow">Mesajı seç</div>
      <div class="presets" id="sh-presets"></div>
      <div class="sharecard" id="sh-card"></div>
      <button class="btn primary block" id="sh-go"><svg><use href="#i-share"/></svg>Paylaş ve kaydet</button>`);
    const nameEl = $("sh-name"); nameEl.value = draftName;
    const text = () => {
      const nm = nameEl.value.trim();
      const code = levelCode(level, nm);
      return { code, nm, t: `${PRESETS[sel]}\nVamoose · ${nm ? "“" + nm + "” · " : ""}${level.arrows.length} ok · ${status.difficulty ? status.difficulty.label : ""}\n${baseUrl()}#L=${code}` };
    };
    const upd = () => { $("sh-card").textContent = softBreak(text().t); };
    $("sh-presets").innerHTML = PRESETS.map((p, i) => `<button class="preset${i === 0 ? " sel" : ""}" role="radio" aria-checked="${i === 0}" data-i="${i}">${esc(p)}</button>`).join("");
    $("sh-presets").onclick = (e) => { const b = e.target.closest(".preset"); if (!b) return; sel = +b.dataset.i; $("sh-presets").querySelectorAll(".preset").forEach((q, i) => { q.classList.toggle("sel", i === sel); q.setAttribute("aria-checked", i === sel); }); upd(); };
    nameEl.oninput = upd; upd();
    $("sh-go").onclick = () => {
      const { code, nm, t } = text();
      const list = store.get("custom");
      const ex = list.findIndex(x => x.payload === code);
      if (ex < 0) {
        if (list.length >= 50) { this.toast("Koleksiyon dolu (50). Bölümlerim’den birini sil."); }
        else { list.unshift({ id: Date.now().toString(36), payload: code, title: nm, w: level.w, h: level.h, n: level.arrows.length, diff: status.difficulty ? status.difficulty.label : "", createdAt: Date.now(), shares: 1 }); store.set("custom", list); }
      }
      this.share(t);
    };
  }
  renderMine() {
    $("list-title").textContent = "Bölümlerim";
    const list = store.get("custom");
    $("list-sub").textContent = list.length ? `${list.length} / 50 bölüm · yalnızca bu telefonda` : "Yaptığın ve paylaştığın bölümler burada durur.";
    const body = $("list-body");
    if (!list.length) { body.innerHTML = `<button class="btn primary block" data-act="creator"><svg><use href="#i-build"/></svg>İlk bölümünü yap</button>`; return; }
    body.innerHTML = list.map((x, i) => `<div class="item"><div class="row"><b style="flex:1;min-width:0;overflow-wrap:anywhere">${esc(x.title || "Adsız bölüm")}</b><span class="chip">${x.w}×${x.h} · ${x.n} ok</span></div>
      <div class="row"><button class="btn primary" data-i="${i}" data-a="play"><svg><use href="#i-play"/></svg>Oyna</button><button class="btn" data-i="${i}" data-a="share"><svg><use href="#i-share"/></svg>Paylaş</button><button class="btn" data-i="${i}" data-a="edit"><svg><use href="#i-build"/></svg>Düzenle</button><button class="btn ghost" data-i="${i}" data-a="del" aria-label="Sil"><svg><use href="#i-trash"/></svg></button></div></div>`).join("");
    body.onclick = (e) => {
      const b = e.target.closest("[data-a]"); if (!b) return;
      const x = list[+b.dataset.i]; const L = decodeCode(x.payload);
      if (!L) { this.toast("Bu kayıt bozuk"); return; }
      if (b.dataset.a === "play") this.playCustom(L, x.payload, x.title);
      if (b.dataset.a === "edit") this.openCreator(L);
      if (b.dataset.a === "share") this.share(`${PRESETS[0]}\nVamoose · ${x.title ? "“" + x.title + "” · " : ""}${x.n} ok\n${baseUrl()}#L=${x.payload}`);
      if (b.dataset.a === "del") {
        if (b.dataset.sure) { list.splice(+b.dataset.i, 1); store.set("custom", list); this.renderMine(); }
        else { b.dataset.sure = 1; b.innerHTML = "Emin misin?"; }
      }
    };
  }
  playCustom(L, code, title, extra = {}) {
    this.game.start({ mode: "custom", ref: "L" + code.slice(0, 24), code, level: L, title: title ? `“${title}”` : "Arkadaş bölümü", ...extra });
    this.show("game");
  }
  renderDuel() {
    $("list-title").textContent = "Meydan oku";
    $("list-sub").textContent = "Bitirdiğin bir bölümü seç. Link senin sonucunu taşır; arkadaşın aynı bölümü oynar ve kim kazandı görür.";
    const save = store.get("save"), d = store.get("daily"), { dn, pn } = this.today();
    const items = [];
    const dr = d.results[dn];
    if (d.wins.includes(dn) && dr && !dr.lost) items.push({ t: `Günlük #${pn}`, ref: "D=" + pn, r: { heartsSpent: 3 - dr.hearts, sec: dr.sec, misses: dr.log.filter(k => k === "R").length, undos: dr.log.filter(k => k === "B").length, hints: dr.hints } });
    for (let n = Math.min(save.maxLevel, BOOK_N); n >= 1; n--) {
      const r = save.records["B" + n]; if (!r) continue;
      items.push({ t: `Bölüm ${n}`, ref: "B=" + n, r: { heartsSpent: r.heartsSpent, sec: r.sec, misses: r.heartsSpent, undos: 0, hints: 0 }, stars: r.stars });
    }
    const body = $("list-body");
    if (!items.length) { body.innerHTML = `<p class="muted">Önce bir bölüm bitir. Ya da kendi bölümünü yap.</p><button class="btn primary block" data-act="continue">Kitaba başla</button><button class="btn block" data-act="creator"><svg><use href="#i-build"/></svg>Bölüm yap</button>`; return; }
    body.innerHTML = items.map((x, i) => `<div class="item"><div class="row"><b style="flex:1">${esc(x.t)}</b>${x.stars ? `<span class="cap" style="color:var(--brand)">${"★".repeat(x.stars)}${"☆".repeat(3 - x.stars)}</span>` : ""}</div><div class="row"><span class="small muted" style="flex:1">Rekorun: ${x.r.heartsSpent} can · ${fmtTime(x.r.sec)}</span><button class="btn primary" data-i="${i}"><svg><use href="#i-share"/></svg>Gönder</button></div></div>`).join("");
    body.onclick = (e) => {
      const b = e.target.closest("button[data-i]"); if (!b) return;
      const x = items[+b.dataset.i];
      const name = save.name || "";
      const link = baseUrl() + "#R=" + x.ref + "." + encodeResult({ ...x.r, name });
      this.share(`Vamoose düello ⚔️ Ben: ${x.r.misses} hata · ${fmtTime(x.r.sec)}\nSeni geçebilir misin?\n${link}`);
    };
  }

  // ---------- linkler ----------
  openHash() {
    const h = location.hash;
    if (!h || h.length < 3) return false;
    history.replaceState(null, "", location.pathname + location.search);
    const r = decodeLink(h);
    if (!r.ok) {
      store.update("stats", s => { s.linksBroken++; });
      this.show("home");
      this.openSheet(`<div class="h2">Link açılamadı</div><p class="muted"></p><button class="btn primary block" data-act="close-sheet">Ana sayfa</button>`);
      $("sheet-body").querySelector("p").textContent = ERR_TR[r.err] || ERR_TR.format;
      return true;
    }
    if (r.type === "endless") { this.show("home"); this.toast("Sonsuz mod bir sonraki sürümde geliyor"); return true; }
    store.update("stats", s => { s.challengesOpened++; });
    let target = r, race = null;
    if (r.type === "race") { target = r.ref; race = r.result; }
    if (target.type === "endless") { this.show("home"); this.toast("Sonsuz mod bir sonraki sürümde geliyor"); return true; }
    this.openChallenge(target, race);
    return true;
  }
  openChallenge(t, race) {
    let L, title, kind, start;
    if (t.type === "book") {
      L = this.bookLevel(t.num); title = `Bölüm ${t.num}`; kind = "Kitaptan bir bölüm";
      start = () => this.playBook(t.num, { timerOnStart: true, resume: false, race });
    } else if (t.type === "daily") {
      const { dn, pn, practice } = this.today();
      L = this.dailyLevel(t.num); title = `Günlük #${t.num}`; kind = "Günlük bulmaca";
      start = () => this.playDaily(t.num, t.num === pn ? { dn, practice, timerOnStart: true, resume: false, race } : { timerOnStart: true, resume: false, race });
    } else {
      L = colorize(t.level); title = L.meta.title ? `“${L.meta.title}”` : "Özel bölüm"; kind = "Özel bölüm";
      const code = levelCode(L, L.meta.title);
      start = () => this.playCustom(L, code, L.meta.title, { timerOnStart: true, resume: false, race });
    }
    const who = race && race.name ? race.name : "";
    $("ch-avatar").textContent = (who || "V").slice(0, 1).toLocaleUpperCase("tr");
    $("ch-from").textContent = who ? `${who} sana bir bölüm gönderdi` : race ? "Bir arkadaşın sana bölüm gönderdi" : kind;
    $("ch-name").textContent = title;
    $("ch-quote").textContent = race ? "Seni geçebilir misin?" : "Bunu çözebilir misin?";
    const facts = $("ch-facts");
    facts.innerHTML = `<span class="chip">${L.w}×${L.h}</span><span class="chip">${L.arrows.length} ok</span><span class="chip">${levelTypes(L)}</span><span class="chip" id="ch-diff" hidden></span>`;
    const st = store.get("settings");
    const svg = $("ch-board");
    new Board(svg, L, { cb: st.colorblind, eyes: false });
    svg.style.width = ""; svg.style.height = "";
    svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
    const res = $("ch-result");
    res.innerHTML = (race ? `<div class="eyebrow"></div><div class="row"><b></b></div>` : "") + `<div class="row cap" id="ch-verify" style="gap:6px;color:var(--text-2)">Çözücü kontrol ediyor</div>`;
    if (race) {
      res.querySelector(".eyebrow").textContent = "Gönderenin sonucu";
      res.querySelector("b").textContent = `${race.misses} hata · ${race.undos} geri al · ${race.hints} ipucu · ${fmtTime(race.sec)}`;
    }
    const btn = $("ch-start");
    btn.disabled = false; btn.textContent = "Başla · 3 canın var";
    btn.onclick = start;
    this.show("challenge");
    verifyInWorker(L, 900).then((v) => {
      const el = $("ch-verify"); if (!el) return;
      if (v.status === "solvable") {
        el.style.color = "var(--ok)"; el.innerHTML = `<svg style="width:16px;height:16px"><use href="#i-ok"/></svg>Çözülebilir olduğu doğrulandı`;
        if (v.difficulty) { const d = $("ch-diff"); d.hidden = false; d.textContent = v.difficulty.label; }
      } else if (v.status === "unsolvable") {
        el.style.color = "var(--bad)"; el.innerHTML = `<svg style="width:16px;height:16px"><use href="#i-bad"/></svg>Bu bölüm çözülemiyor`;
        btn.disabled = true; btn.textContent = "Bu bölüm çözülemiyor";
      } else { el.style.color = "var(--warn)"; el.innerHTML = `<svg style="width:16px;height:16px"><use href="#i-unk"/></svg>Doğrulanamadı · yine de oynayabilirsin`; }
    });
  }

  // ---------- alt sayfa ----------
  openSheet(html) { $("sheet-body").innerHTML = html; $("sheet").hidden = false; this.syncTrap(); }
  closeSheet(quiet) { if ($("sheet").hidden) return; $("sheet").hidden = true; if (!quiet) this.syncTrap(); }
  isStandalone() { return (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true; }
  renderInstallCard() {
    const el = $("home-install"); if (!el) return;
    const st = store.get("install");
    el.hidden = this.isStandalone() || st.installed || st.dismissed;
  }
  async installNow() {
    const p = this.deferredInstall;
    if (!p) { this.openInstallSteps(); return; }
    this.deferredInstall = null;
    try { p.prompt(); const r = await p.userChoice; if (r && r.outcome === "accepted") store.update("install", v => { v.installed = true; }); } catch { this.openInstallSteps(); }
    this.renderInstallCard();
  }
  openInstallSteps(plat) {
    plat = plat || (/iphone|ipad|ipod/i.test(navigator.userAgent) ? "ios" : "android");
    const ios = plat === "ios";
    const done = this.isStandalone() ? `<p class="small" style="color:var(--brand)"><b>Tamam:</b> Vamoose şu an ana ekrandan açık.</p>` : "";
    const steps = ios
      ? `<ol class="steps"><li>Bu sayfayı <b>Safari</b>’de aç.</li><li>Alttaki <b>Paylaş</b> düğmesine dokun.</li><li>Listeyi kaydır, <b>Ana Ekrana Ekle</b>’yi seç.</li><li>Sağ üstte <b>Ekle</b>’ye dokun.</li></ol>`
      : `${this.deferredInstall ? `<button class="btn primary block" data-act="install">Oyunu yükle</button><p class="cap muted">Düğme çalışmazsa aşağıdaki adımları izle.</p>` : ""}
         <ol class="steps"><li>Bu sayfayı <b>Chrome</b> ya da <b>Brave</b>’de aç.</li><li>Köşedeki <b>⋮</b> menüye dokun.</li><li><b>Uygulamayı yükle</b> ya da <b>Ana ekrana ekle</b>’yi seç.</li><li>Açılan pencerede <b>Yükle</b> / <b>Ekle</b>’ye dokun.</li></ol>`;
    this.openSheet(`<div class="sheet-h"><div class="h2">Ana ekrana ekle</div><button class="icon-btn" aria-label="Kapat" data-act="close-sheet"><svg><use href="#i-close"/></svg></button></div>
      ${done}<div class="seg2" role="tablist"><button class="btn ${ios ? "on" : ""}" data-plat="ios" role="tab" aria-selected="${ios}">iPhone</button><button class="btn ${!ios ? "on" : ""}" data-plat="android" role="tab" aria-selected="${!ios}">Android</button></div>
      ${steps}<p class="cap muted">Ana ekrandan açınca tam ekran olur, internetsiz de oynarsın.</p>`);
    this._installOpen = true;
    $("sheet-body").onclick = (e) => { const b = e.target.closest("[data-plat]"); if (b) this.openInstallSteps(b.dataset.plat); };
  }
  openSettings() {
    this._installOpen = false;
    const s = store.get("settings"), save = store.get("save");
    const T = (k, label) => `<button class="toggle" role="switch" aria-checked="${!!s[k]}" data-k="${k}"><span>${label}</span><span class="sw"></span></button>`;
    this.openSheet(`<div class="sheet-h"><div class="h2">Ayarlar</div><button class="icon-btn" aria-label="Kapat" data-act="close-sheet"><svg><use href="#i-close"/></svg></button></div>
      ${this.isStandalone() ? "" : `<button class="toggle" data-act="install-steps"><span>Ana ekrana ekle</span><svg style="width:20px;height:20px;transform:rotate(180deg);color:var(--text-3)"><use href="#i-back"/></svg></button>`}
      ${T("sound", "Ses")}${T("haptics", "Titreşim")}${T("eyes", "Ok gözleri")}${T("colorblind", "Renk körlüğü modu")}${T("reduceMotion", "Hareketi azalt")}
      <label class="small muted" for="set-name">Adın (düello linkinde görünür, en fazla 12 harf)</label>
      <input class="field" id="set-name" maxlength="12" autocomplete="off" placeholder="İsteğe bağlı">
      <p class="cap muted">Vamoose v${CONFIG.VERSION} · Reklam yok, hesap yok. Kayıtların yalnızca bu telefonda.</p>`);
    $("set-name").value = save.name || "";
    $("set-name").oninput = (e) => store.update("save", v => { v.name = e.target.value.trim().slice(0, 12); });
    $("sheet-body").onclick = (e) => {
      const b = e.target.closest(".toggle[data-k]"); if (!b) return;
      const k = b.dataset.k;
      const v = store.update("settings", x => { x[k] = !x[k]; });
      b.setAttribute("aria-checked", !!v[k]);
      this.applySettings();
    };
  }
}

const app = new App();
window.vamoose = app;
app.init();
if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register("sw.js").catch(() => {});
