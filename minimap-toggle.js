// v0.3.2: açılıp kapanan mini harita. Varsayılan KAPALI: sağ altta küçük yuvarlak düğme (harita simgesi).
// Düğmeye dokun -> harita açılır (dokun/sürükle ile gitme davranışı aynı); tekrar dokun -> kapanır.
// Açık/kapalı durumu localStorage'da ("vamoose.v1.mmOpen"). Oyun ve bölüm yapıcı aynı anahtarı paylaşır.
const KEY = "vamoose.v1.mmOpen";
export const MM_EX_OPEN = 108;     // açıkken sağ/alt kenara pay (harita kadar)
export const MM_EX_CLOSED = 56;    // kapalıyken yalnızca düğme kadar (48 px düğme + boşluk)

export function mmGetOpen() { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } }
export function mmSetOpen(v) { try { localStorage.setItem(KEY, v ? "1" : "0"); } catch {} }

const MAP_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 4v14M15 6v14" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
const CLOSE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';

// canvas: #g-minimap / #cr-minimap. onChange: görünürlük değişince (yakınlaştırma sınırını yeniden hesapla)
export function setupMinimapToggle(canvas, onChange) {
  const dock = document.createElement("div"); dock.className = "mm-dock"; dock.hidden = true;
  canvas.parentNode.insertBefore(dock, canvas);
  dock.appendChild(canvas);
  const btn = document.createElement("button"); btn.type = "button"; btn.className = "mm-toggle";
  dock.appendChild(btn);
  let open = mmGetOpen();
  const sync = () => { if (mmGetOpen() !== open) api.setOpen(mmGetOpen(), false); };
  window.addEventListener("vamoose-mm", sync);   // oyun ve bölüm yapıcı aynı tercihi paylaşır
  const api = {
    dock, btn, canvas,
    get open() { return open; },
    // tahta yeterince büyük mü? (gösterim eşiği: oyun >=23, bölüm yapıcı >=20)
    setAvailable(v) { dock.hidden = !v; if (v) sync(); },
    get available() { return !dock.hidden; },
    // kenar payı
    extra() { return dock.hidden ? 0 : open ? MM_EX_OPEN : MM_EX_CLOSED; },
    // harita gerçekten görünür mü (çizim için)
    get visible() { return !dock.hidden && open; },
    setOpen(v, persist = true) {
      open = !!v; if (persist) { mmSetOpen(open); window.dispatchEvent(new Event("vamoose-mm")); }
      dock.classList.toggle("open", open);
      canvas.hidden = !open;
      btn.innerHTML = open ? CLOSE_SVG : MAP_SVG;
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      btn.setAttribute("aria-label", open ? "Mini haritayı kapat" : "Mini haritayı aç");
      onChange && onChange(open);
    },
  };
  // dokunma tahtaya geçmesin: pointer ve click olayları burada durur
  for (const t of ["pointerdown", "pointerup", "pointermove", "pointercancel", "mousedown", "mouseup", "touchstart", "touchend"])
    dock.addEventListener(t, (e) => e.stopPropagation());
  btn.addEventListener("click", (e) => { e.stopPropagation(); e.preventDefault(); api.setOpen(!open); });
  api.setOpen(open, false);
  return api;
}
