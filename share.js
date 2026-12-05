// Paylaşım kartları (spoiler yok) ve paylaşma yardımcıları.
import { CONFIG } from "./config.js";
export const PRESETS = ["Bunu çözebilir misin?", "Ben çözdüm, sıra sende.", "Canların yetecek mi, bakalım?", "Sana özel bir bölüm hazırladım.", "Rekorumu kırabilir misin?"];
export function fmtTime(sec) { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0"); }
export function baseUrl() {
  if (/^https?:$/.test(location.protocol) && !/^(localhost|127\.)/.test(location.hostname)) return location.origin + location.pathname;
  return CONFIG.URL_BASE;
}
const SYM = { G: ["🟩", "🟦"], R: ["🟥", "🟧"], Y: ["🟨", "🟨"], B: ["🟦", "🟪"] };
// Günlük kartı (v0.2.2): kaybetmek yok, puan = hata sayısı.
export function dailyCard({ n, mistakes, sec, log, hints, streak, cb, practice }) {
  const head = `Vamoose Günlük #${n}` + (practice ? " (deneme)" : "") + (streak > 1 ? ` 🔥${streak}` : "");
  const line2 = (mistakes === 0 ? "✨ Hatasız" : `❌ ${mistakes} hata`) + ` · ⏱ ${fmtTime(sec)}` + (hints ? ` · 💡${hints}` : "");
  const syms = log.slice(0, 30).map(k => (SYM[k] || SYM.G)[cb ? 1 : 0]);
  const rows = [];
  for (let i = 0; i < syms.length; i += 10) rows.push(syms.slice(i, i + 10).join(""));
  if (log.length > 30) rows[rows.length - 1] += "…";
  return [head, line2, ...rows, baseUrl() + "#D=" + n].join("\n");
}
export async function shareText(text, toast) {
  try {
    if (navigator.share) { await navigator.share({ text }); return "shared"; }
  } catch (e) { if (e && e.name === "AbortError") return "cancel"; }
  try { await navigator.clipboard.writeText(text); toast && toast("Kopyalandı"); return "copied"; }
  catch {
    const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast && toast("Kopyalandı"); } catch { toast && toast("Kopyalanamadı"); }
    ta.remove(); return "copied";
  }
}
export async function copyText(text, toast) {
  try { await navigator.clipboard.writeText(text); toast && toast("Kopyalandı"); }
  catch { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch {} ta.remove(); toast && toast("Kopyalandı"); }
}
// Görsel önizleme: link "/" ve "#" sonrası kırılabilsin
export const softBreak = (t) => t.replace(/github\.io\//g, "github.io/\u200B").replace(/#/g, "\u200B#");
