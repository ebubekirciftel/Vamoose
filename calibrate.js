// Zorluk etiketi (v0.2.2): karar/arama tabanlı. Eski 3·n (ok sayısı) puanı kaldırıldı.
// Ölçüler metrics.js'te. Puan = arama yükü (yeniden taramalarda log2(kalan+1)/serbest ok toplamı)
// + bağımlılık derinliği + az serbest başlangıç + özel öğe. Ok sayısı yalnızca arama yükü üzerinden etkiler.
// Eşikler 60 kitap + 366 günlüğün dağılımına göre kondu (tools/gen-levels.mjs raporu).
import { measure } from "./metrics.js";

export function scoreOf(m) {
  if (!m || !m.solvable) return null;
  return m.effort + 0.8 * m.chain + 1.5 * Math.max(0, 4 - m.free0) + 2 * Math.min(m.locks, 2) + 2 * Math.min(m.mirrors, 3)
    - 4 * Math.max(0, m.avgFree - 3);
}
// Eşikler: Kolay < CUTS[0] <= Orta < CUTS[1] <= Zor < CUTS[2] <= Çılgın
export const CUTS = [37, 49, 69];
export const LABELS = ["Kolay", "Orta", "Zor", "Çılgın"];
export function labelOf(score) { let i = 0; while (i < CUTS.length && score >= CUTS[i]) i++; return LABELS[i]; }

// { score, label, level (0-3), metrics } ya da çözülemezse { score: null, label: null }.
export function rate(level) {
  if (!level || !level.arrows || !level.arrows.length) return { score: 0, label: "Kolay", level: 0, metrics: null };
  const m = measure(level);
  const s = scoreOf(m);
  if (s == null) return { score: null, label: null };
  const score = Math.round(s);
  const label = labelOf(score);
  return { score, label, level: LABELS.indexOf(label), metrics: m };
}
