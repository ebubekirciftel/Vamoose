// Yayın ayarları. Link tabanı: GitHub Pages adresi (tarayıcıda açıkken o anki adres kullanılır).
export const CONFIG = {
  VERSION: "0.4.3",
  URL_BASE: "https://ebubekirciftel.github.io/Vamoose/",
  DAY1: Date.UTC(2027, 0, 1),        // Günlük #1 = 1 Ocak 2027 (Türkiye saati)
  // Logo sayfası listesi (sırası önemli). Bir özellik çıkınca id'sini RELEASED'a ekle (ya da satırı sil) ve YAKINDA_REV'i artır.
  // Satırlarda "yolda" / "yakında" kelimesi kullanılmaz.
  YAKINDA_REV: 4,
  RELEASED: ["dugum"],
  YAKINDA: [],
};
// Test için tüm kitaplar ve bölümler açık. Yayında false yap.
export const UNLOCK_ALL = false;
