// Ses (WebAudio, dosya yok) ve titreşim. İlk kullanıcı dokunuşundan önce hiçbir şey çalmaz.
// Her ses bir "tarif": (ctx, çıkış, t) alır; yumuşak ve kısa. Tarifler dışa açık, çevrimdışı ölçülebilir.
import { store } from "./store.js";

let ctx = null, out = null, noiseBuf = null, armed = false;

function env(ctx, dest, t, { a = 0.006, d = 0.15, peak = 0.2 } = {}) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  g.connect(dest);
  return g;
}
function osc(ctx, dest, t, { f = 440, f2 = null, type = "sine", a = 0.006, d = 0.15, peak = 0.2, det = 0 }) {
  const o = ctx.createOscillator(), g = env(ctx, dest, t, { a, d, peak });
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + a + d);
  if (det) o.detune.value = det;
  o.connect(g); o.start(t); o.stop(t + a + d + 0.03);
}
function noise(ctx, dest, t, { f = 1500, f2 = null, q = 1.2, type = "bandpass", a = 0.01, d = 0.15, peak = 0.12 }) {
  if (!noiseBuf || noiseBuf.sampleRate !== ctx.sampleRate) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0); let s = 1;
    for (let i = 0; i < ch.length; i++) { s = (s * 16807) % 2147483647; ch[i] = (s / 2147483647) * 2 - 1; }
  }
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const flt = ctx.createBiquadFilter(); flt.type = type; flt.Q.value = q; flt.frequency.setValueAtTime(f, t);
  if (f2) flt.frequency.exponentialRampToValueAtTime(f2, t + a + d);
  const g = env(ctx, dest, t, { a, d, peak });
  src.connect(flt); flt.connect(g); src.start(t); src.stop(t + a + d + 0.03);
}
export const RECIPES = {
  // çıkış: hızlı süpürme (rüzgâr) + hafif yükselen ton
  exit(c, o, t) { noise(c, o, t, { f: 700, f2: 3800, q: 0.9, a: 0.015, d: 0.16, peak: 0.1 }); osc(c, o, t, { f: 520, f2: 880, type: "sine", a: 0.01, d: 0.12, peak: 0.07 }); },
  // engel: alçak, yumuşak tok ses
  bump(c, o, t) { osc(c, o, t, { f: 150, f2: 62, type: "sine", a: 0.004, d: 0.15, peak: 0.34 }); noise(c, o, t, { f: 420, type: "lowpass", q: 0.7, a: 0.003, d: 0.05, peak: 0.12 }); },
  // anahtar/kilit: iki küçük tık
  unlock(c, o, t) { osc(c, o, t, { f: 2100, type: "triangle", a: 0.002, d: 0.035, peak: 0.1 }); osc(c, o, t + 0.07, { f: 2900, type: "triangle", a: 0.002, d: 0.05, peak: 0.1 }); osc(c, o, t + 0.07, { f: 1450, type: "sine", a: 0.002, d: 0.09, peak: 0.05 }); },
  // ayna: kısa cam gibi ping
  mirror(c, o, t) { osc(c, o, t, { f: 1568, type: "sine", a: 0.003, d: 0.28, peak: 0.1 }); osc(c, o, t, { f: 2349, type: "sine", a: 0.003, d: 0.16, peak: 0.04 }); },
  // bölüm tamam: yukarı çıkan dört notalık yumuşak çan
  win(c, o, t) { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => { const tt = t + i * 0.1; osc(c, o, tt, { f, type: "sine", a: 0.008, d: i === 3 ? 0.7 : 0.3, peak: 0.13 }); osc(c, o, tt, { f: f * 2, type: "sine", a: 0.008, d: 0.25, peak: 0.03 }); }); },
  // can kaybı: aşağı inen iki yumuşak nota
  heart(c, o, t) { osc(c, o, t, { f: 392, f2: 370, type: "triangle", a: 0.01, d: 0.16, peak: 0.12 }); osc(c, o, t + 0.13, { f: 294, f2: 262, type: "triangle", a: 0.01, d: 0.26, peak: 0.12 }); },
  undo(c, o, t) { osc(c, o, t, { f: 640, f2: 400, type: "sine", a: 0.006, d: 0.09, peak: 0.08 }); },
  hint(c, o, t) { osc(c, o, t, { f: 880, type: "sine", a: 0.01, d: 0.25, peak: 0.07 }); osc(c, o, t + 0.09, { f: 1320, type: "sine", a: 0.01, d: 0.3, peak: 0.05 }); },
  lose(c, o, t) { RECIPES.heart(c, o, t); },
};

// İlk kullanıcı hareketinde silahlanır (tarayıcı politikası + "dokunmadan ses yok").
function arm() { armed = true; try { get(); } catch {} }
for (const ev of ["pointerdown", "touchend", "keydown", "click"]) window.addEventListener(ev, arm, { capture: true, once: true, passive: true });
export const isArmed = () => armed;

function get() {
  if (!armed || !store.get("settings").sound) return null;
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4;
      const master = ctx.createGain(); master.gain.value = 0.8;
      master.connect(comp); comp.connect(ctx.destination); out = master;
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  } catch { ctx = null; return null; }
}
function play(name, delay = 0) {
  const c = get(); if (!c) return;
  try { RECIPES[name](c, out, c.currentTime + 0.005 + delay); } catch {}
}
function vib(p) { if (armed && store.get("settings").haptics && navigator.vibrate) try { navigator.vibrate(p); } catch {} }
export const fx = {
  prime() {},
  exit() { play("exit"); vib(10); },
  mirror(delayMs = 0) { play("mirror", delayMs / 1000); },
  bump() { play("bump"); vib([30, 40, 30]); },
  heart() { play("heart", 0.06); },
  undo() { play("undo"); vib(10); },
  unlock() { play("unlock", 0.05); vib(15); },
  hint() { play("hint"); },
  win() { play("win"); vib([15, 30, 15, 30, 60]); },
  lose() { play("lose"); vib([40, 60, 40]); },
};
