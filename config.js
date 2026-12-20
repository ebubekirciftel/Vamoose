// Yayın ayarları. Link tabanı: GitHub Pages adresi (tarayıcıda açıkken o anki adres kullanılır).
export const CONFIG = {
  VERSION: "0.3.5",
  URL_BASE: "https://ebubekirciftel.github.io/Vamoose/",
  DAY1: Date.UTC(2027, 0, 1),        // Günlük #1 = 1 Ocak 2027 (Türkiye saati)
  // Logo sayfası listesi (sırası önemli). Bir özellik çıkınca id'sini RELEASED'a ekle (ya da satırı sil) ve YAKINDA_REV'i artır.
  // Satırlarda "yolda" / "yakında" kelimesi kullanılmaz.
  YAKINDA_REV: 2,
  RELEASED: [],
  YAKINDA: [
    { id: "dugum", name: "Düğüm", desc: "İlk Kıvrım'ın devamı olan 2. kitap, daha sıkı düğümlenmiş 100 yeni bölüm." },
    { id: "usta2", name: "Yılan Ustası II", desc: "Yılan Ustası'nı bitirenler için daha derin zincirler ve daha büyük tahtalar." },
    { id: "efsane", name: "Efsane modu", desc: "Gerçek profesyoneller için oyunun en zor bölümleri." },
    { id: "rovans", name: "Rövanş", desc: "Düellodan sonra tek dokunuşla rövanş linki at" },
  ],
};
