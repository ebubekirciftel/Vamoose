// Günlük bulmaca: gün numarası (Türkiye saati, UTC+3 sabit) ve dondurulmuş üretim parametreleri.
// dailies.json ilk 120 günü taşır; liste biterse aynı fonksiyon telefonda aynı bölümü üretir.
import { generate, hashSeed } from "./generator.js";

export const DAY1_UTC = Date.UTC(2027, 0, 1);          // 1. gün: 1 Ocak 2027 (config.js değiştirebilir)
const TR_OFFSET = 3 * 3600 * 1000;
export function dayNumber(now = Date.now(), day1 = DAY1_UTC) {
  return Math.floor((now + TR_OFFSET) / 86400000) - Math.floor(day1 / 86400000) + 1;
}
// 0 = Pazartesi ... 6 = Pazar
export function weekdayOf(n, day1 = DAY1_UTC) {
  const d = new Date(day1 + (n - 1) * 86400000);
  return (d.getUTCDay() + 6) % 7;
}
// Hafta içi zorluk merdiveni: Pzt 30 ... Paz 75. Tahta 8x8 ile 12x12 arası, sık.
const WEEK = [
  { w: 8, h: 8, nMin: 26, nMax: 30 },     // Pzt
  { w: 9, h: 9, nMin: 31, nMax: 35 },     // Sal
  { w: 9, h: 9, nMin: 34, nMax: 38 },     // Çar
  { w: 10, h: 10, nMin: 40, nMax: 44 },   // Per
  { w: 10, h: 10, nMin: 44, nMax: 48 },   // Cum
  { w: 11, h: 11, nMin: 52, nMax: 58 },   // Cmt
  { w: 12, h: 12, nMin: 62, nMax: 70 },   // Paz
];
export function dailyParams(n, day1 = DAY1_UTC) {
  const base = WEEK[weekdayOf(n, day1)];
  const special = n % 3;                   // 0 yok, 1 kilit, 2 ayna (günlükte en fazla 1 özel tür)
  return { ...base, locks: special === 1 ? 1 : 0, mirrors: special === 2 ? 2 : 0, maxHoles: Math.ceil(base.w * base.h * 0.04), maxLen: 6 };
}

// Hedef ok aralığını tutturmak için uzunluk ortalamasını deterministik olarak ayarlar.
export function generateInRange(seedStr, params, tries = 40) {
  const cells = params.w * params.h - (params.mirrors || 0);
  let lenAvg = (cells * 0.97) / ((params.nMin + params.nMax) / 2) + 0.45;
  for (let k = 0; k < tries; k++) {
    const g = generate(hashSeed(seedStr + "#" + k), { ...params, lenAvg, nMin: 1, nMax: 150 });
    if (!g) continue;
    const n = g.level.arrows.length;
    if (n >= params.nMin && n <= params.nMax) return g;
    lenAvg += n > params.nMax ? 0.12 : -0.12;
  }
  return null;
}

export function generateDaily(n, day1 = DAY1_UTC) {
  const g = generateInRange("vamoose-daily-" + n, dailyParams(n, day1));
  return g && g.level;
}
