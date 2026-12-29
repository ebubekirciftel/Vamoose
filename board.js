// SVG tahta çizici (onaylı prototipten). Her ok kendi <g> grubunda; dokunuşta
// yalnızca ilgili gruplar yeniden çizilir, çıkış animasyonu CSS/WAAPI ile.
const NS = "http://www.w3.org/2000/svg";
const V = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
const KEYSHAPE = ["circle", "tri", "square", "diamond"];
export const S = 100;
const PAD0 = 10;   // kart kenar payı (birim). Oyun ekranı örnekteki gibi daha geniş pay verir (opts.pad).
const MIR = { fwd: { R: "U", U: "R", L: "D", D: "L" }, back: { R: "D", D: "R", L: "U", U: "L" } };

function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== "") e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
const xy = (c, w) => [c % w, Math.floor(c / w)];
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

function keyGlyph(g, shape, cx, cy, r, fill) {
  if (shape === "circle") el("circle", { cx, cy, r: r * 0.9, fill }, g);
  else if (shape === "tri") el("path", { d: `M${cx} ${cy - r} L${cx + r} ${cy + r * 0.8} L${cx - r} ${cy + r * 0.8}Z`, fill }, g);
  else if (shape === "square") el("rect", { x: cx - r * 0.8, y: cy - r * 0.8, width: r * 1.6, height: r * 1.6, rx: r * 0.2, fill }, g);
  else el("path", { d: `M${cx} ${cy - r} L${cx + r} ${cy} L${cx} ${cy + r} L${cx - r} ${cy}Z`, fill }, g);
}

export class Board {
  // opts: { cb, eyes, edit, reduce }
  constructor(svg, level, opts = {}) {
    this.pad = opts.pad ?? PAD0;
    this.svg = svg; this.L = level; this.opts = opts;
    this.groups = new Map();
    this.marks = null;
    this.build();
  }
  get w() { return this.L.w; }
  // Kafa üçgeni: uç 0.46 hücre önde, taban yarı genişliği 0.38-0.40 hücre. Gecede taban hafif kavisli (örnekteki gibi).
  headPath(hx, hy, dx, dy) {
    const px = -dy, py = dx;
    if (this.night && !this.siyah) {
      const tx = hx + dx * 47, ty = hy + dy * 47, bx = hx - dx * 2, by = hy - dy * 2, a = 38;
      return `M${tx} ${ty} L${bx + px * a} ${by + py * a} Q${bx} ${by} ${bx - px * a} ${by - py * a}Z`;
    }
    const tx = hx + dx * 46, ty = hy + dy * 46, bx = hx - dx * 5, by = hy - dy * 5, a = 40;
    return `M${tx} ${ty} L${bx + px * a} ${by + py * a} L${bx - px * a} ${by - py * a}Z`;
  }
  get h() { return this.L.h; }
  palette() {
    const pal = this.opts.cb ? ["--cb0", "--cb1", "--cb2", "--cb3", "--cb4", "--cb5"] : ["--a0", "--a1", "--a2", "--a3", "--a4", "--a5"];
    return pal.map(cssVar);
  }
  build(state) {
    const { svg, L } = this, w = L.w, h = L.h;
    const PAD = this.pad;
    svg.setAttribute("viewBox", `${-PAD} ${-PAD} ${w * S + 2 * PAD} ${h * S + 2 * PAD}`);
    if (this.opts.big !== false && w * h > 700) svg.classList.add("big");
    svg.textContent = "";
    const theme = document.documentElement.dataset.theme;
    this.siyah = theme === "siyah";
    this.night = theme === "night" || this.siyah;
    this.cols = this.palette();
    this.kcols = [0, 1, 2, 3].map(i => cssVar("--k" + i));
    const defs = el("defs", {}, svg);
    if (this.opts.cb) {
      const pink = this.siyah ? "#000000" : "#0b1328";
      ["stripe", "dot", "check", "wave", "cross", "none"].forEach((p, i) => {
        const pt = el("pattern", { id: "pt" + i, width: 24, height: 24, patternUnits: "userSpaceOnUse" }, defs);
        if (p === "stripe") el("path", { d: "M-6 30 L30 -6 M-6 6 L6 -6 M18 30 L30 18", stroke: pink, "stroke-width": 5, opacity: .35 }, pt);
        if (p === "dot") el("circle", { cx: 12, cy: 12, r: 4, fill: pink, opacity: .35 }, pt);
        if (p === "check") { el("rect", { x: 0, y: 0, width: 12, height: 12, fill: pink, opacity: .25 }, pt); el("rect", { x: 12, y: 12, width: 12, height: 12, fill: pink, opacity: .25 }, pt); }
        if (p === "wave") el("path", { d: "M0 12 Q6 4 12 12 T24 12", stroke: pink, "stroke-width": 4, fill: "none", opacity: .35 }, pt);
        if (p === "cross") el("path", { d: "M12 4 V20 M4 12 H20", stroke: pink, "stroke-width": 4, opacity: .35 }, pt);
      });
    }
    el("rect", { x: -PAD, y: -PAD, width: w * S + 2 * PAD, height: h * S + 2 * PAD, rx: Math.max(28, PAD * 1.4), fill: "var(--board)", stroke: this.night ? "rgba(255,255,255,.06)" : "", "stroke-width": this.night ? 3 : "" }, svg);
    // ızgara: tek desen dolgusu (hücre başına öğe yok; 40x40'ta da hafif). Normal: yuvarlak kare hücre, gece: silik nokta.
    const pid = "cellpt" + (++Board._pid);
    const pt = el("pattern", { id: pid, width: S, height: S, patternUnits: "userSpaceOnUse" }, defs);
    if (this.siyah && !this.opts.edit) el("path", { d: `M0 0 H${S} M0 0 V${S}`, stroke: "var(--cell-line)", "stroke-width": 2 }, pt);
    else if (this.night && !this.opts.edit) el("circle", { cx: S / 2, cy: S / 2, r: 8, fill: "var(--cell-dot)" }, pt);
    else el("rect", { x: 8, y: 8, width: S - 16, height: S - 16, rx: 22, fill: "var(--cell)", stroke: this.opts.edit ? "var(--cell-line)" : "", "stroke-width": this.opts.edit ? 2 : "" }, pt);
    el("rect", { x: 0, y: 0, width: w * S, height: h * S, fill: `url(#${pid})` }, svg);
    this.floorLayer = el("g", {}, svg);
    this.drawFloor();
    this.dugumLayer = el("g", { class: "dugum-layer" }, svg);
    this.rayLayer = el("g", {}, svg);
    this.arrowLayer = el("g", {}, svg);
    this.bombLayer = el("g", { class: "bomb-layer", "pointer-events": "none" }, svg);
    this.rockLayer = el("g", { class: "rock-layer" }, svg);
    this.previewLayer = el("g", { class: "preview-layer" }, svg);
    this.topLayer = el("g", {}, svg);
    this.gateFxLayer = el("g", { class: "gate-fx-layer", "pointer-events": "none" }, svg);
    this.rockNodes = new Map();
    if (L.dugum) this.drawDugum(state);
    this.groups.clear();
    for (const a of L.arrows) {
      if (state && !state.alive[a.id]) continue;
      const g = this.drawArrow(a, {}, state);
      this.arrowLayer.appendChild(g); this.groups.set(a.id, g);
    }
    if (this.onBuilt) this.onBuilt();
  }
  drawFloor() {
    this.floorLayer.textContent = "";
    for (const f of this.L.floor || []) {
      const [x, y] = xy(f.cell, this.L.w);
      const g = el("g", { transform: `translate(${x * S},${y * S})` }, this.floorLayer);
      el("rect", { x: 3, y: 3, width: S - 6, height: S - 6, rx: 16, fill: "#3a5cb0", stroke: "#d4e3ff", "stroke-width": 4 }, g);
      el("rect", { x: 9, y: 9, width: S - 18, height: (S - 18) / 2, rx: 12, fill: "#ffffff", opacity: .10 }, g);
      const dd = f.orient === "fwd" ? "M18 82 L82 18" : "M18 18 L82 82";
      el("path", { d: dd, stroke: "#0b1328", "stroke-width": 18, "stroke-linecap": "round", opacity: .55 }, g);
      el("path", { d: dd, stroke: "#ffffff", "stroke-width": 12, "stroke-linecap": "round" }, g);
      el("path", { d: dd, stroke: "#9cc2ff", "stroke-width": 4, "stroke-linecap": "round", transform: f.orient === "fwd" ? "translate(-3,-3)" : "translate(3,-3)" }, g);
    }
  }
  drawDugum(state, opts = {}) {
    if (!this.L.dugum || !this.dugumLayer || !this.rockLayer) return;
    this.dugumLayer.textContent = "";
    this.rockLayer.textContent = "";
    this.rockNodes.clear();
    const { w } = this.L;
    // 3 kanal: renk + şekil (renk körlüğü dostu, tüm temalarda okunaklı)
    // 0: Turuncu + Daire, 1: Mavi/Turkuaz + Üçgen, 2: Mor + Kare
    const chCols = this.siyah
      ? ["#d9a441", "#56b4d3", "#b388d9"]
      : this.night
        ? ["#e2b86b", "#4cc3e8", "#c08ef2"]
        : ["#f59e0b", "#22d3ee", "#c084fc"];
    const shapePath = (k, cx, cy, r) => {
      const m = k % 3;
      if (m === 0) return `M${cx - r} ${cy} A${r} ${r} 0 1 0 ${cx + r} ${cy} A${r} ${r} 0 1 0 ${cx - r} ${cy}`; // Daire
      if (m === 1) return `M${cx} ${cy - r} L${cx + r * 1.1} ${cy + r * 0.9} H${cx - r * 1.1} Z`; // Üçgen
      return `M${cx - r * 0.9} ${cy - r * 0.9} H${cx + r * 0.9} V${cy + r * 0.9} H${cx - r * 0.9} Z`; // Kare
    };
    const gBits = state && state.dugum ? state.dugum.g : 0;
    const rocks = state && state.dugum ? state.dugum.rocks : (this.L.dugum.rocks || []);
    const channels = this.L.dugum.channels || [];
    const blkCell = opts.blockedCell ?? -1;

    // Şalter (tetik) ve Kapı çizimleri: Kilit/Anahtar'dan tamamen farklı görsel dil
    channels.forEach((ch, k) => {
      const col = chCols[k % chCols.length];
      const isOpen = !!(gBits & (1 << k));
      const hiCh = opts.highlightCh != null ? opts.highlightCh : this._hiCh;
      const isHi = hiCh === k;
      for (const t of ch.triggers) {
        const [x, y] = xy(t, w);
        const g = el("g", { class: "dugum-switch" + (isHi ? " ch-pulse" : ""), "data-ch": k, style: `color:${col}`, transform: `translate(${x * S},${y * S})` }, this.dugumLayer);
        el("rect", { class: "ch-halo", x: 3, y: 3, width: S - 6, height: S - 6, rx: 22, fill: "none", stroke: col, "stroke-width": 6, opacity: 0 }, g);
        el("rect", { x: 10, y: 10, width: S - 20, height: S - 20, rx: 20, fill: col, opacity: .16, stroke: col, "stroke-width": 4.5, "stroke-dasharray": "10 6" }, g);
        // Şalter anahtarı simgesi (pill + kayar top)
        el("rect", { x: 24, y: 52, width: 52, height: 22, rx: 11, fill: this.siyah ? "#080808" : "#0b1328", stroke: col, "stroke-width": 4 }, g);
        el("circle", { cx: isOpen ? 64 : 36, cy: 63, r: 7.5, fill: col }, g);
        // Kanal şekil rozeti (Daire / Üçgen / Kare)
        el("path", { d: shapePath(k, 50, 30, 11), fill: col, opacity: .95 }, g);
      }
      for (const gt of ch.gates) {
        const [x, y] = xy(gt.cell, w);
        const g = el("g", { class: "dugum-gate " + (isOpen ? "open" : "closed") + (isHi ? " ch-pulse" : ""), "data-ch": k, "data-cell": gt.cell, style: `color:${col}`, transform: `translate(${x * S},${y * S})` }, this.dugumLayer);
        el("rect", { class: "ch-halo", x: 2, y: 2, width: S - 4, height: S - 4, rx: 18, fill: "none", stroke: col, "stroke-width": 6, opacity: 0 }, g);
        if (!isOpen) {
          // Kapalı kapı: kalın yatay kiriş + raf yüzeyi (taş üstünde durur) + ortada kanal şekli
          const hi = gt.cell === blkCell;
          el("rect", { x: 6, y: 8, width: S - 12, height: S - 16, rx: 14, fill: this.siyah ? "#18181c" : "#162038", stroke: hi ? "var(--bad)" : col, "stroke-width": hi ? 7 : 5 }, g);
          el("line", { x1: 14, y1: 28, x2: S - 14, y2: 28, stroke: col, "stroke-width": 6, "stroke-linecap": "round", opacity: .85 }, g);
          el("line", { x1: 14, y1: 72, x2: S - 14, y2: 72, stroke: col, "stroke-width": 6, "stroke-linecap": "round", opacity: .85 }, g);
          el("rect", { x: 10, y: 10, width: S - 20, height: 9, rx: 4, fill: col, opacity: .55 }, g);
          el("path", { d: shapePath(k, 50, 50, 12), fill: col, opacity: .95 }, g);
        } else {
          // Açık kapı: kenarlara çekilmiş iki çene + silik kanal şekli (yılan ve taş geçer)
          el("rect", { x: 6, y: 10, width: 14, height: S - 20, rx: 5, fill: col, opacity: .55 }, g);
          el("rect", { x: S - 20, y: 10, width: 14, height: S - 20, rx: 5, fill: col, opacity: .55 }, g);
          el("rect", { x: 12, y: 12, width: S - 24, height: S - 24, rx: 14, fill: "none", stroke: col, "stroke-width": 2.5, "stroke-dasharray": "6 8", opacity: .4 }, g);
          el("path", { d: shapePath(k, 50, 50, 9), fill: "none", stroke: col, "stroke-width": 3, opacity: .6 }, g);
        }
      }
    });

    // Usta II: Makas kareleri (kalın ok = şu anki yön, ince kesikli ok = sonraki yön)
    const sws = this.L.dugum.switches || [];
    if (sws.length) {
      const mBits = state && state.dugum ? (state.dugum.m | 0) : sws.reduce((a, s, k) => a | (s.start ? 1 << k : 0), 0);
      const flip = new Set(opts.swFlip || []);
      const disc = this.siyah ? "#0c0c0c" : this.night ? "#26282e" : "#ffffff";
      const rim = this.siyah ? "#d8d2c4" : this.night ? "#e7e5e4" : "#1e293b";
      const on = this.siyah ? "#9be28f" : this.night ? "#5ee38a" : "#15803d";
      const off = this.siyah ? "#8a857a" : this.night ? "#9ca3af" : "#64748b";
      const ANG = { U: 0, R: 90, D: 180, L: 270 };
      sws.forEach((sw, k) => {
        const [x, y] = xy(sw.cell, w);
        const act = (mBits >> k) & 1 ? sw.b : sw.a, nxt = (mBits >> k) & 1 ? sw.a : sw.b;
        const hi = sw.cell === blkCell;
        const g0 = el("g", { class: "makas", "data-sw": k, transform: `translate(${x * S},${y * S})` }, this.dugumLayer);
        const g = el("g", { class: "makas-in" + (flip.has(k) ? " sw-flip" : "") }, g0);   // CSS dönüşümü iç grupta (dış grubun translate'ı bozulmasın)
        el("rect", { class: "sw-halo", x: 1, y: 1, width: S - 2, height: S - 2, rx: 26, fill: "none", stroke: on, "stroke-width": 7, opacity: 0 }, g);
        el("rect", { x: 5, y: 5, width: S - 10, height: S - 10, rx: 24, fill: disc, stroke: hi ? "var(--bad)" : rim, "stroke-width": hi ? 8 : 5 }, g);
        const gn = el("g", { transform: `rotate(${ANG[nxt]} 50 50)` }, g);
        el("path", { d: "M50 54 L50 30", stroke: off, "stroke-width": 6, "stroke-linecap": "round", "stroke-dasharray": "5 7" }, gn);
        el("path", { d: "M50 13 L61 29 L39 29 Z", fill: "none", stroke: off, "stroke-width": 4.5, "stroke-linejoin": "round" }, gn);
        const ga = el("g", { class: "sw-arrow", transform: `rotate(${ANG[act]} 50 50)` }, g);
        el("path", { d: "M50 58 L50 30", stroke: on, "stroke-width": 13, "stroke-linecap": "round" }, ga);
        el("path", { d: "M50 9 L67 33 L33 33 Z", fill: on, stroke: on, "stroke-width": 4, "stroke-linejoin": "round" }, ga);
        el("circle", { cx: 50, cy: 50, r: 9, fill: rim }, g);
      });
    }

    // Efsane I: portal çiftleri (aynı renk halka + aynı harf; renk körü oyuncu harften eşleştirir)
    const ports = this.L.dugum.portals || [];
    if (ports.length) {
      const PC = this.siyah ? ["#5eead4", "#fdba74", "#f9a8d4", "#c4b5fd"] : this.night ? ["#2dd4bf", "#fb923c", "#f472b6", "#a78bfa"] : ["#0d9488", "#ea580c", "#db2777", "#7c3aed"];
      ports.forEach((pr, k) => {
        const col = PC[k % PC.length];
        for (const c of pr) {
          const [x, y] = xy(c, w);
          const g = el("g", { class: "portal", "data-portal": k, "data-cell": c, transform: `translate(${x * S},${y * S})` }, this.dugumLayer);
          el("circle", { cx: 50, cy: 50, r: 40, fill: col, opacity: .16 }, g);
          el("circle", { class: "portal-ring", cx: 50, cy: 50, r: 39, fill: "none", stroke: col, "stroke-width": 7 }, g);
          el("circle", { cx: 50, cy: 50, r: 27, fill: "none", stroke: col, "stroke-width": 3.5, "stroke-dasharray": "7 6", opacity: .75 }, g);
          const t = el("text", { x: 50, y: 52, "text-anchor": "middle", "dominant-baseline": "central", "font-size": 36, "font-weight": 800, fill: col }, g);
          t.textContent = "ABCD"[k % 4];
        }
      });
    }
    this.drawBombs(state);

    // Düşen taşlar
    for (const rc of rocks) {
      const [x, y] = xy(rc, w);
      const hi = rc === blkCell;
      const g = el("g", { class: "dugum-rock", "data-rock-cell": rc, transform: `translate(${x * S},${y * S})` }, this.rockLayer);
      // Dolgun kaya: düzensiz taş silueti, üstte sıcak ışık yüzeyi, altta koyu pah/gölge, çatlaklar (ok yok)
      const uid = "rk" + rc;
      const edge = hi ? "var(--bad)" : (this.siyah ? "#f1d3aa" : this.night ? "#2a1a0f" : "#3a2414");
      el("ellipse", { cx: 51, cy: 89, rx: 37, ry: 6.5, fill: "#000", opacity: this.siyah ? .55 : .32 }, g);
      const body = el("path", { d: "M20 30 L31 13 L55 8 L77 15 L90 33 L92 57 L83 80 L62 90 L36 89 L15 77 L8 55 L11 39 Z", fill: "#9a7048", stroke: edge, "stroke-width": hi ? 6 : 3.6, "stroke-linejoin": "round" }, g);
      el("path", { d: "M20 30 L31 13 L55 8 L77 15 L90 33 L80 39 L58 35 L39 41 L19 43 L11 39 Z", fill: "#d9b07c" }, g);
      el("path", { d: "M31 13 L55 8 L60 20 L40 24 Z", fill: "#f1d6a8", opacity: .9 }, g);
      el("path", { d: "M15 77 L36 89 L62 90 L83 80 L78 70 L60 79 L38 78 L22 68 Z", fill: "#5e3f25", opacity: .85 }, g);
      el("path", { d: "M90 33 L92 57 L83 80 L74 74 L82 56 L80 39 Z", fill: "#6d4a2c", opacity: .7 }, g);
      el("path", { d: "M44 27 L49 41 L43 53 L50 66", fill: "none", stroke: "#3b2413", "stroke-width": 3.2, "stroke-linecap": "round", "stroke-linejoin": "round" }, g);
      el("path", { d: "M49 41 L62 46 L70 42", fill: "none", stroke: "#3b2413", "stroke-width": 2.8, "stroke-linecap": "round", "stroke-linejoin": "round" }, g);
      el("path", { d: "M24 58 L34 62 L37 72", fill: "none", stroke: "#3b2413", "stroke-width": 2.6, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: .9 }, g);
      el("circle", { cx: 68, cy: 60, r: 2.4, fill: "#5a3a20", opacity: .8 }, g);
      el("circle", { cx: 30, cy: 50, r: 1.8, fill: "#5a3a20", opacity: .7 }, g);
      this.rockNodes.set(rc, g);
    }
  }
  // Efsane I: bomba yılan sayacı (kalan = timer - çıkan yılan sayısı; durumdan türetildiği için Geri al / Çıkmazdan dön birebir geri getirir).
  // Rozet başın arkasındaki karede durur (baş ve gözler görünür kalır); 3 ve altı kırmızı uyarı.
  drawBombs(state) {
    if (!this.bombLayer) return;
    this.bombLayer.textContent = "";
    const A = this.L.arrows, N = A.length;
    const ds = state && state.dugum ? state.dugum : null;
    const gone = ds ? N - ds.aliveCount : 0;
    for (const a of A) {
      if (!(a.timer > 0)) continue;
      if (ds && !ds.alive[a.id]) continue;
      const rem = a.timer - gone;
      const c = a.cells[Math.max(0, a.cells.length - 2)];
      const [x, y] = xy(c, this.L.w);
      const warn = rem <= 3;
      const g = el("g", { class: "bomb-badge" + (warn ? " warn" : "") + (rem <= 0 ? " dead" : ""), "data-bomb": a.id, transform: `translate(${x * S + 50},${y * S + 50})` }, this.bombLayer);
      el("path", { d: "M16 -22 Q24 -36 36 -34", stroke: "#fbbf24", "stroke-width": 6, fill: "none", "stroke-linecap": "round" }, g);
      el("circle", { class: "bomb-disc", cx: 0, cy: 0, r: 30, fill: warn ? "#dc2626" : "#111827", stroke: "#ffffff", "stroke-width": 5 }, g);
      const t = el("text", { x: 0, y: 2, "text-anchor": "middle", "dominant-baseline": "central", "font-size": 34, "font-weight": 900, fill: "#ffffff" }, g);
      t.textContent = String(Math.max(0, rem));
    }
  }
  pulsePortals(pairs, reduce) {
    if (reduce || !this.dugumLayer) return;
    for (const k of new Set(pairs)) this.dugumLayer.querySelectorAll(`.portal[data-portal="${k}"]`).forEach(g => { g.classList.remove("pulse"); void g.getBBox; g.classList.add("pulse"); setTimeout(() => g.classList.remove("pulse"), 700); });
  }
  // v0.4.1: çıkan yılanın kuyruğu taşın iniş yolundaki kareleri terk edene kadar taş eski yerinde bekler,
  // sonra boşluğa düşer (taş kayan yılanın içinden geçmez). ex: { id, ray } = çıkan yılan ve çıkış ışını.
  rockDropDelays(drops, ex) {
    const out = drops.map(() => 0);
    if (!ex || ex.id == null) return out;
    const L = this.L, w = L.w, a = L.arrows[ex.id];
    if (!a) return out;
    const ray = ex.ray || [];
    const mir = new Map((L.floor || []).map(f => [f.cell, f.orient]));
    const ctr = c => [(c % w) * S + S / 2, Math.floor(c / w) * S + S / 2];
    const pts = a.cells.map(ctr);
    const headIdx = pts.length - 1;
    for (const c of ray) pts.push(ctr(c));
    let dir = a.dir;
    for (const c of ray) if (mir.has(c)) dir = MIR[mir.get(c)][dir];
    const last = pts[pts.length - 1], [fx_, fy_] = V[dir];
    const bodyLen = (a.cells.length - 1) * S;
    pts.push([last[0] + fx_ * (bodyLen + 3 * S), last[1] + fy_ * (bodyLen + 3 * S)]);
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = cum[cum.length - 1], headD = cum[headIdx];
    const pathCells = a.cells.concat(ray);
    const dur = Math.min(650, 380 + 11 * (ray.length + a.cells.length + 1)) * (Board.timeScale || 1);
    drops.forEach((d, j) => {
      const x = d.from % w; let far = -1;
      for (let c = d.from; c <= d.to; c += w) { if (c % w !== x) break; const i = pathCells.lastIndexOf(c); if (i > far) far = i; }
      if (far < 0) return;
      const need = cum[far] + 0.85 * S;   // kuyruğun yuvarlak ucu da kareden çıksın
      let e = (need + bodyLen - headD) / Math.max(1, total - headD);
      e = Math.max(0, Math.min(1, e));
      const k = e < 0.5 ? Math.sqrt(e / 2) : 1 - Math.sqrt((1 - e) / 2);
      out[j] = Math.round(k * dur) + 30;
    });
    return out;
  }
  animateRockDrops(drops, reduce, ex) {
    if (!drops || !drops.length || reduce) return;
    const { w } = this.L;
    const delays = ex ? this.rockDropDelays(drops, ex) : drops.map(() => 0);
    drops.forEach((d, j) => {
      const node = this.rockNodes && this.rockNodes.get(d.to);
      if (!node) return;
      const y0 = (d.from / w) | 0, y1 = (d.to / w) | 0;
      const dy = (y1 - y0) * S;
      if (dy <= 0) return;
      const [x, y] = xy(d.to, w);
      node.animate([
        { transform: `translate(${x * S}px,${y * S - dy}px)` },
        { transform: `translate(${x * S}px,${y * S}px)` }
      ], { duration: Math.min(340, 140 + (y1 - y0) * 45) * Board.timeScale, delay: delays[j] || 0, fill: "backwards", easing: "cubic-bezier(.22,.85,.35,1)" });
    });
  }
  showRockPreview(pv) {
    if (!this.previewLayer) return;
    this.previewLayer.textContent = "";
    if (!pv) return;
    const { w } = this.L;
    const [x0, y0] = xy(pv.from, w), [x1, y1] = xy(pv.to, w);
    const col = pv.kind === "gate" ? "#f59e0b" : "#38bdf8";
    if (pv.to === pv.from) {
      el("rect", { x: x0 * S + 8, y: y0 * S + 8, width: S - 16, height: S - 16, rx: 16, fill: "none", stroke: "#94a3b8", "stroke-width": 5, "stroke-dasharray": "8 6" }, this.previewLayer);
      return;
    }
    const cx = x0 * S + S / 2;
    el("line", { x1: cx, y1: y0 * S + S / 2, x2: cx, y2: y1 * S + S / 2, stroke: col, "stroke-width": 8, "stroke-dasharray": "12 10", "stroke-linecap": "round", opacity: .88 }, this.previewLayer);
    const g = el("g", { transform: `translate(${x1 * S},${y1 * S})`, opacity: .85 }, this.previewLayer);
    el("polygon", { points: "18,14 82,14 90,34 86,84 14,84 10,34", fill: col, "fill-opacity": .24, stroke: col, "stroke-width": 5, "stroke-dasharray": "10 6", "stroke-linejoin": "round" }, g);
    el("path", { d: "M38 48 L50 62 L62 48", fill: "none", stroke: col, "stroke-width": 6, "stroke-linecap": "round", "stroke-linejoin": "round" }, g);
  }
  clearRockPreview() {
    if (this.previewLayer) this.previewLayer.textContent = "";
  }
  highlightChannel(chIdx, ms = 1500) {
    if (!this.dugumLayer) return;
    clearTimeout(this._hiChT);
    this._hiCh = chIdx;
    for (const node of this.dugumLayer.querySelectorAll(".ch-pulse")) node.classList.remove("ch-pulse");
    if (chIdx == null || chIdx < 0) return;
    for (const node of this.dugumLayer.querySelectorAll(`[data-ch="${chIdx}"]`)) node.classList.add("ch-pulse");
    this._hiChT = setTimeout(() => {
      this._hiCh = null;
      if (!this.dugumLayer) return;
      for (const node of this.dugumLayer.querySelectorAll(".ch-pulse")) node.classList.remove("ch-pulse");
    }, ms);
  }
  // flags: { blocker, failed, hint, stuck, dim }
  // v0.3 çizim: onaylı örnekler (vamoose_ornek/mock*.png normal, gece*.png gece). Gövde 0.56 hücre, yuvarlak eklem,
  // üçgen kafa (gece: arkası hafif kavisli), kafada yönü gösteren iki göz (her yılanda, renkten bağımsız yön ipucu).
  drawArrow(a, flags = {}, state) {
    const w = this.L.w, night = this.night;
    const pts = a.cells.map(c => { const [x, y] = xy(c, w); return [x * S + S / 2, y * S + S / 2]; });
    const [dx, dy] = V[a.dir];
    const g = el("g", { class: "arrow" + (flags.blocker ? " blocker" : "") + (flags.failed ? " failed" : "") + (flags.hint ? " hinted" : ""), "data-id": a.id });
    const head = pts[pts.length - 1];
    const single = pts.length === 1;
    const bodyEnd = [head[0] - dx * 5, head[1] - dy * 5];
    const line = single ? `${head[0] - dx * 18},${head[1] - dy * 18} ${head[0]},${head[1]}` : pts.slice(0, -1).map(p => p.join(",")).join(" ") + " " + bodyEnd.join(",");
    const c = this.cols[a.color % 6];
    const hl = flags.blocker || flags.hint;
    const px = -dy, py = dx;
    const tipD = this.headPath(head[0], head[1], dx, dy);
    const hlCol = flags.blocker ? (night ? "#c9c5bc" : "#ffffff") : "var(--brand)";
    if (hl) {
      el("polyline", { points: line, fill: "none", stroke: hlCol, "stroke-width": 92, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: .3, class: "pulse" }, g);
      el("polyline", { points: line, fill: "none", stroke: hlCol, "stroke-width": 72, "stroke-linecap": "round", "stroke-linejoin": "round" }, g);
      el("path", { d: tipD, fill: hlCol, stroke: hlCol, "stroke-width": 24, "stroke-linejoin": "round" }, g);
    }
    if (flags.failed) {
      const ring = this.siyah ? "#080808" : night ? "#1b1c20" : "#0b1328";
      el("polyline", { points: line, fill: "none", stroke: "var(--bad)", "stroke-width": 80, "stroke-linecap": "round", "stroke-linejoin": "round" }, g);
      el("polyline", { points: line, fill: "none", stroke: ring, "stroke-width": 66, "stroke-linecap": "round", "stroke-linejoin": "round" }, g);
      el("path", { d: tipD, fill: "none", stroke: "var(--bad)", "stroke-width": 30, "stroke-linejoin": "round" }, g);
    }
    // gece: yumuşak gölge (filtre yok: büyük tahtada hızlı)
    if (night && !this.siyah && !hl && !flags.failed) {
      el("polyline", { class: "fx", points: line, fill: "none", stroke: "#0e0f12", "stroke-width": 58, "stroke-linecap": "round", "stroke-linejoin": "round", transform: "translate(0,7)", opacity: .45 }, g);
      el("path", { class: "fx", d: tipD, fill: "#0e0f12", stroke: "#0e0f12", "stroke-width": 8, "stroke-linejoin": "round", transform: "translate(0,7)", opacity: .45 }, g);
    }
    const op = flags.dim ? .35 : undefined;
    el("polyline", { points: line, fill: "none", stroke: c, "stroke-width": 56, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: op }, g);
    if (this.opts.cb) el("polyline", { points: line, fill: "none", stroke: `url(#pt${a.color % 6})`, "stroke-width": 56, "stroke-linecap": "round", "stroke-linejoin": "round" }, g);
    el("path", { d: tipD, fill: c, stroke: c, "stroke-width": night ? 8 : 4, "stroke-linejoin": "round", opacity: op }, g);
    if (night && !this.siyah && !single) el("polyline", { class: "fx", points: line, fill: "none", stroke: "#ffffff", "stroke-width": 17, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: .10, transform: "translate(-7,-7)" }, g);
    if (!flags.dim && !(single && (a.type === "lock" || a.keyColor != null))) {
      // gözler: tek beyaz yol + tek göz bebeği yolu (az öğe)
      const big = flags.failed ? 0.8 : 1;
      const back = night ? 10 : 12, side = night ? 14 : 13, er = night ? 10.5 : 10;
      const ex = head[0] - dx * back, ey = head[1] - dy * back;
      let dw = "", dp = "";
      [1, -1].forEach(sg => {
        const cx = ex + px * side * sg, cy = ey + py * side * sg, r = er * big;
        dw += `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
        const qx = cx + dx * er * .35, qy = cy + dy * er * .35, q = er * .55;
        dp += `M${qx - q} ${qy}a${q} ${q} 0 1 0 ${2 * q} 0a${q} ${q} 0 1 0 ${-2 * q} 0`;
      });
      el("path", { d: dw, fill: this.siyah ? "#c9c5bc" : night ? "#d9d6cf" : "#ffffff" }, g);
      el("path", { d: dp, fill: this.siyah ? "#000000" : night ? "#1c1d21" : "#14141e" }, g);
      if (flags.failed) [1, -1].forEach(sg => {
        const cx = ex + px * side * sg, cy = ey + py * side * sg;
        const bx = cx - dx * 12, by = cy - dy * 12;
        const ox = bx + px * 10 * sg, oy = by + py * 10 * sg, ix = bx - px * 9 * sg + dx * 5, iy = by - py * 9 * sg + dy * 5;
        el("path", { d: `M${ox} ${oy} L${ix} ${iy}`, stroke: this.siyah ? "#000000" : night ? "#1c1d21" : "#0b1328", "stroke-width": 5, "stroke-linecap": "round" }, g);
      });
    }
    // rozet gövdenin ortasında (kafada değil); tek hücreli okta hücre merkezinin biraz gerisinde
    const bi = pts.length >= 3 ? Math.floor((pts.length - 2) / 2) : 0;
    const mid = single ? [head[0] - dx * 20, head[1] - dy * 20] : pts[bi];
    if (a.type === "lock" || a.keyColor != null) {
      const isLock = a.type === "lock";
      const open = isLock && state && (state.keyOpen & (1 << a.lc));
      const kc = this.kcols[isLock ? a.lc : a.keyColor];
      const b = el("g", { transform: `translate(${mid[0]},${mid[1]})${single ? " scale(.86)" : ""}`, class: isLock ? "badge-lock" : "badge-key" }, g);
      if (isLock) {
        // kilit: koyu yuvarlatılmış kare + renkli kalın çerçeve + beyaz asma kilit + şekil
        const lockFill = this.siyah ? "#080808" : "#0b1328", paper = this.siyah ? "#c9c5bc" : "#fff";
        el("rect", { x: -37, y: -37, width: 74, height: 74, rx: 18, fill: lockFill, stroke: kc, "stroke-width": 8 }, b);
        el("path", { d: open ? "M-13 -5 V-15 a13 13 0 0 1 26 0 V-20" : "M-13 -5 V-15 a13 13 0 0 1 26 0 V-5", fill: "none", stroke: open ? kc : paper, "stroke-width": 7, "stroke-linecap": "round", transform: open ? "translate(0,-3)" : undefined }, b);
        el("rect", { x: -20, y: -6, width: 40, height: 30, rx: 7, fill: open ? kc : paper }, b);
        keyGlyph(b, KEYSHAPE[a.lc], 0, 9, 8, lockFill);
      } else {
        // anahtar: renkli dolu daire + koyu anahtar + beyaz halka
        const keyInk = this.siyah ? "#080808" : "#0b1328", keyPaper = this.siyah ? "#c9c5bc" : "#fff";
        el("circle", { r: 37, fill: kc, stroke: keyPaper, "stroke-width": 6 }, b);
        el("circle", { cx: -12, cy: 0, r: 12, fill: "none", stroke: keyInk, "stroke-width": 7 }, b);
        el("path", { d: "M0 0 H26 M17 0 V11 M25 0 V10", stroke: keyInk, "stroke-width": 7, "stroke-linecap": "round" }, b);
        keyGlyph(b, KEYSHAPE[a.keyColor], -12, 0, 4.5, keyInk);
      }
    }
    if (flags.stuck) a.cells.forEach(cc => { const [x, y] = xy(cc, w); el("rect", { x: x * S + 6, y: y * S + 6, width: S - 12, height: S - 12, rx: 18, fill: "none", stroke: "var(--bad)", "stroke-width": 6, "stroke-dasharray": "10 8" }, g); });
    return g;
  }
  redraw(id, flags, state) {
    const old = this.groups.get(id);
    if (!old) return null;
    const g = this.drawArrow(this.L.arrows[id], flags, state);
    old.replaceWith(g); this.groups.set(id, g);
    return g;
  }
  // Başarısız dokunuş: kırmızı noktalı ışın, engelleyen beyaz çerçeve + nabız, çarpan kırmızı çerçeve.
  pulseSwitch(k) {
    const n = this.dugumLayer && this.dugumLayer.querySelector(`.makas[data-sw="${k}"]`);
    if (!n) return; n.classList.remove("sw-pulse"); void n.getBoundingClientRect(); n.classList.add("sw-pulse");
  }
  markFail(id, blockedBy, rayCells, state) {
    this.clearMarks(state);
    const a = this.L.arrows[id], w = this.L.w;
    const [hx, hy] = xy(a.cells[a.cells.length - 1], w);
    if (rayCells && rayCells.length) {
      const pts = [`${hx * S + S / 2},${hy * S + S / 2}`].concat(rayCells.map(c => { const [x, y] = xy(c, w); return `${x * S + S / 2},${y * S + S / 2}`; }));
      el("polyline", { points: pts.join(" "), fill: "none", stroke: "var(--bad)", "stroke-width": 7, "stroke-dasharray": "2 16", "stroke-linecap": "round", opacity: .9 }, this.rayLayer);
    }
    const gf = this.redraw(id, { failed: true }, state);
    if (gf) this.topLayer.appendChild(gf);
    if (blockedBy != null && blockedBy >= 0 && blockedBy !== id) {
      const gb = this.redraw(blockedBy, { blocker: true }, state);
      if (gb) this.topLayer.appendChild(gb);
    }
    this.marks = { id, blockedBy };
    return gf;
  }
  clearMarks(state) {
    this.rayLayer.textContent = "";
    if (!this.marks) return;
    const { id, blockedBy } = this.marks;
    this.marks = null;
    for (const k of [id, blockedBy]) if (k != null && k >= 0 && this.groups.has(k)) {
      const g = this.redraw(k, k === this.hintId ? { hint: true } : {}, state);
      if (g) this.arrowLayer.appendChild(g);
    }
  }
  setHint(id, state) {
    if (this.hintId != null && this.groups.has(this.hintId)) this.redraw(this.hintId, {}, state);
    this.hintId = id;
    if (id != null) { const g = this.redraw(id, { hint: true }, state); if (g) this.topLayer.appendChild(g); }
  }
  refreshLocks(state) {
    for (const a of this.L.arrows) if (a.type === "lock" && this.groups.has(a.id)) this.redraw(a.id, a.id === this.hintId ? { hint: true } : {}, state);
  }
  // Çıkış: kafa önde kayar, ucu çıkınca solar.
  animateExit(id, rayLen, reduce) {
    const g = this.groups.get(id);
    if (!g) return;
    this.groups.delete(id);
    if (this.hintId === id) this.hintId = null;
    const a = this.L.arrows[id];
    const [dx, dy] = V[a.dir];
    const cells = rayLen + a.cells.length + 1;
    const dist = cells * S;
    const dur = reduce ? 80 : Math.min(650, 380 + 11 * cells) * (Board.timeScale || 1);
    const anim = g.animate(reduce
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [{ transform: "translate(0px,0px)", opacity: 1 }, { transform: `translate(${dx * dist * 0.75}px,${dy * dist * 0.75}px)`, opacity: 1, offset: 0.75 }, { transform: `translate(${dx * dist}px,${dy * dist}px)`, opacity: 0 }],
      { duration: dur, easing: "cubic-bezier(.5,0,.9,.4)", fill: "forwards" });
    anim.onfinish = () => g.remove();
  }
  // Tüm çıkışlar (düz, kıvrık, aynalı): ok, gerçek bükülmüş yol boyunca kayar (aynaya kadar gider, 90° döner, devam eder).
  // Yılan gibi: gövde kafayı izler. Her karede yalnızca birkaç özniteliği günceller (12x12'de hafif).
  // Dönüş: ok yoldaysa true; ayna yoksa false (çağıran düz animasyonu kullanır).
  animateExitPath(id, rayCells, reduce, exitDir) {
    const L = this.L, w = L.w, a = L.arrows[id];
    const mir = new Map((L.floor || []).map(f => [f.cell, f.orient]));
    if (reduce) return false;   // azaltılmış hareket: animateExit hızlı solma yapar
    const g0 = this.groups.get(id); if (!g0) return false;
    this.groups.delete(id); if (this.hintId === id) this.hintId = null;
    g0.remove();
    const ctr = c => [(c % w) * S + S / 2, Math.floor(c / w) * S + S / 2];
    const pts = a.cells.map(ctr);
    const headIdx = pts.length - 1;
    for (const c of rayCells) pts.push(ctr(c));
    // v0.4.4: portal sıçraması. ex.cells giriş portalını, hemen ardından eş çıkış portalını içerir; aradaki parça çizilmez.
    const pairOf = new Map();
    for (const pr of ((L.dugum && L.dugum.portals) || [])) { pairOf.set(pr[0], pr[1]); pairOf.set(pr[1], pr[0]); }
    const jump = pts.map(() => false);   // jump[i]: pts[i-1] -> pts[i] portal sıçraması
    for (let j = 0; j + 1 < rayCells.length; j++) if (pairOf.get(rayCells[j]) === rayCells[j + 1]) jump[a.cells.length + j + 1] = true;
    let dir = a.dir;
    for (const c of rayCells) if (mir.has(c)) dir = MIR[mir.get(c)][dir];
    if (exitDir) dir = exitDir;   // Usta II: makaslarda dönen yolun son yönü
    const last = pts[pts.length - 1], [fx_, fy_] = V[dir];
    const bodyLen = (a.cells.length - 1) * S;
    pts.push([last[0] + fx_ * (bodyLen + 3 * S), last[1] + fy_ * (bodyLen + 3 * S)]);
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + (jump[i] ? 0 : Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])));
    const total = cum[cum.length - 1], headD = cum[headIdx];
    const at = (d) => {                                   // yol üzerinde d uzaklığındaki nokta + yön
      d = Math.max(0, Math.min(total, d));
      let i = 1; while (i < cum.length - 1 && (cum[i] < d || (jump[i] && cum[i] <= d))) i++;
      if (jump[i]) {   // sıçramanın tam üstü: çıkış portalında, sonraki parçanın yönüyle
        let k = i + 1; while (k < pts.length - 1 && jump[k]) k++;
        const ddx = pts[k][0] - pts[i][0], ddy = pts[k][1] - pts[i][1], mm = Math.hypot(ddx, ddy) || 1;
        return { x: pts[i][0], y: pts[i][1], ux: ddx / mm, uy: ddy / mm, i };
      }
      const t = (d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
      const dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1], m = Math.hypot(dx, dy) || 1;
      return { x: pts[i - 1][0] + dx * t, y: pts[i - 1][1] + dy * t, ux: dx / m, uy: dy / m, i };
    };
    const c = this.cols[a.color % 6];
    const g = el("g", { class: "arrow exiting" }, this.topLayer);
    const mk = (attrs) => el("path", { fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round", ...attrs }, g);
    const night = this.night;
    const shadow = (night && !this.siyah) ? mk({ class: "fx", stroke: "#0e0f12", "stroke-width": 58, opacity: .45, transform: "translate(0,7)" }) : null;
    const body = mk({ stroke: c, "stroke-width": 56 });
    const pat = this.opts.cb ? mk({ stroke: `url(#pt${a.color % 6})`, "stroke-width": 56 }) : null;
    const shine = (night && !this.siyah) ? mk({ class: "fx", stroke: "#fff", "stroke-width": 17, opacity: .10, transform: "translate(-7,-7)" }) : null;
    const tipEl = el("path", { fill: c, stroke: c, "stroke-width": night ? 8 : 4, "stroke-linejoin": "round" }, g);
    const eyes = el("g", {}, g);
    const ew = this.siyah ? "#c9c5bc" : night ? "#d9d6cf" : "#fff";
    const ep = this.siyah ? "#000000" : night ? "#1c1d21" : "#14141e";
    [1, -1].forEach(sg => { el("circle", { cx: night ? -10 : -12, cy: (night ? 14 : 13) * sg, r: night ? 10.5 : 10, fill: ew }, eyes); el("circle", { cx: (night ? -10 : -12) + 3.6, cy: (night ? 14 : 13) * sg, r: 5.6, fill: ep }, eyes); });
    const cells = rayCells.length + a.cells.length + 1;
    const dur = Math.min(650, 380 + 11 * cells) * (Board.timeScale || 1);   // v0.2.2: ~1.5x yavaş (400-650 ms)
    const t0 = performance.now();
    // v0.3.1: büyük tahtada (gece) çıkış animasyonu sırasında gölge/parlama yolları geçici kapalı (4× yavaş CPU'da kare düşüşü); bitince geri gelir
    const svgB = this.svg, bigB = svgB.classList.contains("big"); if (bigB) { svgB._anim = (svgB._anim || 0) + 1; svgB.classList.add("animating"); }
    const frame = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k);   // yumuşak gir-çık (sürekli hız)
      const hd = headD + (total - headD) * e;
      const head = at(hd), tail = Math.max(0, hd - bodyLen);
      // Gövde kuyruktan kafaya: portal sıçramasında parça giriş portalında biter, yeni parça çıkış portalında başlar (arada çizgi yok).
      const pieces = []; let cur = [at(tail)];
      for (let i = 1; i < pts.length - 1; i++) {
        if (jump[i]) {
          if (cum[i] > tail && cum[i] <= hd) { cur.push({ x: pts[i - 1][0], y: pts[i - 1][1] }); pieces.push(cur); cur = [{ x: pts[i][0], y: pts[i][1] }]; }
          continue;
        }
        if (cum[i] > tail && cum[i] < hd) cur.push({ x: pts[i][0], y: pts[i][1] });
      }
      const hp = at(hd); cur.push({ x: hp.x - hp.ux * 5, y: hp.y - hp.uy * 5 });
      pieces.push(cur);
      const str = pieces.map(pc => pc.map((p, q) => (q ? "L" : "M") + p.x.toFixed(1) + "," + p.y.toFixed(1)).join("")).join("");
      for (const n of [shadow, body, shine, pat]) if (n) n.setAttribute("d", str);
      const ah = at(hd - 18), bh = at(hd + 18); let ux = ah.ux + bh.ux, uy = ah.uy + bh.uy; const um = Math.hypot(ux, uy) || 1; ux /= um; uy /= um;   // köşede kafa yumuşak döner
      const px = -uy, py = ux, tx = head.x + ux * 40, ty = head.y + uy * 40;
      void tx; void ty; void px; void py;
      tipEl.setAttribute("d", this.headPath(head.x, head.y, ux, uy));
      if (eyes) eyes.setAttribute("transform", `translate(${head.x},${head.y}) matrix(${ux},${uy},${-uy},${ux},0,0)`);
      const edge = cum[pts.length - 2], over = hd - edge;   // kafa tahtadan ne kadar çıktı
      g.setAttribute("opacity", over > bodyLen + S * 0.5 ? Math.max(0, 1 - (over - bodyLen - S * 0.5) / (S * 1.5)).toFixed(2) : "1");
      if (k < 1 && g.isConnected) requestAnimationFrame(frame); else { g.remove(); if (bigB && --svgB._anim <= 0) { svgB._anim = 0; setTimeout(() => { if (!svgB._anim) svgB.classList.remove("animating"); }, 60); } }
    };
    requestAnimationFrame(frame);
    return true;
  }
  // v0.4.1 a5: yılan açık kapıdan geçerken kapı çerçevesi kanal renginde parlar, çeneler hafifçe açılır, dışa doğru yumuşak bir halka yayılır.
  gatePassFx(rayCells, openGates, reduce) {
    if (!this.gateFxLayer || !this.L.dugum || !openGates || !openGates.length) return;
    const L = this.L, w = L.w, D = L.dugum;
    const gates = openGates.filter(c => rayCells.includes(c));
    if (!gates.length) return;
    const bodyLen = 0;
    const rayLen = rayCells.length;
    // animateExitPath ile aynı süre hesabı
    const cells = rayLen + 3 + 1;
    const dur = Math.min(650, 380 + 11 * cells) * (Board.timeScale || 1);
    for (const c of gates) {
      const k = D.gateCh ? D.gateCh[c] : -1;
      const node = this.dugumLayer && this.dugumLayer.querySelector(`.dugum-gate[data-cell="${c}"]`);
      const col = (node && node.style.color) || "#f59e0b";
      const idx = rayCells.indexOf(c);
      const frac = Math.min(0.92, (idx + 0.5) / (rayLen + 3));
      const e = frac; const kk = e < 0.5 ? Math.sqrt(e / 2) : 1 - Math.sqrt((1 - e) / 2);
      const delay = Math.max(0, kk * dur - 60);
      const x = (c % w) * S, y = Math.floor(c / w) * S;
      const g = el("g", { class: "gate-pass-fx", transform: `translate(${x},${y})`, opacity: 0 }, this.gateFxLayer);
      const glow = el("rect", { x: 4, y: 4, width: S - 8, height: S - 8, rx: 16, fill: col, opacity: 0 }, g);
      const frame = el("rect", { x: 5, y: 5, width: S - 10, height: S - 10, rx: 16, fill: "none", stroke: col, "stroke-width": 6 }, g);
      const ripple = el("rect", { x: 8, y: 8, width: S - 16, height: S - 16, rx: 14, fill: "none", stroke: col, "stroke-width": 5 }, g);
      const ease = "cubic-bezier(.2,.8,.2,1)";
      if (reduce) {
        g.animate([{ opacity: 0 }, { opacity: .8, offset: .3 }, { opacity: 0 }], { duration: 260, delay, fill: "forwards" }).onfinish = () => g.remove();
        setTimeout(() => g.remove(), delay + 400);
        continue;
      }
      g.animate([{ opacity: 0 }, { opacity: 1, offset: .25 }, { opacity: 1, offset: .6 }, { opacity: 0 }], { duration: 520, delay, easing: "ease-out", fill: "forwards" });
      glow.animate([{ opacity: 0 }, { opacity: .28, offset: .3 }, { opacity: 0 }], { duration: 520, delay, easing: "ease-out", fill: "forwards" });
      frame.animate([{ transform: "scale(1)", strokeWidth: 6 }, { transform: "scale(1.08)", strokeWidth: 8, offset: .35 }, { transform: "scale(1)", strokeWidth: 6 }], { duration: 520, delay, easing: ease, fill: "forwards" });
      frame.style.transformOrigin = `${S / 2}px ${S / 2}px`; frame.style.transformBox = "view-box";
      ripple.animate([{ transform: "scale(.7)", opacity: .9, strokeWidth: 6 }, { transform: "scale(1.45)", opacity: 0, strokeWidth: 1.5 }], { duration: 560, delay: delay + 40, easing: ease, fill: "forwards" });
      ripple.style.transformOrigin = `${S / 2}px ${S / 2}px`; ripple.style.transformBox = "view-box";
      if (node && node.classList.contains("open")) {
        const jaws = [...node.querySelectorAll("rect")].filter(r => r.getAttribute("class") !== "ch-halo" && +r.getAttribute("width") === 14);
        jaws.forEach((j, q) => { const dx = q === 0 ? -5 : 5; j.animate([{ transform: "translateX(0px)" }, { transform: `translateX(${dx}px)`, offset: .35 }, { transform: "translateX(0px)" }], { duration: 520, delay, easing: ease }); });
      }
      setTimeout(() => g.remove(), delay + 800);
    }
  }
  // Kazanma kutlaması: tahtanın ortasından renkli kıvılcımlar + tahtada parlama halkası
  celebrate() {
    const w = this.L.w * S, h = this.L.h * S, cx = w / 2, cy = h / 2;
    const g = el("g", { class: "celebrate" }, this.svg);
    const ring = el("circle", { cx, cy, r: 10, fill: "none", stroke: "var(--brand)", "stroke-width": 14, opacity: .9 }, g);
    ring.animate([{ r: 10, opacity: .9 }, { r: Math.max(w, h) * 0.75, opacity: 0 }], { duration: 900, easing: "cubic-bezier(.2,.8,.2,1)", fill: "forwards" });
    const cols = [...this.cols, "#ffffff", "#ffd166"];
    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * Math.PI * 2 + (i % 3) * 0.2, dist = Math.max(w, h) * (0.3 + (i % 5) * 0.06);
      const sz = 30 + (i % 4) * 12;
      const p = i % 2 ? el("rect", { x: cx - sz / 2, y: cy - sz / 2, width: sz, height: sz * 0.6, rx: 4, fill: cols[i % cols.length] }, g)
                      : el("circle", { cx, cy, r: sz / 2, fill: cols[i % cols.length] }, g);
      p.style.transformOrigin = `${cx}px ${cy}px`; p.style.transformBox = "view-box";
      p.animate([{ transform: "translate(0,0) rotate(0deg) scale(.4)", opacity: 1 }, { transform: `translate(${Math.cos(ang) * dist}px,${Math.sin(ang) * dist}px) rotate(${(i % 2 ? 1 : -1) * 260}deg) scale(1)`, opacity: 1, offset: .7 }, { transform: `translate(${Math.cos(ang) * dist * 1.1}px,${Math.sin(ang) * dist * 1.1 + 80}px) rotate(${(i % 2 ? 1 : -1) * 320}deg) scale(.8)`, opacity: 0 }],
        { duration: 1000 + (i % 4) * 80, easing: "cubic-bezier(.15,.7,.3,1)", fill: "forwards" });
    }
    setTimeout(() => g.remove(), 1200);
  }
  bump(id, reduce) {
    const g = this.groups.get(id);
    if (!g || reduce) return;
    const [dx, dy] = V[this.L.arrows[id].dir];
    g.animate([{ transform: "translate(0px,0px)" }, { transform: `translate(${dx * 30}px,${dy * 30}px)` }, { transform: "translate(0px,0px)" }], { duration: 230, easing: "ease-out" });
  }
  // İstemci koordinatı -> hücre (zoom/CSS dönüşümleri dahil)
  cellAt(clientX, clientY) {
    const m = this.svg.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    const x = Math.floor(p.x / S), y = Math.floor(p.y / S);
    const fx = p.x / S - x, fy = p.y / S - y;
    if (x < 0 || y < 0 || x >= this.L.w || y >= this.L.h) return { cell: -1, x, y, fx, fy, px: p.x, py: p.y };
    return { cell: y * this.L.w + x, x, y, fx, fy, px: p.x, py: p.y };
  }
  // 1 ekran pikseli kaç SVG birimi
  unitsPerPx() { const m = this.svg.getScreenCTM(); return m ? 1 / m.a : 1; }
  // Tahtayı kutuya sığdır
  fit(box) {
    const vw0 = (document.documentElement && document.documentElement.clientWidth) || window.innerWidth || 0;
    const bw = vw0 ? Math.min(box.clientWidth, vw0 - 4) : box.clientWidth, bh = box.clientHeight;
    const PAD = this.pad, vw = this.L.w * S + 2 * PAD, vh = this.L.h * S + 2 * PAD;
    const k = Math.min(bw / vw, bh / vh);
    this.svg.style.width = Math.floor(vw * k) + "px";
    this.svg.style.height = Math.floor(vh * k) + "px";
    return k * S;      // hücre boyu (px)
  }
}

Board.timeScale = 1;
Board._pid = 0;
