// SVG tahta çizici (onaylı prototipten). Her ok kendi <g> grubunda; dokunuşta
// yalnızca ilgili gruplar yeniden çizilir, çıkış animasyonu CSS/WAAPI ile.
const NS = "http://www.w3.org/2000/svg";
const V = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
const KEYSHAPE = ["circle", "tri", "square", "diamond"];
export const S = 100;
const PAD = 10;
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
    this.svg = svg; this.L = level; this.opts = opts;
    this.groups = new Map();
    this.marks = null;
    this.build();
  }
  get w() { return this.L.w; }
  get h() { return this.L.h; }
  palette() {
    const pal = this.opts.cb ? ["--cb0", "--cb1", "--cb2", "--cb3", "--cb4", "--cb5"] : ["--a0", "--a1", "--a2", "--a3", "--a4", "--a5"];
    return pal.map(cssVar);
  }
  build(state) {
    const { svg, L } = this, w = L.w, h = L.h;
    svg.setAttribute("viewBox", `${-PAD} ${-PAD} ${w * S + 2 * PAD} ${h * S + 2 * PAD}`);
    svg.textContent = "";
    this.cols = this.palette();
    this.kcols = [0, 1, 2, 3].map(i => cssVar("--k" + i));
    const defs = el("defs", {}, svg);
    if (this.opts.cb) {
      ["stripe", "dot", "check", "wave", "cross", "none"].forEach((p, i) => {
        const pt = el("pattern", { id: "pt" + i, width: 24, height: 24, patternUnits: "userSpaceOnUse" }, defs);
        if (p === "stripe") el("path", { d: "M-6 30 L30 -6 M-6 6 L6 -6 M18 30 L30 18", stroke: "#0b1328", "stroke-width": 5, opacity: .35 }, pt);
        if (p === "dot") el("circle", { cx: 12, cy: 12, r: 4, fill: "#0b1328", opacity: .35 }, pt);
        if (p === "check") { el("rect", { x: 0, y: 0, width: 12, height: 12, fill: "#0b1328", opacity: .25 }, pt); el("rect", { x: 12, y: 12, width: 12, height: 12, fill: "#0b1328", opacity: .25 }, pt); }
        if (p === "wave") el("path", { d: "M0 12 Q6 4 12 12 T24 12", stroke: "#0b1328", "stroke-width": 4, fill: "none", opacity: .35 }, pt);
        if (p === "cross") el("path", { d: "M12 4 V20 M4 12 H20", stroke: "#0b1328", "stroke-width": 4, opacity: .35 }, pt);
      });
    }
    el("rect", { x: -PAD, y: -PAD, width: w * S + 2 * PAD, height: h * S + 2 * PAD, rx: 28, fill: "var(--board)" }, svg);
    // ızgara: tek path (çok sayıda rect yerine, orta seviye telefonda hızlı)
    let d = "";
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const X = x * S + 4, Y = y * S + 4, Z = S - 8, r = 16;
      d += `M${X + r} ${Y}h${Z - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${Z - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(Z - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(Z - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
    }
    el("path", { d, fill: "var(--cell)", stroke: this.opts.edit ? "var(--cell-line)" : "", "stroke-width": this.opts.edit ? 2 : "" }, svg);
    this.floorLayer = el("g", {}, svg);
    this.drawFloor();
    this.rayLayer = el("g", {}, svg);
    this.arrowLayer = el("g", {}, svg);
    this.topLayer = el("g", {}, svg);
    this.groups.clear();
    for (const a of L.arrows) {
      if (state && !state.alive[a.id]) continue;
      const g = this.drawArrow(a, {}, state);
      this.arrowLayer.appendChild(g); this.groups.set(a.id, g);
    }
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
  // flags: { blocker, failed, hint, stuck, dim }
  drawArrow(a, flags = {}, state) {
    const w = this.L.w;
    const pts = a.cells.map(c => { const [x, y] = xy(c, w); return [x * S + S / 2, y * S + S / 2]; });
    const [dx, dy] = V[a.dir];
    const g = el("g", { class: "arrow" + (flags.blocker ? " blocker" : "") + (flags.failed ? " failed" : "") + (flags.hint ? " hinted" : ""), "data-id": a.id });
    const head = pts[pts.length - 1];
    const tip = [head[0] + dx * 40, head[1] + dy * 40];
    const single = pts.length === 1;
    const line = single ? `${head[0] - dx * 30},${head[1] - dy * 30} ${head[0] + dx * 4},${head[1] + dy * 4}` : pts.map(p => p.join(",")).join(" ") + " " + [head[0] + dx * 10, head[1] + dy * 10].join(",");
    const c = this.cols[a.color % 6];
    const hl = flags.blocker || flags.hint;
    if (hl) {
      const col = flags.blocker ? "#ffffff" : "var(--brand)";
      el("polyline", { points: line, fill: "none", stroke: col, "stroke-width": 98, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: .35, class: "pulse" }, g);
      el("polyline", { points: line, fill: "none", stroke: col, "stroke-width": 74, "stroke-linecap": "round", "stroke-linejoin": "round" }, g);
    }
    if (flags.failed) {
      // kırmızı çerçeve + koyu ara halka: kırmızı (mercan) okta da görünür
      el("polyline", { points: line, fill: "none", stroke: "var(--bad)", "stroke-width": 84, "stroke-linecap": "round", "stroke-linejoin": "round" }, g);
      el("polyline", { points: line, fill: "none", stroke: "#0b1328", "stroke-width": 68, "stroke-linecap": "round", "stroke-linejoin": "round" }, g);
    }
    if (!hl && !flags.failed) el("polyline", { points: line, fill: "none", stroke: "#060b19", "stroke-width": 62, "stroke-linecap": "round", "stroke-linejoin": "round", transform: "translate(0,6)", opacity: .55 }, g);
    const op = flags.dim ? .35 : undefined;
    el("polyline", { points: line, fill: "none", stroke: c, "stroke-width": 56, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: op }, g);
    if (this.opts.cb) el("polyline", { points: line, fill: "none", stroke: `url(#pt${a.color % 6})`, "stroke-width": 56, "stroke-linecap": "round", "stroke-linejoin": "round" }, g);
    el("polyline", { points: line, fill: "none", stroke: "#ffffff", "stroke-width": 10, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: .18, transform: "translate(-6,-8)" }, g);
    const px = -dy, py = dx;
    const tipD = `M${tip[0]} ${tip[1]} L${head[0] + dx * 8 + px * 36} ${head[1] + dy * 8 + py * 36} L${head[0] + dx * 8 - px * 36} ${head[1] + dy * 8 - py * 36}Z`;
    if (flags.failed) { el("path", { d: tipD, fill: "none", stroke: "var(--bad)", "stroke-width": 38, "stroke-linejoin": "round" }, g); el("path", { d: tipD, fill: "none", stroke: "#0b1328", "stroke-width": 24, "stroke-linejoin": "round" }, g); }
    else if (hl) el("path", { d: tipD, fill: "none", stroke: flags.blocker ? "#ffffff" : "var(--brand)", "stroke-width": 28, "stroke-linejoin": "round" }, g);
    el("path", { d: tipD, fill: c, stroke: c, "stroke-width": 10, "stroke-linejoin": "round", opacity: op }, g);
    if (this.opts.eyes !== false && !flags.dim && !(single && (a.type === "lock" || a.keyColor != null))) {
      const ex = head[0] - dx * 8, ey = head[1] - dy * 8;
      const big = flags.failed ? 0.75 : 1;
      [1, -1].forEach(s => {
        const cx = ex + px * 13 * s, cy = ey + py * 13 * s;
        el("ellipse", { cx, cy, rx: 10, ry: 10 * big, fill: "#fff" }, g);
        el("circle", { cx: cx + dx * 3, cy: cy + dy * 3 * big, r: 5, fill: "#0b1328" }, g);
      });
      if (flags.failed) [1, -1].forEach(s => {
        // kaşlar: okun yönüne göre, iç uçlar aşağı (çatık)
        const cx = ex + px * 13 * s, cy = ey + py * 13 * s;
        const bx = cx - dx * 12, by = cy - dy * 12;                 // gözün arkası
        const ox = bx + px * 10 * s, oy = by + py * 10 * s, ix = bx - px * 9 * s + dx * 5, iy = by - py * 9 * s + dy * 5;
        el("path", { d: `M${ox} ${oy} L${ix} ${iy}`, stroke: "#0b1328", "stroke-width": 5, "stroke-linecap": "round" }, g);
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
        el("rect", { x: -37, y: -37, width: 74, height: 74, rx: 18, fill: "#0b1328", stroke: kc, "stroke-width": 8 }, b);
        el("path", { d: open ? "M-13 -5 V-15 a13 13 0 0 1 26 0 V-20" : "M-13 -5 V-15 a13 13 0 0 1 26 0 V-5", fill: "none", stroke: open ? kc : "#fff", "stroke-width": 7, "stroke-linecap": "round", transform: open ? "translate(0,-3)" : undefined }, b);
        el("rect", { x: -20, y: -6, width: 40, height: 30, rx: 7, fill: open ? kc : "#fff" }, b);
        keyGlyph(b, KEYSHAPE[a.lc], 0, 9, 8, "#0b1328");
      } else {
        // anahtar: renkli dolu daire + koyu anahtar + beyaz halka
        el("circle", { r: 37, fill: kc, stroke: "#fff", "stroke-width": 6 }, b);
        el("circle", { cx: -12, cy: 0, r: 12, fill: "none", stroke: "#0b1328", "stroke-width": 7 }, b);
        el("path", { d: "M0 0 H26 M17 0 V11 M25 0 V10", stroke: "#0b1328", "stroke-width": 7, "stroke-linecap": "round" }, b);
        keyGlyph(b, KEYSHAPE[a.keyColor], -12, 0, 4.5, "#0b1328");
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
  animateExitPath(id, rayCells, reduce) {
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
    let dir = a.dir;
    for (const c of rayCells) if (mir.has(c)) dir = MIR[mir.get(c)][dir];
    const last = pts[pts.length - 1], [fx_, fy_] = V[dir];
    const bodyLen = (a.cells.length - 1) * S;
    pts.push([last[0] + fx_ * (bodyLen + 3 * S), last[1] + fy_ * (bodyLen + 3 * S)]);
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = cum[cum.length - 1], headD = cum[headIdx];
    const at = (d) => {                                   // yol üzerinde d uzaklığındaki nokta + yön
      d = Math.max(0, Math.min(total, d));
      let i = 1; while (i < cum.length - 1 && cum[i] < d) i++;
      const t = (d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
      const dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1], m = Math.hypot(dx, dy) || 1;
      return { x: pts[i - 1][0] + dx * t, y: pts[i - 1][1] + dy * t, ux: dx / m, uy: dy / m, i };
    };
    const c = this.cols[a.color % 6];
    const g = el("g", { class: "arrow exiting" }, this.topLayer);
    const mk = (attrs) => el("polyline", { fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round", ...attrs }, g);
    const shadow = mk({ stroke: "#060b19", "stroke-width": 62, opacity: .55, transform: "translate(0,6)" });
    const body = mk({ stroke: c, "stroke-width": 56 });
    const pat = this.opts.cb ? mk({ stroke: `url(#pt${a.color % 6})`, "stroke-width": 56 }) : null;
    const shine = mk({ stroke: "#fff", "stroke-width": 10, opacity: .18, transform: "translate(-6,-8)" });
    const tipEl = el("path", { fill: c, stroke: c, "stroke-width": 10, "stroke-linejoin": "round" }, g);
    const eyes = this.opts.eyes !== false ? el("g", {}, g) : null;
    if (eyes) [1, -1].forEach(sg => { el("ellipse", { cx: -8, cy: 13 * sg, rx: 10, ry: 10, fill: "#fff" }, eyes); el("circle", { cx: -5, cy: 13 * sg, r: 5, fill: "#0b1328" }, eyes); });
    const cells = rayCells.length + a.cells.length + 1;
    const dur = Math.min(650, 380 + 11 * cells) * (Board.timeScale || 1);   // v0.2.2: ~1.5x yavaş (400-650 ms)
    const t0 = performance.now();
    const frame = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k);   // yumuşak gir-çık (sürekli hız)
      const hd = headD + (total - headD) * e;
      const head = at(hd), tail = Math.max(0, hd - bodyLen);
      const list = [at(tail)];
      for (let i = 1; i < pts.length - 1; i++) if (cum[i] > tail && cum[i] < hd) list.push({ x: pts[i][0], y: pts[i][1] });
      const hp = at(hd); list.push({ x: hp.x + hp.ux * 10, y: hp.y + hp.uy * 10 });
      const str = list.map(p => p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" ");
      for (const n of [shadow, body, shine, pat]) if (n) n.setAttribute("points", str);
      const ah = at(hd - 18), bh = at(hd + 18); let ux = ah.ux + bh.ux, uy = ah.uy + bh.uy; const um = Math.hypot(ux, uy) || 1; ux /= um; uy /= um;   // köşede kafa yumuşak döner
      const px = -uy, py = ux, tx = head.x + ux * 40, ty = head.y + uy * 40;
      tipEl.setAttribute("d", `M${tx} ${ty} L${head.x + ux * 8 + px * 36} ${head.y + uy * 8 + py * 36} L${head.x + ux * 8 - px * 36} ${head.y + uy * 8 - py * 36}Z`);
      if (eyes) eyes.setAttribute("transform", `translate(${head.x},${head.y}) matrix(${ux},${uy},${-uy},${ux},0,0)`);
      const edge = cum[pts.length - 2], over = hd - edge;   // kafa tahtadan ne kadar çıktı
      g.setAttribute("opacity", over > bodyLen + S * 0.5 ? Math.max(0, 1 - (over - bodyLen - S * 0.5) / (S * 1.5)).toFixed(2) : "1");
      if (k < 1 && g.isConnected) requestAnimationFrame(frame); else g.remove();
    };
    requestAnimationFrame(frame);
    return true;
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
    const bw = box.clientWidth, bh = box.clientHeight;
    const vw = this.L.w * S + 2 * PAD, vh = this.L.h * S + 2 * PAD;
    const k = Math.min(bw / vw, bh / vh);
    this.svg.style.width = Math.floor(vw * k) + "px";
    this.svg.style.height = Math.floor(vh * k) + "px";
    return k * S;      // hücre boyu (px)
  }
}

Board.timeScale = 1;
