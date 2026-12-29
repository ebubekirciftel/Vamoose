// Vamoose v0.3.0 — uygulama: ekranlar, ilerleme, günlük, Yılan Ustası, tema, linkler, paylaşım, rapor.
import { decodeLink, encodeResult, ERR_TR } from "./codec.js";
import { colorize } from "./generator.js";
import { decodePack } from "./pack.js";
import { dayNumber, weekdayOf, dateOf } from "./daily.js";
import { heartsFor } from "./rules.js";
import { verifyInWorker } from "./verify.js";
import { rate } from "./calibrate.js";
import { CONFIG, UNLOCK_ALL } from "./config.js";
import { LANGS, LANG, curLang, startI18n, tx } from "./i18n.js";
import { store, codeHash } from "./store.js";
import { Game, starsFor } from "./game.js";
import { Creator, levelCode } from "./creator.js";
import { loadBank, pickBoard } from "./bank.js";
import { Board } from "./board.js";
import { PRESETS, fmtTime, baseUrl, dailyCard, shareText, copyText, softBreak } from "./share.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const BOOK_N = 50;         // Kitap 1 "İlk Kıvrım" (v0.4.3: en iyi 50 bölüm)
const TUT_N = 3;           // Kitap I öğretici bölüm sayısı (v0.4.3: 5 -> 3)
let DUGUM_N = 5;           // Kitap II "Düğüm": dugum.json yüklendiğinde bölüm sayısından ayarlanır
const EXPERT_N = 50;       // "Yılan Ustası" (v0.4.3: en iyi 50 bölüm)
const USTA2_N = 75;        // Yılan Ustası II (Efsane I kilidi; usta2.json yüklenmemişse)
const BOOK_NAME = "İlk Kıvrım", DUGUM_NAME = "Düğüm", EXPERT_NAME = "Yılan Ustası";
// v0.4.2: Yılan Ustası II (Makas). Bölümler usta2.json'dan (gen3 üreteci) gelir, ilerleme save.usta2Max + "U2_" kayıtları.
const USTA2_COACH = {
  1: "Makas: yılan bu kareye gelince kalın okun yönüne döner. Yılan çıkınca makas ince oka geçer. Sıra önemli!",
};
const EFSANE_COACH = {
  1: "Portal: yılanın yolu bir portala girerse aynı harfli eşinden çıkar ve aynı yönde devam eder.",
  26: "Bomba yılan: sayacı her hamlede 1 azalır. 0 olmadan onu çıkar!",
  51: "Efsane karma: portal, bomba, makas, kapı ve taş bir arada.",
};
// Ortak: dugum biçimli bölümü (Düğüm, Usta II, Efsane, Günlük) tahta bölümüne çevirir
const boardOf = (lv, title) => ({
  v: 1, w: lv.w, h: lv.h,
  arrows: lv.snakes.map((s, id) => ({ id, cells: s.cells, dir: s.dir, type: "normal", color: s.color ?? (id % 6), keyColor: null, lc: null, ...(s.timer > 0 ? { timer: s.timer } : {}) })),
  floor: [],
  dugum: { channels: lv.channels || [], rocks: lv.rocks || [], switches: lv.switches || [], portals: lv.portals || [] },
  meta: { title, author: "", gen: 6 }
});
const DUGUM_COACH = {
  1: "Şalterden geçen yılan kapıyı açıp kapatır.",
  11: "Alttaki destek çıkınca taş aşağı düşer. Taşa basılı tut, nereye düşeceğini gör. İlk çıkmaz ücretsiz.",
  21: "Kapalı kapı taşı tutar; kapı açılınca üstündeki taş aşağı düşer.",
};
// Logo sayfasındaki liste config.js'te (YAKINDA). Liste değişince YAKINDA_REV artar, logoda nokta + ışık yeniden görünür.
const YAKINDA_REV = CONFIG.YAKINDA_REV;
const COACH = {
  1: "Bir yılana dokun: başının önü boşsa kayıp gider.",
  2: "Önü kapalı yılan çıkamaz. Önce yolunu kesen yılanı çıkar.",
  3: "Yılan yalnızca başının (gözlerinin) baktığı yöne gider. Son öğretici bölüm: bundan sonra her çarpma 1 can.",
  7: "Tahta büyüdü. Gerekirse iki parmakla yakınlaştır.",
};
// hazır bölümler: v0.3.0 sıkı paket (pack.js) -> komşu yılanlar farklı renk
const unpack = (c) => { const r = decodePack(c); return r.ok ? colorize(r.level) : null; };
const labelOfSec = (t) => t < 45 ? "Kolay" : t < 150 ? "Orta" : t < 300 ? "Zor" : "Çılgın";
const sizeOf = (L) => `${L.w}×${L.h} · ${L.arrows.length} yılan`;
// v0.4.3: ay ve gün adları seçili dilde (Intl); 1 Ocak 2024 Pazartesi
const DAYS = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(LANG, { weekday: "short", timeZone: "UTC" }).replace(".", ""));

function decodeCode(code) {
  const r = decodeLink("#L=" + code);
  if (!r.ok) return null;
  return colorize(r.level);
}
const levelTypes = (L) => L.arrows.some(a => a.type === "lock") ? "Kilit" : (L.floor || []).length ? "Ayna" : "Klasik";
const better = (a, b) => !b || a.heartsSpent < b.heartsSpent || (a.heartsSpent === b.heartsSpent && (a.moves < b.moves || (a.moves === b.moves && a.sec < b.sec)));
const recStr = (r) => `${r.heartsSpent} can · ${r.moves} hamle · ${fmtTime(r.sec)}`;
const starsSvg = (n) => [0, 1, 2].map(i => `<svg><use href="#i-star${i < n ? "" : "-off"}"/></svg>`).join("");
const raceScore = (r) => [r.misses + r.undos, r.hints, r.sec];
const fmtDate = (dn) => { const d = dateOf(dn, CONFIG.DAY1); return new Date(Date.UTC(d.y, d.m, d.d)).toLocaleDateString(LANG, { day: "numeric", month: "long", timeZone: "UTC" }); };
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
    // "Telefonla aynı": telefonun koyu/açık ayarı değişince anında uygula
    this._mq = matchMedia("(prefers-color-scheme: dark)");
    const onMq = () => { if (store.get("settings").theme === "system") this.applyTheme(); };
    this._mq.addEventListener ? this._mq.addEventListener("change", onMq) : this._mq.addListener(onMq);
    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-act]"); if (!b) return;
      if (b.id === "home-continue" || b.id === "home-dugum-continue") e.stopPropagation();
      this.act(b.dataset.act, b);
    });
    $("ds-seg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) this.renderDailyShare(+b.dataset.cb === 1); });
    window.addEventListener("popstate", () => this.back());
    this.deferredInstall = null;
    window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); this.deferredInstall = e; this.renderInstallCard(); });
    window.addEventListener("appinstalled", () => { store.update("install", v => { v.installed = true; }); this.deferredInstall = null; this.renderInstallCard(); if (!$("sheet").hidden && this._installOpen) this.closeSheet(); });
    this._ignore = 0;
    window.addEventListener("hashchange", () => this.openHash());
    // logo sayfası: yalnızca arka plana dokununca kapanır (sayfanın içindeki dokunuşlar kapatmaz)
    $("about").addEventListener("click", (e) => { if (e.target === $("about")) this.closeAbout(); });
    $("sheet").addEventListener("click", (e) => { if (e.target === $("sheet")) this.closeSheet(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (!$("about").hidden) this.closeAbout(); else if (!$("sheet").hidden) this.closeSheet(); } });
  }
  async init() {
    try {
      const get = (u) => fetch(u).then(r => { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });
      const [lv, dl, dg] = await Promise.all([get("levels.json"), get("gunluk.json"), get("dugum.json")]);
      if (!lv || !Array.isArray(lv.levels) || !lv.levels.length || !dl || !Array.isArray(dl.levels) || !dl.levels.length) throw new Error("data");
      this.levelMeta = lv.levels;
      this.levelCodes = lv.levels.map(l => l.code);
      this.dailyLevels = dl.levels;
      this.dugumLevels = (dg && Array.isArray(dg.levels)) ? dg.levels : [];
      if (this.dugumLevels.length) DUGUM_N = this.dugumLevels.length;
      this._get = get;
    } catch (e) {
      // ağ yok ve önbellek de yoksa: boş ana sayfa yerine açık bir hata + yeniden dene
      $("boot").hidden = false;
      $("boot-retry").onclick = () => { $("boot").hidden = true; this.init(); };
      return;
    }
    $("boot").hidden = true;
    this.book = [];
    this.track();
    if (!this.openHash()) this.show("home");
  }
  // Rapor için: açılan gün numaraları, ilk açılış, ana ekrandan açılma
  track() {
    const { dn } = this.today();
    store.update("stats", s => {
      if (!s.firstOpen) s.firstOpen = Date.now();
      if (!s.opened.includes(dn)) s.opened.push(dn);
      if (this.isStandalone()) s.standaloneSeen = true;
    });
  }
  levelStat(key, fn) { store.update("levels", L => { const x = L[key] || { w: 0, l: 0, s: 0, t: 0, h: 0, hi: 0, u: 0, sk: 0, m: 0 }; fn(x); L[key] = x; }); }
  bookLevel(n) { return this.book[n] || (this.book[n] = unpack(this.levelCodes[n - 1])); }
  async loadExpert() {
    if (this.expertMeta) return true;
    try { const ex = await this._get("expert.json"); if (!ex || !Array.isArray(ex.levels) || !ex.levels.length) throw 0; this.expertMeta = ex.levels; this.expert = []; return true; }
    catch { this.toast("Yılan Ustası yüklenemedi · internete bağlanıp tekrar dene", 2600); return false; }
  }
  async loadUsta2() {
    if (this.usta2Levels) return true;
    try { const u = await this._get("usta2.json"); if (!u || !Array.isArray(u.levels) || !u.levels.length) throw 0; this.usta2Levels = u.levels; return true; }
    catch { this.toast("Usta II yüklenemedi · internete bağlanıp tekrar dene", 2600); return false; }
  }
  async loadEfsane() {
    if (this.efsaneLevels) return true;
    try { const u = await this._get("efsane1.json"); if (!u || !Array.isArray(u.levels) || !u.levels.length) throw 0; this.efsaneLevels = u.levels; return true; }
    catch { this.toast("Efsane yüklenemedi · internete bağlanıp tekrar dene", 2600); return false; }
  }
  efsaneUnlocked() { return UNLOCK_ALL || (store.get("save").usta2Max || 0) >= (this.usta2Levels ? this.usta2Levels.length : USTA2_N); }
  async openEfsane() {
    if (!this.efsaneUnlocked()) { this.toast("Efsane I, Usta II bitince açılır", 2600); return; }
    if (!(await this.loadEfsane())) return; this.renderBook("efsane"); this.show("book");
  }
  playEfsane(n, extra = {}) {
    const lv = this.efsaneLevels && this.efsaneLevels[n - 1];
    if (!lv) { this.toast("Efsane bölümü yüklenemedi"); return; }
    this.game.start({
      mode: "efsane", ref: "E1_" + n, hash: "e1_" + n, n,
      level: boardOf(lv, "Efsane I · " + n), dugumLevel: lv,
      title: "Efsane I · " + n, sub: "Efsane I · " + lv.group + " · " + lv.w + "×" + lv.h,
      par: 0, hearts: 3, tutorial: false, coach: EFSANE_COACH[n] || null, ...extra
    });
    this.show("game");
  }
  // Yayın kilitleri: Kitap II ve Usta I, Kitap I bitince; Usta II, Usta I bitince; Efsane I, Usta II bitince açılır.
  dugumUnlocked() { return UNLOCK_ALL || store.get("save").maxLevel >= BOOK_N; }
  usta2Unlocked() { return UNLOCK_ALL || (store.get("save").expertMax || 0) >= EXPERT_N; }
  async openDugum() {
    if (!this.dugumUnlocked()) { this.toast(`Kitap II: Düğüm, ${BOOK_NAME}’ın ${BOOK_N} bölümü bitince açılır`, 2600); return; }
    this.renderBook("dugum"); this.show("book");
  }
  async openUsta2() {
    if (!this.usta2Unlocked()) { this.toast(`Usta II, Usta I’in ${EXPERT_N} bölümü bitince açılır`, 2600); return; }
    if (!(await this.loadUsta2())) return; this.renderBook("usta2"); this.show("book");
  }
  playUsta2(n, extra = {}) {
    const lv = this.usta2Levels && this.usta2Levels[n - 1];
    if (!lv) { this.toast("Usta II bölümü yüklenemedi"); return; }
    const boardLevel = {
      v: 1, w: lv.w, h: lv.h,
      arrows: lv.snakes.map((s, id) => ({ id, cells: s.cells, dir: s.dir, type: "normal", color: s.color ?? (id % 6), keyColor: null, lc: null })),
      floor: [],
      dugum: { channels: lv.channels || [], rocks: lv.rocks || [], switches: lv.switches || [] },
      meta: { title: `Usta II · ${n}`, author: "", gen: 5 }
    };
    this.game.start({
      mode: "usta2", ref: "U2_" + n, hash: "u2_" + n, n,
      level: boardLevel, dugumLevel: lv,
      title: `Usta II · ${n}`, sub: `Usta II · ${lv.group} · ${lv.w}×${lv.h}`,
      par: 0, hearts: 3, tutorial: false, coach: USTA2_COACH[n] || null, ...extra
    });
    this.show("game");
  }
  expertLevel(n) { return this.expert[n] || (this.expert[n] = unpack(this.expertMeta[n - 1].code)); }
  expertUnlocked() { return UNLOCK_ALL || store.get("save").maxLevel >= BOOK_N; }
  today() {
    const dn = dayNumber(Date.now(), CONFIG.DAY1);
    // yayından önce (dn < 1) deneme günlüğü. v0.3.0: deneme günleri de seriyi sayar.
    // Havuz haftanın gününe göre dizili (Pzt orta zorluk, Paz en zor): gün -> (dn-1) mod havuz.
    const N = this.dailyLevels ? this.dailyLevels.length : 366;
    const pn = ((dn - 1) % N + N) % N + 1;
    return { dn, pn, practice: dn < 1 };
  }
  dailyLevel(pn) { const d = this.dailyLevels && this.dailyLevels[pn - 1]; return d ? boardOf(d, "Günlük #" + pn) : null; }
  dailyDiff(d) { return d.w >= 22 ? "Çılgın" : "Zor"; }
  dailyHash(pn) { return "gk" + pn; }

  // ---------- ekran yönetimi ----------
  isScreen(s) { return this.screen === s; }
  show(name) {
    if (this.screen === "game" && name !== "game") this.game.stop();
    if (this.screen === "creator" && name !== "creator") this.creator.close();
    this.screen = name;
    $("about").hidden = true;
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
    const need = this.screen !== "home" || !$("sheet").hidden || !$("about").hidden;
    const has = !!(history.state && history.state.vt);
    if (need && !has) { if (this._ignore > 0) { setTimeout(() => this.syncTrap(), 60); return; } history.pushState({ vt: 1 }, ""); }
    else if (!need && has) { this._ignore = (this._ignore || 0) + 1; history.back(); }
  }
  isMidLevel() {
    const g = this.game;
    return this.screen === "game" && g.active && g.S && !g.S.over && g.spec.mode !== "test" && (g.S.taps > 0 || g.log.length > 0);
  }
  parentScreen() {
    if (this.screen === "book" && this.bookFromSeries) return "series:" + this.bookFromSeries;
    if (this.screen === "game") { const m = this.game.spec && this.game.spec.mode; return m === "test" ? "creator" : m === "book" ? "book" : m === "dugum" ? "dugum" : m === "expert" ? "expert" : m === "usta2" ? "usta2" : m === "efsane" ? "efsane" : "home"; }
    return "home";
  }
  goParent() {
    const p = this.parentScreen();
    if (p === "creator") this.openCreator();
    else if (p === "book") { this.renderBook("book"); this.show("book"); }
    else if (p === "dugum") { this.renderBook("dugum"); this.show("book"); }
    else if (p === "expert") { this.renderBook("expert"); this.show("book"); }
    else if (p === "usta2") { this.renderBook("usta2"); this.show("book"); }
    else if (p === "efsane") { this.renderBook("efsane"); this.show("book"); }
    else if (p && p.startsWith("series:")) this.renderSeries(p.slice(7));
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
    if ($("about") && !$("about").hidden) { this.closeAbout(); this.syncTrap(); return; }
    if (this.screen === "game" && !$("g-nohearts").hidden) { this.game.doRestart(true); $("g-nohearts").hidden = true; this.syncTrap(); return; }
    if (this.isMidLevel()) { this.confirmLeave(); this.syncTrap(); return; }
    if (this.screen !== "home") { this.goParent(); this.syncTrap(); }
  }
  act(a) {
    switch (a) {
      case "home": this.show("home"); break;
      case "settings": this.openSettings(); break;
      case "book": this.renderBook("book"); this.show("book"); break;
      case "dugum": this.openDugum(); break;
      case "continue-dugum": if (!this.dugumUnlocked()) { this.openDugum(); break; } this.playDugum(Math.min(DUGUM_N, (store.get("save").dugumMax || 0) + 1)); break;
      case "expert": this.openExpert(); break;
      case "usta2": this.openUsta2(); break;
      case "efsane": this.openEfsane(); break;
      case "series-books": this.renderSeries("books"); break;
      case "series-usta": this.renderSeries("usta"); break;
      case "series-efsane": this.renderSeries("efsane"); break;
      case "series-back": this.renderSeries(this.seriesFrom || "books"); break;
      case "hints": this.toast("İpucu: " + store.get("save").hints + " adet · 5 kusursuz bölümde +1", 2600); break;
      case "soon": this.toast("Yakında", 1600); break;
      case "continue": this.playBook(Math.min(BOOK_N, store.get("save").maxLevel + 1)); break;
      case "daily": this.openDaily(); break;
      case "creator": store.update("stats", s => { s.creatorOpens++; }); this.openCreator(); break;
      case "duel": this.renderDuel(); this.show("list"); break;
      case "mylevels": this.renderMine(); this.show("list"); break;
      case "leave-game": if (this.isMidLevel()) this.confirmLeave(); else this.goParent(); break;
      case "close-sheet": this.closeSheet(); break;
      case "install": this.installNow(); break;
      case "install-steps": this.openInstallSteps(); break;
      case "about": this.openAbout(); break;
      case "close-about": this.closeAbout(); break;
      case "share-app": this.share(`Vamoose: yılana dokun, yolu açıksa kaçar. Her gün yeni bir bulmaca.\n${baseUrl()}`); break;
      case "report": this.copyReport(); break;
      case "reload": location.reload(); break;
      case "install-dismiss": store.update("install", v => { v.dismissed = true; }); this.renderInstallCard(); this.toast("Ayarlar’dan istediğin zaman ekleyebilirsin"); break;
    }
  }
  toast(msg, ms = 1800) {
    const t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(this._t); this._t = setTimeout(() => { t.hidden = true; }, ms);
  }
  // Tema: "normal" (lacivert), "night" (gece: antrasit), "siyah" (OLED #000), "system" (telefonla aynı; Siyah'a düşmez)
  themeNow() {
    const t = store.get("settings").theme;
    if (t === "siyah") return "siyah";
    return t === "night" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches) ? "night" : "normal";
  }
  applyTheme() {
    const now = this.themeNow(), root = document.documentElement;
    const was = root.dataset.theme || "normal";
    if (now === "night" || now === "siyah") root.dataset.theme = now; else delete root.dataset.theme;
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = now === "siyah" ? "#000000" : now === "night" ? "#17181c" : "#0a1226";
    if (was !== (root.dataset.theme || "normal")) {
      // açık tahtaları yeni renklerle yeniden çiz
      if (this.game && this.game.board && this.game.S) { this.game.board.build(this.game.S); if (this.game.hintId != null && this.game.S.alive[this.game.hintId]) this.game.board.setHint(this.game.hintId, this.game.S); this.game.drawMinimap(); }
      if (this.creator && this.creator.board && this.screen === "creator") this.creator.render();
    }
  }
  applySettings() {
    this.applyTheme();
    const s = store.get("settings");
    const rm = s.reduceMotion || matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.documentElement.classList.toggle("reduce-motion", rm);
    document.documentElement.classList.toggle("cb", s.colorblind);
  }

  // ---------- ana sayfa ----------
  renderHome() {
    const save = store.get("save"), daily = store.get("daily");
    const doneN = Math.min(save.maxLevel, BOOK_N), done = save.maxLevel >= BOOK_N;
    const dMax = Math.min(save.dugumMax || 0, DUGUM_N);
    const bn = $("home-books-note"); if (bn) bn.textContent = "Kitap I " + doneN + "/" + BOOK_N + " · Kitap II " + dMax + "/" + DUGUM_N;
    const en = $("home-efsane-note"); if (en) en.textContent = this.efsaneUnlocked() ? "Efsane I " + Math.min(save.efsaneMax || 0, this.efsaneLevels ? this.efsaneLevels.length : 75) + "/" + (this.efsaneLevels ? this.efsaneLevels.length : 75) : "Kilitli";
    const un = $("home-usta-note"); if (un) un.textContent = (done || UNLOCK_ALL) ? (save.expertMax ? "Usta I " + save.expertMax + "/" + EXPERT_N : "Usta I") : "Kilitli";
    const { dn, pn, practice } = this.today();
    const streak = this.streakNow();
    $("home-streak").querySelector("span").textContent = streak;
    $("home-streak").classList.toggle("hot", streak > 0);
    $("home-streak").setAttribute("aria-label", `${streak} günlük seri`);
    // tarih ve hafta: cihaz saatinden değil, gün numarasından (TR saatiyle aynı gün)
    $("home-daily-date").textContent = fmtDate(dn);
    $("home-daily-eyebrow").textContent = practice ? "Günlük" : `Günlük #${pn}`;   // v0.3.1: yayın öncesi gün de gerçek günlük gibi (tarih kartta ayrıca görünür); iç mantık (deneme: ipucu verme) aynı
    const res = daily.results[dn];
    $("home-daily-title").textContent = res ? (res.mistakes === 0 ? "Hatasız bitti!" : `${res.mistakes} hatayla bitti`) : "Bugünün bulmacası";
    if (this._dailyDiff?.pn !== pn) this._dailyDiff = { pn, ...(() => { try { const d = this.dailyLevels[pn - 1]; return { label: this.dailyDiff(d), size: d.w + "×" + d.h + " · " + d.snakes.length + " yılan" }; } catch { return { label: "", size: "" }; } })() };
    const dd = $("home-daily-diff"); dd.textContent = this._dailyDiff.label; dd.dataset.l = this._dailyDiff.label;
    $("home-daily-size").textContent = this._dailyDiff.size;
    $("home-daily-cta").textContent = res ? "Kartı paylaş" : "Oyna";
    $("home-hero").classList.toggle("done", !!res);
    const wd = weekdayOf(dn, CONFIG.DAY1);
    $("home-week").innerHTML = DAYS.map((d, i) => {
      const k = dn - wd + i, r = daily.results[k];
      const cls = r ? (r.mistakes === 0 ? "done perfect" : "done") : k < dn ? "miss" : "";
      return `<span class="${cls}${k === dn ? " today" : ""}" title="${fmtDate(k)}">${d}</span>`;
    }).join("");
    const mine = store.get("custom");
    $("home-my-count").textContent = mine.length ? `${mine.length} bölüm` : "Henüz yok";
    $("home-hints").textContent = save.hints;
    this.renderLogoHint();
  }
  // Seri: üst üste bitirilen günlükler (deneme günleri dahil). Bugün ya da dün bitirildiyse seri sürer.
  streakNow() {
    const d = store.get("daily"), { dn } = this.today();
    return d.lastWinDay != null && d.streak > 0 && d.lastWinDay >= dn - 1 && d.lastWinDay <= dn ? d.streak : 0;
  }

  // ---------- kitap (İlk Kıvrım) ve Yılan Ustası: aynı bölüm ekranı ----------
  starRow(st) { return `<span class="st" aria-hidden="true">${"★".repeat(st)}<i>${"★".repeat(3 - st)}</i></span>`; }
  renderSeries(kind) {
    this.seriesFrom = kind;
    const save = store.get("save");
    const dN = (this.dugumLevels && this.dugumLevels.length) || DUGUM_N;
    const exOpen = save.maxLevel >= BOOK_N || UNLOCK_ALL;
    const item = (o) => '<button class="series-item' + (o.soon ? " soon" : "") + '" ' + (o.soon ? 'data-act="soon" aria-disabled="true"' : 'data-act="' + o.act + '"') + ' aria-label="' + o.name + (o.soon ? ", Yakında" : "") + '">' +
        '<span class="ic"><svg><use href="#' + o.icon + '"/></svg></span>' +
        '<span class="series-txt"><b>' + o.name + '</b><span class="small">' + o.note + '</span></span>' +
        (o.soon ? '<span class="soon-badge">Yakında</span>' : '<svg class="chev"><use href="#i-next"/></svg>') +
      '</button>';
    const data = {
      books: ["Kitaplar", "Bir kitap seç", [
        { name: "Kitap I", note: Math.min(save.maxLevel, BOOK_N) + " / " + BOOK_N + " bölüm · " + BOOK_NAME, icon: "i-book", act: "book" },
        { name: "Kitap II: Düğüm", note: this.dugumUnlocked() ? Math.min(save.dugumMax || 0, dN) + " / " + dN + " bölüm · Kapı ve Düşen Taş" : "Kilitli · " + BOOK_NAME + " bitince açılır", icon: "i-book", act: "dugum" },
      ]],
      usta: ["Yılan Ustası", "Bir seri seç", [
        { name: "Usta I", note: exOpen ? (save.expertMax || 0) + " / " + EXPERT_N + " bölüm · 25×25'ten 40×40'a · 2 can" : BOOK_NAME + " bitince açılır", icon: "i-crown", act: "expert" },
        { name: "Usta II", note: this.usta2Unlocked() ? (this.usta2Levels ? Math.min(save.usta2Max || 0, this.usta2Levels.length) + " / " + this.usta2Levels.length + " bölüm · " : "") + "Makas: yön değiştiren kareler" : "Kilitli · Usta I bitince açılır", icon: "i-crown", act: "usta2" },
      ]],
      efsane: ["Efsane", "Gerçek ustalar için", [
        { name: "Efsane I", note: this.efsaneUnlocked() ? (this.efsaneLevels ? Math.min(save.efsaneMax || 0, this.efsaneLevels.length) + " / " + this.efsaneLevels.length + " bölüm · " : "") + "Portal ve Bomba Yılan" : "Kilitli · Usta II bitince açılır", icon: "i-star", act: "efsane" },
      ]],
    }[kind];
    $("list-title").textContent = data[0];
    $("list-sub").textContent = data[1];
    $("list-body").innerHTML = '<div class="series-list">' + data[2].map(item).join("") + '</div>';
    this.show("list");
  }
  renderBook(mode = this.bookMode || "book") {
    this.bookMode = mode;
    const save = store.get("save"), ex = mode === "expert", ef = mode === "efsane", u2 = mode === "usta2", dg = mode === "dugum" || u2 || ef;
    const N = ef ? this.efsaneLevels.length : u2 ? this.usta2Levels.length : dg ? DUGUM_N : ex ? EXPERT_N : BOOK_N;
    const max = ef ? (save.efsaneMax || 0) : u2 ? (save.usta2Max || 0) : dg ? (save.dugumMax || 0) : ex ? save.expertMax : save.maxLevel;
    const P = ef ? "E1_" : u2 ? "U2_" : dg ? "K2_" : ex ? "X" : "B";
    let stars = 0; for (let n = 1; n <= N; n++) { const r = save.records[P + n]; if (r) stars += r.stars; }
    this.bookFromSeries = ef ? "efsane" : u2 ? "usta" : dg ? "books" : ex ? "usta" : "books";
    const bb = document.querySelector("#s-book .top [data-act]"); if (bb) bb.dataset.act = "series-back";
    $("book-title").textContent = ef ? "Efsane I" : u2 ? EXPERT_NAME + " · Usta II" : dg ? "Kitap II: " + DUGUM_NAME : ex ? EXPERT_NAME + " · Usta I" : "Kitap I · " + BOOK_NAME;
    $("book-sub").textContent = ef
      ? `${Math.min(max, N)} / ${N} bölüm · ★ ${stars} / ${N * 3} · Portal, Bomba Yılan, Makas, Kapı ve Düşen Taş · ücretsiz Geri al`
      : u2
      ? `${Math.min(max, N)} / ${N} bölüm · ★ ${stars} / ${N * 3} · Makas, Kapı ve Düşen Taş · ücretsiz Geri al`
      : dg
      ? `${Math.min(max, N)} / ${N} bölüm · ★ ${stars} / ${N * 3} · Kapı ve Düşen Taş · çıkmazda Çıkmazdan dön`
      : ex ? `${Math.min(max, N)} / ${N} bölüm · ★ ${stars} / ${N * 3} · 2 can · tek bölümlerde 1 ipucu, çiftlerde ipucu yok · iki parmakla yakınlaştır`
      : `${Math.min(max, N)} / ${N} bölüm · ★ ${stars} / ${N * 3} · hatasız ve ipuçsuz bitir, 3 yıldız al`;
    const next = max + 1;
    $("book-grid").innerHTML = Array.from({ length: N }, (_, i) => {
      const n = i + 1, r = save.records[P + n];
      const locked = !UNLOCK_ALL && n > next;
      const skipped = !ex && !dg && !r && (save.skipped || []).includes(n);
      const side = ex ? (this.expertMeta[i] ? `${this.expertMeta[i].w}×${this.expertMeta[i].h}` : "") : "";
      const dlv = ef ? this.efsaneLevels[i] : u2 ? this.usta2Levels[i] : dg && this.dugumLevels ? this.dugumLevels[i] : null;
      const tag = dg
        ? (dlv && dlv.tutorial ? "öğretici" : dlv ? `${dlv.group} · ${dlv.w}×${dlv.h}` : "")
        : skipped ? "atlandı" : ex ? (n === 1 || n % 10 === 1 || n === N ? side : "") : n <= TUT_N ? "öğretici" : n % 10 === 1 ? `${this.levelMeta[i].w}×${this.levelMeta[i].w}` : n === BOOK_N ? "final" : "";
      return `<button class="lvl${n === next ? " next" : ""}${locked ? " locked" : ""}" data-n="${n}" ${locked ? "disabled aria-disabled=true" : ""} aria-label="Bölüm ${n}${r ? ", " + r.stars + " yıldız" : ""}">${n}${r ? this.starRow(r.stars) : ""}${tag && !r ? `<span class="tag">${tag}</span>` : ""}</button>`;
    }).join("");
    $("book-grid").onclick = (e) => { const b = e.target.closest(".lvl"); if (b && !b.disabled) (ef ? this.playEfsane(+b.dataset.n) : u2 ? this.playUsta2(+b.dataset.n) : dg ? this.playDugum(+b.dataset.n) : ex ? this.playExpert(+b.dataset.n) : this.playBook(+b.dataset.n)); };
  }
  playDugum(n, extra = {}) {
    const dlv = this.dugumLevels && this.dugumLevels[n - 1];
    if (!dlv) { this.toast("Düğüm bölümü yüklenemedi"); return; }
    const boardLevel = {
      v: 1, w: dlv.w, h: dlv.h,
      arrows: dlv.snakes.map((s, id) => ({ id, cells: s.cells, dir: s.dir, type: "normal", color: s.color ?? (id % 6), keyColor: null, lc: null })),
      floor: [],
      dugum: { channels: dlv.channels, rocks: dlv.rocks },
      meta: { title: `Düğüm ${n}`, author: "", gen: 4 }
    };
    this.game.start({
      mode: "dugum", ref: "K2_" + n, hash: "k2_" + n, n,
      level: boardLevel, dugumLevel: dlv,
      title: `Düğüm ${n}`, sub: `${DUGUM_NAME} · ${dlv.group} · ${dlv.w}×${dlv.h}`,
      par: 0, hearts: 3, tutorial: !!dlv.tutorial, coach: DUGUM_COACH[n] || null, ...extra
    });
    this.show("game");
  }
  playBook(n, extra = {}) {
    const L = this.bookLevel(n), m = this.levelMeta[n - 1] || {};
    const g = Math.ceil(n / 10);
    this.game.start({ mode: "book", ref: "B" + n, hash: codeHash(this.levelCodes[n - 1]), n, level: L, title: `Bölüm ${n}`, sub: `${BOOK_NAME} · ${g}. grup · ${L.w}×${L.h}`,
      par: m.par || m.est || 0, hearts: 3, tutorial: n <= TUT_N, coach: COACH[n], autoHint: n === 1, ...extra });
    this.show("game");
  }
  async openExpert() {
    if (!this.expertUnlocked()) { this.toast(`${EXPERT_NAME}, ${BOOK_NAME}’ın ${BOOK_N} bölümü bitince açılır`, 2600); return; }
    if (!(await this.loadExpert())) return;
    this.renderBook("expert"); this.show("book");
  }
  async playExpert(n, extra = {}) {
    if (!(await this.loadExpert())) return;
    const L = this.expertLevel(n), m = this.expertMeta[n - 1] || {};
    this.game.start({ mode: "expert", ref: "X" + n, hash: codeHash(m.code), n, level: L, title: `Usta ${n}`, sub: `${EXPERT_NAME} · ${L.w}×${L.h} · ${L.arrows.length} yılan`,
      par: m.par || m.est || 0, hearts: 2, hintCap: n % 2 ? 1 : 0, tapGuard: true, coach: n === 1 ? "İki parmakla yakınlaştır, sürükleyerek gez. Sağ alttaki harita nerede olduğunu gösterir." : null, ...extra });
    this.show("game");
  }

  // ---------- günlük ----------
  openDaily() {
    const { dn, pn, practice } = this.today();
    if (store.get("daily").results[dn]) { this.renderDailyShare(store.get("settings").colorblind); this.show("daily-share"); return; }
    this.playDaily(pn, { dn, practice });
  }
  playDaily(pn, o = {}) {
    const d = this.dailyLevels && this.dailyLevels[pn - 1];
    if (!d) { this.toast("Günlük yüklenemedi"); return; }
    const L = boardOf(d, "Günlük #" + pn);
    const coach = "Günlükte can yok, kaybetmek yok: puanın hata sayın. Portal, Bomba Yılan, Makas, Kapı ve Düşen Taş bir arada.";
    const wd = o.dn != null ? ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"][weekdayOf(o.dn, CONFIG.DAY1)] : "";
    this.game.start({ mode: o.dn != null ? "daily" : "daily-old", ref: "D" + pn, hash: this.dailyHash(pn), pn, dn: o.dn, practice: o.practice, noLose: true, level: L, dugumLevel: d, title: o.practice ? `Günlük · ${fmtDate(o.dn)}` : `Günlük #${pn}`,
      sub: `${wd ? wd + " · " : ""}${L.w}×${L.h} · ${this.dailyDiff(d)}`, par: 0, hearts: 3, tapGuard: false, coach, timerOnStart: o.timerOnStart, resume: o.resume, race: o.race });
    this.show("game");
  }
  renderDailyShare(cb) {
    const { dn, pn, practice } = this.today();
    const d = store.get("daily");
    const r = d.results[dn];
    $("ds-title").textContent = practice ? `Günlük · ${fmtDate(dn)} tamam` : `Günlük #${pn} tamam`;
    if (!r) return;
    $("ds-hearts").textContent = r.mistakes;
    $("ds-time").textContent = fmtTime(r.sec);
    $("ds-streak").textContent = this.streakNow();
    $("ds-badge").textContent = r.mistakes === 0 ? "✨ Hatasız!" : r.mistakes <= 2 ? "Çok iyi!" : "Bitti!";
    const text = dailyCard({ n: pn, mistakes: r.mistakes, sec: r.sec, log: r.log, hints: r.hints, streak: practice ? 0 : this.streakNow(), cb, practice });
    this.dsText = text;
    $("ds-bubble").textContent = softBreak(text);
    const now = new Date();
    $("ds-meta").textContent = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")} ✓✓`;
    document.querySelectorAll("#ds-seg button").forEach(b => b.classList.toggle("on", (+b.dataset.cb === 1) === !!cb));
    $("ds-copy").onclick = () => copyText(tx(this.dsText), (m) => this.toast(m));
    $("ds-share").onclick = () => this.share(this.dsText);
  }
  async share(text) {
    const r = await shareText(tx(text), (m) => this.toast(m));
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
        this.levelStat("B" + spec.n, x => { x.sk++; });
        $("g-nohearts").hidden = true;
        this.playBook(spec.n + 1);
      };
    } else { $("nh-skip").hidden = true; $("nh-note").hidden = true; }
    $("nh-hearts").innerHTML = Array.from({ length: this.game.maxHearts }, () => `<svg><use href="#i-heart-broken"/></svg>`).join("");
    $("nh-text").textContent = `Tekrar dene deyince bölüm baştan kurulur, ${this.game.maxHearts} canın yine dolu olur.`;
    this.levelStat(this.statKey(spec), x => { x.l++; x.h += this.game.maxHearts; x.hi += this.game.S.hintsUsed; x.u += this.game.S.undos; });
    void log;
  }
  statKey(spec) { return spec.mode === "efsane" ? "E1_" + spec.n : spec.mode === "book" ? "B" + spec.n : spec.mode === "dugum" ? "K2_" + spec.n : spec.mode === "usta2" ? "U2_" + spec.n : spec.mode === "expert" ? "X" + spec.n : spec.mode.startsWith("daily") ? "D" + spec.pn : spec.mode === "test" ? "T" : "L"; }
  onWin(spec, res) {
    let prev = null, isRecord = false;
    if (spec.mode === "test") { this.openCreator(); this.creator.toast("Çözdün! Şimdi paylaşabilirsin."); return; }
    this.levelStat(this.statKey(spec), x => { x.w++; x.t = res.sec; x.s = x.s ? Math.min(x.s, res.sec) : res.sec; x.h += res.heartsSpent; x.hi += res.hints; x.u += res.undos; x.m += res.mistakes; });
    if (spec.mode === "daily") {
      // günlük: kaybetmek yok, puan = hata sayısı. Yalnızca ilk bitiş kaydedilir. Deneme günü ipucu/seri vermez.
      let bonus = 0;
      store.update("daily", d => {
        if (d.results[spec.dn]) return;
        d.results[spec.dn] = { mistakes: res.mistakes, sec: res.sec, hints: res.hints, log: res.log, practice: !!spec.practice };
        // seri: dün de bitirildiyse +1, yoksa 1'den başlar (deneme günleri de sayılır; v0.2.2'de hep 0 kalıyordu)
        d.streak = d.lastWinDay != null && d.lastWinDay === spec.dn - 1 && d.streak > 0 ? d.streak + 1 : 1;
        d.lastWinDay = spec.dn; d.best = Math.max(d.best, d.streak);
        if (!d.wins.includes(spec.dn)) d.wins.push(spec.dn);
        if (spec.practice || spec.dn < 1) return;          // deneme günü ipucu vermez
        bonus = 1 + (d.streak === 7 ? 1 : 0) + (d.streak === 30 ? 3 : 0);
      });
      if (bonus) { store.update("save", s => { s.hints += bonus; }); this.toast(`Günlük tamam: +${bonus} ipucu`); }
      if (!spec.race) { this.renderDailyShare(store.get("settings").colorblind); this.show("daily-share"); return; }
    }
    const recKey = spec.mode === "efsane" ? "E1_" + spec.n : spec.mode === "book" ? "B" + spec.n : spec.mode === "dugum" ? "K2_" + spec.n : spec.mode === "usta2" ? "U2_" + spec.n : spec.mode === "expert" ? "X" + spec.n : spec.mode.startsWith("daily") ? "D" + spec.pn : "L" + codeHash(spec.code || "");
    const oldKey = spec.code ? "L" + spec.code.slice(0, 24) : null;           // v0.2.1 anahtarı (göç)
    store.update("save", s => {
      prev = s.records[recKey] || (oldKey && s.records[oldKey]) || null;
      const last = { misses: res.misses, undos: res.undos, hints: res.hints, sec: res.sec };
      if (better(res, prev)) { s.records[recKey] = { stars: Math.max(res.stars, prev ? prev.stars : 0), heartsSpent: res.heartsSpent, moves: res.moves, sec: res.sec, last }; isRecord = !!prev; }
      else s.records[recKey] = { ...prev, stars: Math.max(prev.stars, res.stars), last };
      if (oldKey && oldKey !== recKey) delete s.records[oldKey];
      if (spec.mode === "dugum" && spec.n <= (s.dugumMax || 0) + 1) s.dugumMax = Math.max(s.dugumMax || 0, spec.n);
      if (spec.mode === "efsane" && spec.n <= (s.efsaneMax || 0) + 1) s.efsaneMax = Math.max(s.efsaneMax || 0, spec.n);
      if (spec.mode === "usta2" && spec.n <= (s.usta2Max || 0) + 1) s.usta2Max = Math.max(s.usta2Max || 0, spec.n);
      if (spec.mode === "expert" && spec.n <= s.expertMax + 1) s.expertMax = Math.max(s.expertMax, spec.n);
      if (spec.mode === "book") {
        if (spec.n <= s.maxLevel + 1) s.maxLevel = Math.max(s.maxLevel, spec.n);
        if (res.flawless && !s.flawless.includes(spec.n)) {
          s.flawless.push(spec.n); s.flawlessProgress++;
          if (s.flawlessProgress % 5 === 0) { s.hints++; this.toast("5 kusursuz bölüm: +1 ipucu"); }
        }
      }
    });
    this.renderComplete(spec, res, prev, isRecord);
    this.show("complete");
  }
  refOf(spec) { return spec.mode === "efsane" ? "E1=" + spec.n : spec.mode === "book" ? "B=" + spec.n : spec.mode === "dugum" ? "K2=" + spec.n : spec.mode === "usta2" ? "U2=" + spec.n : spec.mode === "expert" ? "X=" + spec.n : spec.mode.startsWith("daily") ? "D=" + spec.pn : "L=" + spec.code; }
  renderComplete(spec, res, prev, isRecord) {
    $("c-eyebrow").textContent = spec.title;
    $("c-stars").innerHTML = starsSvg(res.stars);
    $("c-stars").setAttribute("aria-label", `3 üzerinden ${res.stars} yıldız`);
    // v0.3.5: yıldız süreye değil hata + ipucu toplamına bakar
    $("c-starhint").textContent = spec.tutorial ? "Öğretici bölüm: 3 yıldız" : res.stars === 3 ? "Hatasız ve ipuçsuz: 3 yıldız" : `3 yıldız: hiç hata ve ipucu yok · bu bölümde ${res.misses} hata, ${res.hints} ipucu`;
    $("c-record-wrap").hidden = !isRecord;
    const dailyish = spec.mode.startsWith("daily");
    $("c-hearts").textContent = dailyish ? res.mistakes : res.heartsSpent;
    $("c-hearts-l").textContent = dailyish ? "hata" : "can harcandı";
    $("c-title").textContent = res.mistakes === 0 ? "Kusursuz!" : res.stars >= 2 ? "Tahta temiz!" : "Bitti!";
    const cs = $("s-complete"); cs.classList.remove("party"); void cs.offsetWidth; cs.classList.add("party");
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
      const fill = (el, r) => { el.querySelector("b").textContent = `${r.misses} hata · ${fmtTime(r.sec)}`; el.querySelector("span.cap:not(.muted)").textContent = `${r.undos ? r.undos + " geri al · " : ""}${r.hints} ipucu`; };
      fill(who[0], mine); fill(who[1], them); who[1].querySelector(".muted").textContent = tn;
      race.querySelector(".h2").textContent = w === 1 ? "Sen kazandın!" : w === -1 ? `${tn} kazandı` : "Berabere";
    }
    let sel = 0;
    const line2 = () => {
      const what = spec.mode === "efsane" ? `Efsane I · ${spec.n}` : spec.mode === "book" ? `Bölüm ${spec.n}` : spec.mode === "dugum" ? `Düğüm ${spec.n}` : spec.mode === "usta2" ? `Usta II · ${spec.n}` : spec.mode === "expert" ? `Yılan Ustası ${spec.n}` : spec.mode.startsWith("daily") ? `Günlük #${spec.pn}` : (spec.level.meta.title ? `“${spec.level.meta.title}”` : `${spec.level.arrows.length} ok`);
      return `Vamoose · ${what} · ben: ${res.mistakes ? res.mistakes + " hata" : "hatasız"}, ${fmtTime(res.sec)}`;
    };
    const card = () => `${PRESETS[sel]}\n${line2()}\n${link}`;
    const pr = $("c-presets");
    pr.innerHTML = PRESETS.map((p, i) => `<button class="preset${i === sel ? " sel" : ""}" role="radio" aria-checked="${i === sel}" data-i="${i}">${esc(p)}</button>`).join("");
    pr.onclick = (e) => { const b = e.target.closest(".preset"); if (!b) return; sel = +b.dataset.i; pr.querySelectorAll(".preset").forEach((q, i) => { q.classList.toggle("sel", i === sel); q.setAttribute("aria-checked", i === sel); }); $("c-card").textContent = softBreak(card()); };
    $("c-card").textContent = softBreak(card());
    $("c-share").innerHTML = `<svg><use href="#i-share"/></svg>${spec.race ? "Düello at" : "Meydan oku"}`;
    $("c-share").onclick = () => this.share(card());
    const nx = $("c-next");
    const hasNext = (spec.mode === "book" && spec.n < BOOK_N) || (spec.mode === "dugum" && spec.n < DUGUM_N) || (spec.mode === "usta2" && this.usta2Levels && spec.n < this.usta2Levels.length) || (spec.mode === "expert" && spec.n < EXPERT_N) || (spec.mode === "efsane" && this.efsaneLevels && spec.n < this.efsaneLevels.length);
    const bookDone = spec.mode === "book" && spec.n === BOOK_N;
    const u2Done = spec.mode === "usta2" && this.usta2Levels && spec.n === this.usta2Levels.length;
    nx.hidden = !hasNext && !bookDone && !u2Done;
    if (hasNext) { nx.innerHTML = `Sonraki bölüm<svg><use href="#i-next"/></svg>`; nx.onclick = () => spec.mode === "efsane" ? this.playEfsane(spec.n + 1) : spec.mode === "usta2" ? this.playUsta2(spec.n + 1) : spec.mode === "dugum" ? this.playDugum(spec.n + 1) : spec.mode === "expert" ? this.playExpert(spec.n + 1) : this.playBook(spec.n + 1); }
    else if (u2Done) { nx.innerHTML = `Efsane I açıldı<svg><use href="#i-next"/></svg>`; nx.onclick = () => this.openEfsane(); }
    else if (bookDone) { nx.innerHTML = `Yılan Ustası açıldı<svg><use href="#i-next"/></svg>`; nx.onclick = () => this.openExpert(); }
    $("c-home").onclick = () => this.show("home");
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
    // uzun link (büyük tahta: ~1500 karakter): kartta kısaltılmış gösterilir, "Paylaş" tam metni gönderir
    const upd = () => {
      const x = text();
      let shown = x.t;
      if (x.code.length > 300) shown = x.t.replace(x.code, x.code.slice(0, 24) + "…" + x.code.slice(-6)) + `\n(tam link ${x.code.length + baseUrl().length + 3} karakter; Paylaş tamamını gönderir)`;
      $("sh-card").textContent = softBreak(shown);
    };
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
      store.update("stats", s => { s.creatorShares++; });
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
    this.game.start({ mode: "custom", ref: "L" + codeHash(code), hash: codeHash(code), code, level: L, title: title ? `“${title}”` : "Arkadaş bölümü", ...extra });
    this.show("game");
  }
  renderDuel() {
    $("list-title").textContent = "Meydan oku";
    $("list-sub").textContent = "Bitirdiğin bir bölümü seç. Link senin sonucunu taşır; arkadaşın aynı bölümü oynar ve kim kazandı görür.";
    const save = store.get("save"), d = store.get("daily"), { dn, pn } = this.today();
    const items = [];
    const dr = d.results[dn];
    if (dr) items.push({ t: `Günlük #${pn}`, ref: "D=" + pn, r: { sec: dr.sec, misses: dr.mistakes, undos: 0, hints: dr.hints } });
    // düello linki son oyunun gerçek sayılarını taşır (hata, geri al, ipucu, süre)
    for (let n = Math.min(save.maxLevel, BOOK_N); n >= 1; n--) {
      const r = save.records["B" + n]; if (!r) continue;
      const l = r.last || { misses: r.heartsSpent, undos: 0, hints: 0, sec: r.sec };
      items.push({ t: `Bölüm ${n}`, ref: "B=" + n, r: { sec: l.sec, misses: l.misses, undos: l.undos, hints: l.hints }, stars: r.stars });
    }
    for (let n = Math.min(save.expertMax, EXPERT_N); n >= 1; n--) {
      const r = save.records["X" + n]; if (!r) continue;
      const l = r.last || { misses: r.heartsSpent, undos: 0, hints: 0, sec: r.sec };
      items.push({ t: `Yılan Ustası ${n}`, ref: "X=" + n, r: { sec: l.sec, misses: l.misses, undos: l.undos, hints: l.hints }, stars: r.stars });
    }
    const body = $("list-body");
    if (!items.length) { body.innerHTML = `<p class="muted">Önce bir bölüm bitir. Ya da kendi bölümünü yap.</p><button class="btn primary block" data-act="continue">Kitaba başla</button><button class="btn block" data-act="creator"><svg><use href="#i-build"/></svg>Bölüm yap</button>`; return; }
    body.innerHTML = items.map((x, i) => `<div class="item"><div class="row"><b style="flex:1">${esc(x.t)}</b>${x.stars ? `<span class="cap" style="color:var(--brand)">${"★".repeat(x.stars)}${"☆".repeat(3 - x.stars)}</span>` : ""}</div><div class="row"><span class="small muted" style="flex:1">Son oyunun: ${x.r.misses} hata · ${fmtTime(x.r.sec)}</span><button class="btn primary" data-i="${i}"><svg><use href="#i-share"/></svg>Gönder</button></div></div>`).join("");
    body.onclick = (e) => {
      const b = e.target.closest("button[data-i]"); if (!b) return;
      const x = items[+b.dataset.i];
      const name = save.name || "";
      const link = baseUrl() + "#R=" + x.ref + "." + encodeResult({ ...x.r, name });
      this.share(`Vamoose düello ⚔️ Ben: ${x.r.misses} hata · ${fmtTime(x.r.sec)}\nSeni geçebilir misin?\n${link}`);
    };
  }

  // ---------- linkler ----------
  // v0.3.5: eski 5/7/9 boyutlu Bölüm yap linkleri (ve onların düello linkleri) 12×12'ye yönlenir.
  // Aynı eski link her zaman aynı 12×12 tahtayı açar (bankadan, link koduna göre seçilir).
  async legacyRemap(r, hash) {
    const ref = r.type === "race" ? r.ref : r;
    if (!ref || ref.type !== "level" || !ref.level) return false;
    const L = ref.level;
    if (![5, 7, 9].includes(L.w) && ![5, 7, 9].includes(L.h)) return false;
    let bank = null;
    try { bank = await loadBank(12); } catch { bank = null; }
    const code = hash.replace(/^#R=/, "").replace(/^L=/, "");
    let seed = 2166136261;
    for (let i = 0; i < code.length; i++) seed = Math.imul(seed ^ code.charCodeAt(i), 16777619) >>> 0;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const pick = bank ? pickBoard(bank, "Kolay", rnd, 12) : null;
    if (!pick || !pick.level) {
      this.show("home");
      this.openCreator();
      this.toast("Bu eski küçük boyutlu link artık 12×12 olarak açılıyor. Bölüm bankası yüklenemedi, bağlantını kontrol et.", 4200);
      return true;
    }
    const nl = { ...pick.level, meta: { ...(pick.level.meta || {}), title: L.meta && L.meta.title ? L.meta.title : "" } };
    const target = { ok: true, type: "level", kind: "normal", level: nl };
    this.show("home");
    try { if (!this.openChallenge(target, r.type === "race" ? r.result : null)) this.linkError("format"); } catch { this.linkError("format"); }
    this.toast("Eski " + L.w + "×" + L.h + " boyutlu bölüm: artık 12×12 tahta açılıyor", 3600);
    return true;
  }
  openHash() {
    const h = location.hash;
    if (!h || h.length < 3) return false;
    history.replaceState(null, "", location.pathname + location.search);
    const r = decodeLink(h);
    if (!r.ok) return this.linkError(r.err);
    const lref = r.type === "race" ? r.ref : r;
    if (lref && lref.type === "level" && lref.level && ([5, 7, 9].includes(lref.level.w) || [5, 7, 9].includes(lref.level.h))) {
      this.show("home");
      this.legacyRemap(r, h);
      return true;
    }
    if (r.type === "endless") { this.show("home"); this.toast("Sonsuz mod bir sonraki sürümde geliyor"); return true; }
    store.update("stats", s => { s.challengesOpened++; });
    let target = r, race = null;
    if (r.type === "race") { target = r.ref; race = r.result; }
    if (target.type === "endless") { this.show("home"); this.toast("Sonsuz mod bir sonraki sürümde geliyor"); return true; }
    if (target.type === "daily") { const { dn, pn } = this.today(); if (target.num > Math.max(dn, pn)) return this.linkError("future"); }
    if (target.type === "expert") {
      this.show("home");
      this.loadExpert().then(ok => { if (!ok) return; try { if (!this.openChallenge(target, race)) this.linkError("format"); } catch { this.linkError("format"); } });
      return true;
    }
    try { if (!this.openChallenge(target, race)) return this.linkError("format"); }
    catch { return this.linkError("format"); }
    return true;
  }
  linkError(err) {
    store.update("stats", s => { s.linksBroken++; });
    this.show("home");
    this.openSheet(`<div class="h2">Link açılamadı</div><p class="muted"></p><button class="btn primary block" data-act="close-sheet">Ana sayfa</button>`);
    $("sheet-body").querySelector("p").textContent = ERR_TR[err] || ERR_TR.format;
    return true;
  }
  openChallenge(t, race) {
    let L, title, kind, start;
    if (t.type === "book") {
      L = this.bookLevel(t.num); title = `Bölüm ${t.num}`; kind = "Kitaptan bir bölüm";
      start = () => this.playBook(t.num, { timerOnStart: true, resume: false, race });
    } else if (t.type === "expert") {
      L = this.expertLevel(t.num); title = `Yılan Ustası ${t.num}`; kind = "Yılan Ustası bölümü";
      start = () => this.playExpert(t.num, { timerOnStart: true, resume: false, race });
    } else if (t.type === "daily") {
      const { dn, pn, practice } = this.today();
      L = this.dailyLevel(t.num); title = `Günlük #${t.num}`; kind = "Günlük bulmaca";
      if (!L) return false;
      start = () => this.playDaily(t.num, t.num === pn ? { dn, practice, timerOnStart: true, resume: false, race } : { timerOnStart: true, resume: false, race });
    } else {
      L = colorize(t.level); title = L.meta.title ? `“${L.meta.title}”` : "Özel bölüm"; kind = "Özel bölüm";
      const code = levelCode(L, L.meta.title);
      start = () => this.playCustom(L, code, L.meta.title, { timerOnStart: true, resume: false, race });
    }
    if (!L) return false;
    const who = race && race.name ? race.name : "";
    $("ch-avatar").textContent = (who || "V").slice(0, 1).toLocaleUpperCase("tr");
    $("ch-from").textContent = who ? `${who} sana bir bölüm gönderdi` : race ? "Bir arkadaşın sana bölüm gönderdi" : kind;
    $("ch-name").textContent = title;
    $("ch-quote").textContent = race ? "Seni geçebilir misin?" : "Bunu çözebilir misin?";
    const facts = $("ch-facts");
    facts.innerHTML = `<span class="chip">${L.w}×${L.h}</span><span class="chip">${L.arrows.length} yılan</span><span class="chip">${L.dugum ? "Karma" : levelTypes(L)}</span><span class="chip" id="ch-diff" hidden></span>`;
    const st = store.get("settings");
    const svg = $("ch-board");
    new Board(svg, L, { cb: st.colorblind, eyes: false });
    svg.style.width = ""; svg.style.height = "";
    svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
    const res = $("ch-result");
    res.innerHTML = (race ? `<div class="eyebrow"></div><div class="row"><b></b></div>` : "") + `<div class="row cap" id="ch-verify" style="gap:6px;color:var(--text-2)">Çözücü kontrol ediyor</div>`;
    if (race) {
      res.querySelector(".eyebrow").textContent = "Gönderenin sonucu";
      res.querySelector("b").textContent = `${race.misses} hata · ${race.undos ? race.undos + " geri al · " : ""}${race.hints} ipucu · ${fmtTime(race.sec)}`;
    }
    const btn = $("ch-start");
    btn.disabled = false; btn.textContent = t.type === "daily" ? "Başla · can yok, hatalar sayılır" : `Başla · ${t.type === "book" && t.num <= TUT_N ? "öğretici" : (t.type === "expert" ? 2 : t.type === "book" ? 3 : heartsFor(L)) + " canın var"}`;
    btn.onclick = start;
    this.show("challenge");
    // büyük tahtalarda (hazır bölümler zaten çözücüyle doğrulandı) tarayıcı doğrulaması atlanır
    const pre = t.type === "book" || t.type === "expert" || t.type === "daily";
    const done = (pre ? Promise.resolve({ status: "solvable" }) : verifyInWorker(L, 900)).then((v) => {
      const el = $("ch-verify"); if (!el) return;
      if (v.status === "solvable") {
        el.style.color = "var(--ok)"; el.innerHTML = `<svg style="width:16px;height:16px"><use href="#i-ok"/></svg>Çözülebilir olduğu doğrulandı`;
        if (v.difficulty) { const d = $("ch-diff"); d.hidden = false; d.textContent = v.difficulty.label; }
      } else if (v.status === "unsolvable") {
        el.style.color = "var(--bad)"; el.innerHTML = `<svg style="width:16px;height:16px"><use href="#i-bad"/></svg>Bu bölüm çözülemiyor`;
        btn.disabled = true; btn.textContent = "Bu bölüm çözülemiyor";
      } else { el.style.color = "var(--warn)"; el.innerHTML = `<svg style="width:16px;height:16px"><use href="#i-unk"/></svg>Doğrulanamadı · yine de oynayabilirsin`; }
    });
    void done;
    return true;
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
      <div class="small muted">Görünüm</div>
      <div class="seg3" role="radiogroup" aria-label="Görünüm" id="set-theme">${[["normal", "Normal"], ["night", "Gece"], ["siyah", "Siyah"], ["system", "Telefonla aynı"]].map(([k, l]) => `<button role="radio" data-theme="${k}" aria-pressed="${s.theme === k}" aria-checked="${s.theme === k}">${l}</button>`).join("")}</div>
      ${T("sound", "Ses")}${T("haptics", "Titreşim")}${T("colorblind", "Renk körlüğü modu")}${T("reduceMotion", "Hareketi azalt")}
      <div class="small muted">Dil</div>
      <div class="seg3 seg-lang" role="radiogroup" aria-label="Dil" id="set-lang">${LANGS.map(([k, l]) => `<button role="radio" data-lang="${k}" lang="${k}" aria-pressed="${curLang() === k}" aria-checked="${curLang() === k}" translate="no">${l}</button>`).join("")}</div>`);
    void save;
    $("sheet-body").onclick = (e) => {
      const lg = e.target.closest("[data-lang]");
      if (lg) { if (lg.dataset.lang !== curLang()) { store.update("settings", x => { x.lang = lg.dataset.lang; }); location.reload(); } return; }
      const th = e.target.closest("[data-theme]");
      if (th) {
        const v = store.update("settings", x => { x.theme = th.dataset.theme; });
        $("set-theme").querySelectorAll("button").forEach(q => { const on = q.dataset.theme === v.theme; q.setAttribute("aria-pressed", on); q.setAttribute("aria-checked", on); });
        this.applyTheme(); return;
      }
      const b = e.target.closest(".toggle[data-k]"); if (!b) return;
      const k = b.dataset.k;
      const v = store.update("settings", x => { x[k] = !x[k]; });
      b.setAttribute("aria-checked", !!v[k]);
      this.applySettings();
    };
  }

  // ---------- rapor (KomboLock buildReport örneği) ----------
  buildReport() {
    const save = store.get("save"), daily = store.get("daily"), st = store.get("stats"), lv = store.get("levels"), set = store.get("settings"), ins = store.get("install");
    const { dn, pn } = this.today();
    const opened = st.opened.slice().sort((a, b) => a - b);
    const first = opened[0];
    const rel = first != null ? opened.map(d => d - first + 1) : [];
    const ret = (k) => rel.includes(k) ? "evet" : (dn - first + 1 >= k ? "hayır" : "-");
    const lines = [];
    lines.push(`Vamoose rapor · v${CONFIG.VERSION} · ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`);
    lines.push(`Bugün: gün ${dn} (günlük #${pn}) · ilk açılış: ${st.firstOpen ? new Date(st.firstOpen).toISOString().slice(0, 10) : "-"}`);
    lines.push(`Açılan günler (${opened.length}): ${opened.slice(-40).join(",") || "-"}`);
    lines.push(`Geri dönüş: D1 ${ret(2)} · D3 ${ret(4)} · D7 ${ret(8)}`);
    lines.push(`Yılan Ustası: ${save.expertMax}/${EXPERT_N} · tema: ${set.theme} (${this.themeNow()})`);
    lines.push(`Kitap: ${Math.min(save.maxLevel, BOOK_N)}/${BOOK_N} · atlanan: ${save.skipped.join(",") || "-"} · ipucu: ${save.hints} · kusursuz: ${save.flawless.length}`);
    const keys = Object.keys(lv).sort((a, b) => a[0].localeCompare(b[0]) || (+a.slice(1) - +b.slice(1)));
    if (keys.length) {
      lines.push("Bölümler (anahtar: kazanma/kayıp · son sn/en iyi sn · harcanan can · ipucu · geri al · atla · hata):");
      for (const k of keys) { const x = lv[k]; lines.push(`  ${k}: ${x.w}/${x.l} · ${x.t}/${x.s} · ${x.h} · ${x.hi} · ${x.u} · ${x.sk} · ${x.m}`); }
    }
    const dres = Object.entries(daily.results).sort((a, b) => +a[0] - +b[0]).slice(-30);
    lines.push(`Günlük: seri ${this.streakNow()} · en iyi ${daily.best} · biten ${Object.keys(daily.results).length}`);
    for (const [d, r] of dres) lines.push(`  gün ${d}: ${r.mistakes} hata · ${r.sec} sn · ${r.hints} ipucu${r.practice ? " · deneme" : ""}`);
    lines.push(`Paylaşım: ${st.shares} · açılan meydan okuma: ${st.challengesOpened} · bozuk link: ${st.linksBroken}`);
    lines.push(`Bölüm yap: ${st.creatorOpens} açılış · ${st.creatorShares} paylaşım · ${st.randomFills} rastgele · kayıtlı ${store.get("custom").length}`);
    lines.push(`Kurulum: ana ekrandan açık ${this.isStandalone() ? "evet" : "hayır"} · daha önce ana ekrandan ${st.standaloneSeen ? "evet" : "hayır"} · yüklendi ${ins.installed ? "evet" : "hayır"} · öneri kapatıldı ${ins.dismissed ? "evet" : "hayır"}`);
    lines.push(`Ayarlar: ses ${set.sound ? "açık" : "kapalı"} · titreşim ${set.haptics ? "açık" : "kapalı"} · renk körü ${set.colorblind ? "açık" : "kapalı"} · hareket azalt ${set.reduceMotion ? "açık" : "kapalı"}`);
    lines.push(`Cihaz: ${screen.width}×${screen.height} @${devicePixelRatio} · ${innerWidth}×${innerHeight} · ${navigator.language} · ${navigator.userAgent}`);
    return lines.join("\n");
  }
  copyReport() { copyText(this.buildReport(), () => this.toast("Rapor kopyalandı")); }

  // ---------- logo sayfası (hakkında + Yakında) ----------
  // config.js YAKINDA listesinden; RELEASED'a eklenen (çıkmış) satırlar gösterilmez
  yakindaRows() { const rel = new Set(CONFIG.RELEASED || []); return (CONFIG.YAKINDA || []).filter(r => !rel.has(r.id)); }
  yakindaUnseen() { return false; }   // v0.4.3: Yakında listesi kaldırıldı
  renderLogoHint() {
    const b = $("logo-btn"); if (!b) return;
    b.classList.toggle("has-hint", this.yakindaUnseen());
  }
  openAbout() {
    if (this._aboutBusy || !$("about").hidden) return;
    this._aboutBusy = true;
    store.update("about", a => { a.lastSeenYakinda = YAKINDA_REV; });
    const logo = $("logo-btn");
    const reduce = document.documentElement.classList.contains("reduce-motion");
    $("about-ver").textContent = `sürüm ${CONFIG.VERSION}`;
    if ($("about-list")) $("about-list").innerHTML = this.yakindaRows().map(r => `<li data-id="${esc(r.id)}"><b>${esc(r.name)}</b><small>${esc(r.desc)}</small></li>`).join("");
    const show = () => {
      this._aboutBusy = false;
      this.renderLogoHint();
      $("about").hidden = false;
      this.syncTrap();
      $("about-close").focus({ preventScroll: true });
    };
    if (reduce) { show(); return; }
    logo.classList.remove("is-pop"); void logo.offsetWidth; logo.classList.add("is-pop");
    setTimeout(show, 260);
  }
  closeAbout() { if ($("about").hidden) return; $("about").hidden = true; this.syncTrap(); }

  // ---------- yeni sürüm ----------
  watchUpdates() {
    if (!("serviceWorker" in navigator) || !/^https?:$/.test(location.protocol)) return;
    const hadCtl = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadCtl && !reloading) { reloading = true; location.reload(); } });
    const offer = (w) => {
      const t = $("update");
      t.hidden = false;
      t.onclick = () => { t.textContent = "Güncelleniyor…"; w.postMessage("skipWaiting"); setTimeout(() => location.reload(), 3000); };
    };
    navigator.serviceWorker.register("sw.js").then((reg) => {
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const w = reg.installing; if (!w) return;
        w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) offer(w); });
      });
      document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch(() => {});
  }
}

await startI18n();
const app = new App();
window.vamoose = app;
app.init();
app.watchUpdates();
