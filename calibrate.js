// Zorluk etiketi kalibrasyonu (v0.2.0). solver.js'teki difficulty() metrikleri aynen kullanılır;
// yalnızca etiket eşikleri burada. Oyuncu verisi yok: eşikler 40 kitap + 120 günlük bölümün
// ham puanlarının sıralamasına (yüzdeliklerine) göre göreli konuldu. Gerçek oyuncu testinden sonra
// bu dosyadaki sayılar hata sayılarıyla yeniden ayarlanacak.
import { difficulty } from "./solver.js";

// solver.js'in kırpılmamış ham formülü (aynı katsayılar) + ok sayısı ağırlığı.
// Ham formül yoğun tahtalarda 100'e dayandığı için sıralama kaybolmuştu; 3·n boyut farkını geri getirir.
export function rawScore(m) {
  const base = 14 * Math.log2(1 + m.n) * (1.2 - m.avgFree) + 2.5 * m.layers + (m.minFree === 1 ? 4 : 0)
    + Math.min(m.lockWaits, 20) + 2 * Math.min(m.mirrors, 10);
  return base + 3 * m.n;
}
// Eşikler: Kolay < 150 <= Orta < 230 <= Zor < 280 <= Çılgın
export const CUTS = [150, 230, 280];
export const LABELS = ["Kolay", "Orta", "Zor", "Çılgın"];
export function labelOf(score) { let i = 0; while (i < CUTS.length && score >= CUTS[i]) i++; return LABELS[i]; }

// Tek giriş: { score (ham, kalibre), label, level (0-3), metrics } ya da çözülemezse { score: null, label: null }.
export function rate(level) {
  const d = difficulty(level);
  if (d.score == null) return { score: null, label: null };
  if (!d.metrics) return { score: 0, label: "Kolay", level: 0, metrics: null };   // boş tahta
  const score = Math.round(rawScore(d.metrics));
  return { score, label: labelOf(score), level: LABELS.indexOf(labelOf(score)), metrics: d.metrics };
}
