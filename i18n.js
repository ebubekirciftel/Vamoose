// v0.4.3: 6 dil (TR, EN, ES, PT, DE, FR). Kaynak metinler Türkçe kalır; seçili dilde ekrana yazılan her metin
// sözlükten (i18n-<dil>.json) çevrilir: tam eşleşme -> kalıp ({0}, {1} yer tutuculu) -> " · " parçaları -> sayıları yer tutucuya çevirip tekrar.
import { store } from "./store.js";
export const LANGS = [["tr", "Türkçe"], ["en", "English"], ["es", "Español"], ["pt", "Português"], ["de", "Deutsch"], ["fr", "Français"]];
const SUP = LANGS.map(l => l[0]);
export function curLang() {
  let s = ""; try { s = store.get("settings").lang; } catch {}
  if (SUP.includes(s)) return s;
  const n = String((navigator.languages && navigator.languages[0]) || navigator.language || "en").slice(0, 2).toLowerCase();
  return SUP.includes(n) ? n : "en";
}
export const LANG = curLang();
const ws = (s) => s.replace(/\s+/g, " ").trim();
let EX = new Map(), PATS = [], NUM = new Map();
const reEsc = (s) => s.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");
function build(dict) {
  EX = new Map(); PATS = []; NUM = new Map();
  for (const [k, v] of Object.entries(dict.exact || {})) EX.set(k, v);
  for (const [k, v] of Object.entries(dict.num || {})) NUM.set(k, v);
  for (const [k, v] of Object.entries(dict.pat || {})) {
    // k: "{0} hata · {1} sn" biçimi; {n} herhangi bir metni yakalar
    const parts = k.split(/\{(\d+)\}/); let re = "^", order = [];
    for (let i = 0; i < parts.length; i++) { if (i % 2) { re += "(.+?)"; order.push(+parts[i]); } else re += reEsc(parts[i]); }
    PATS.push({ re: new RegExp(re + "$", "s"), order, v, lit: k.replace(/\{\d+\}/g, "").length });
  }
  PATS.sort((a, b) => b.lit - a.lit);
}
const fill = (v, args) => v.replace(/\{(\d+)\}/g, (_, i) => (args[+i] ?? ""));
function one(t, depth) {
  if (EX.has(t)) return EX.get(t);
  for (const p of PATS) { const m = p.re.exec(t); if (m) { const args = []; p.order.forEach((ix, j) => { args[ix] = trText(m[j + 1], depth + 1); }); return fill(p.v, args); } }
  const nums = []; const nk = t.replace(/\d+(?:[.,:]\d+)*/g, (d) => "{" + (nums.push(d) - 1) + "}");
  if (nums.length && NUM.has(nk)) return fill(NUM.get(nk), nums);
  return null;
}
export function trText(text, depth = 0) {
  if (LANG === "tr" || text == null || depth > 3) return text;
  const s = String(text);
  if (s.includes("\n")) { const ls = s.split("\n"); const o = ls.map(l => trText(l, depth + 1)); return o.join("\n"); }
  const t = ws(s);
  if (!t || !/[A-Za-zÀ-ÿğışçöüĞİŞÇÖÜ]/.test(t)) return s;
  let r = one(t, depth);
  if (r == null && t.includes(" · ")) { const parts = t.split(" · "); const tp = parts.map(p => one(p, depth) ?? p); if (tp.some((x, i) => x !== parts[i])) r = tp.join(" · "); }
  if (r == null) return s;
  const lead = s.match(/^\s*/)[0], trail = s.match(/\s*$/)[0];
  return lead + r + trail;
}
// Çok satırlı paylaşım metinleri için
export const tx = (text) => LANG === "tr" ? text : String(text).split("\n").map(l => trText(l)).join("\n");
const ATTRS = ["aria-label", "title", "placeholder", "alt"];
const done = new WeakMap();
function trNode(n) {
  if (n.nodeType === 3) {
    const p = n.parentNode; if (!p || p.nodeName === "SCRIPT" || p.nodeName === "STYLE" || (p.closest && p.closest("svg,[translate=no]"))) return;
    if (done.get(n) === n.data) return;
    const v = trText(n.data); if (v !== n.data) n.data = v; done.set(n, n.data); return;
  }
  if (n.nodeType !== 1) return;
  if (n.namespaceURI === "http://www.w3.org/2000/svg" && n.nodeName !== "svg") return;
  for (const a of ATTRS) if (n.hasAttribute && n.hasAttribute(a)) { const o = n.getAttribute(a), v = trText(o); if (v !== o) n.setAttribute(a, v); }
  if (n.nodeName === "svg" || n.getAttribute("translate") === "no") return;
  for (let c = n.firstChild; c; c = c.nextSibling) trNode(c);
}
export async function startI18n() {
  document.documentElement.lang = LANG;
  if (LANG === "tr") return;
  try { const r = await fetch("i18n-" + LANG + ".json"); if (r.ok) build(await r.json()); } catch {}
  document.title = trText(document.title);
  trNode(document.body);
  new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === "characterData") trNode(m.target);
      else if (m.type === "attributes") { const o = m.target.getAttribute(m.attributeName); if (o) { const v = trText(o); if (v !== o) m.target.setAttribute(m.attributeName, v); } }
      else for (const a of m.addedNodes) trNode(a);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
