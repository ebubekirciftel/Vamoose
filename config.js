// Yayın ayarları. Link tabanı: GitHub Pages adresi (tarayıcıda açıkken o anki adres kullanılır).
export const CONFIG = {
  VERSION: "0.4.1",
  URL_BASE: "https://ebubekirciftel.github.io/Vamoose/",
  DAY1: Date.UTC(2027, 0, 1),        // Günlük #1 = 1 Ocak 2027 (Türkiye saati)
  // Logo sayfası listesi (sırası önemli). Bir özellik çıkınca id'sini RELEASED'a ekle (ya da satırı sil) ve YAKINDA_REV'i artır.
  // Satırlarda "yolda" / "yakında" kelimesi kullanılmaz.
  YAKINDA_REV: 4,
  RELEASED: ["dugum"],
  YAKINDA: [
    { id: "kitap3", name: "Kitap III", desc: "Yeni mekaniklerle üçüncü kitap." },
    { id: "usta2", name: "Yılan Ustası II", desc: "Çift durumlu kapılarla daha derin düğümler ve büyük tahtalar." },
    { id: "efsane", name: "Efsane", desc: "Gerçek ustalar için oyunun en zor bölümleri." },
    { id: "temalar", name: "Temalı dünyalar & Yılan Rehberi", desc: "İlerledikçe açılan yeni dünyalar ve yılan koleksiyonu." },
    { id: "tekrar", name: "Çözüm tekrarı", desc: "Bölüm bitince hamlelerini hızlandırılmış izle ve paylaş." },
    { id: "gizli", name: "Gizli resim & hediye bulmaca", desc: "Yılanlar temizlendikçe ortaya çıkan desenler ve arkadaşına özel bulmaca." },
  ],
};
// Test için tüm kitaplar ve bölümler açık. Yayında false yap.
export const UNLOCK_ALL = true;
