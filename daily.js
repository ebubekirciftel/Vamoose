// Günlük bulmaca: gün numarası (Türkiye saati, UTC+3 sabit) ve dondurulmuş üretim parametreleri.
// dailies.json ilk 366 günü taşır; liste biterse aynı fonksiyon telefonda aynı bölümü üretir.
import { generate, hashSeed } from "./generator.js";
import { rate } from "./calibrate.js";

export const DAY1_UTC = Date.UTC(2027, 0, 1);          // 1. gün: 1 Ocak 2027 Cuma (config.js değiştirebilir)
export const TR_OFFSET = 3 * 3600 * 1000;
export function dayNumber(now = Date.now(), day1 = DAY1_UTC) {
  return Math.floor((now + TR_OFFSET) / 86400000) - Math.floor(day1 / 86400000) + 1;
}
// 0 = Pazartesi ... 6 = Pazar
export function weekdayOf(n, day1 = DAY1_UTC) {
  const d = new Date(day1 + (n - 1) * 86400000);
  return (d.getUTCDay() + 6) % 7;
}
// Gün numarasının takvim tarihi (Türkiye saatine göre): { y, m (0-11), d }
export function dateOf(n, day1 = DAY1_UTC) {
  const d = new Date(day1 + (n - 1) * 86400000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() };
}
// Hafta içi zorluk merdiveni: Pzt kolay ... Paz en zor. Tahta 8x8 ile 12x12 arası, sık.
export const WEEK = [
  { w: 8, h: 8, nMin: 26, nMax: 30, free0Max: 4, q: 0.3, avgFreeMax: 99 },     // Pzt
  { w: 9, h: 9, nMin: 31, nMax: 35, free0Max: 4, q: 0.45, avgFreeMax: 99 },    // Sal
  { w: 9, h: 9, nMin: 34, nMax: 38, free0Max: 3, q: 0.6, avgFreeMax: 4 },     // Çar
  { w: 10, h: 10, nMin: 40, nMax: 44, free0Max: 3, q: 0.7, avgFreeMax: 3.6 },   // Per
  { w: 10, h: 10, nMin: 44, nMax: 48, free0Max: 3, q: 0.8, avgFreeMax: 3.4 },   // Cum
  { w: 11, h: 11, nMin: 52, nMax: 58, free0Max: 3, q: 0.9, avgFreeMax: 3.2, want: 8, minScore: 60 },   // Cmt
  { w: 12, h: 12, nMin: 62, nMax: 70, free0Max: 2, q: 1, avgFreeMax: 3.0, want: 10, minScore: 66 },     // Paz
];
// İlk 3 hafta yumuşak rampa: 1 Ocak Cuma olduğu için merdiven Cum/Cmt/Paz ile başlamasın.
// Gün 1-3 en fazla Salı seviyesi, gün 4-10 en fazla Perşembe, gün 11-17 en fazla Cumartesi, sonra tam merdiven.
export function tierOf(n, day1 = DAY1_UTC) {
  const wd = weekdayOf(n, day1);
  const cap = n <= 3 ? 1 : n <= 10 ? 3 : n <= 17 ? 5 : 6;
  return Math.min(wd, cap);
}
export function dailyParams(n, day1 = DAY1_UTC) {
  const base = WEEK[tierOf(n, day1)];
  const special = n % 3;                   // 0 yok, 1 kilit, 2 ayna (günlükte en fazla 1 özel tür)
  return { ...base, locks: special === 1 ? (base.w >= 10 ? 2 : 1) : 0, mirrors: special === 2 ? (base.w >= 11 ? 3 : 2) : 0,
    maxHoles: Math.ceil(base.w * base.h * 0.04), maxLen: 6 };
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
// Aralıktaki ilk `want` adaydan en zorunu seçer (free0 sınırını aşanlar ancak hiç uyan yoksa).
// Deterministik: aynı tohum ve parametre her cihazda aynı bölümü verir.
export function generateBest(seedStr, params, want = 6, maxTries = 60) {
  const cells = params.w * params.h - (params.mirrors || 0);
  let lenAvg = (cells * 0.97) / ((params.nMin + params.nMax) / 2) + 0.45;
  const got = [];
  // minScore: hafta sonu bölümü zayıf kaldıysa (en iyi aday eşiğin altında) daha fazla aday dene
  const enough = () => got.length >= want && (!params.minScore || got.some(x => x.ok && x.r.score >= params.minScore));
  const limit = params.minScore ? maxTries * 3 : maxTries;
  for (let k = 0; k < limit && !(enough() || (k >= maxTries && got.length >= want && !params.minScore)); k++) {
    const g = generate(hashSeed(seedStr + "#" + k), { ...params, lenAvg, nMin: 1, nMax: 150, attempts: 30 });
    if (!g) continue;
    const n = g.level.arrows.length;
    if (n < params.nMin) { lenAvg -= 0.12; continue; }
    if (n > params.nMax) { lenAvg += 0.12; continue; }
    const r = rate(g.level);
    got.push({ g, r, ok: g.metrics.free0 <= (params.free0Max ?? 99) && g.metrics.avgFree <= (params.avgFreeMax ?? 99) });
  }
  if (!got.length) return null;
  const pool = got.some(x => x.ok) ? got.filter(x => x.ok) : got;
  // q: 1 = en zor aday, 0 = en kolay aday (kolay günler ve kitabın başı için orta seçim)
  pool.sort((a, b) => a.r.score - b.r.score || a.g.metrics.free0 - b.g.metrics.free0);
  const q = params.q ?? 1;
  const best = pool[Math.min(pool.length - 1, Math.round(q * (pool.length - 1)))];
  return { ...best.g, rating: best.r };
}

export const DAILY_WANT = 6;
export function generateDaily(n, day1 = DAY1_UTC) {
  const P = dailyParams(n, day1);
  const g = generateBest("vamoose-daily2-" + n, P, P.want || DAILY_WANT, 90)
    || generateBest("vamoose-daily2b-" + n, { ...P, nMin: P.nMin - 3, nMax: P.nMax + 3 }, 3, 120);
  return g && g.level;
}
