/* Schematisches Sniper-Raster als SVG.
   Geometrie wird mitgeliefert, damit Klicks auf Rasterzellen umgerechnet
   werden können. */
const RG = {
  PAD_L: 16, PAD_R: 54, PAD_T: 34, PAD_B: 34, CELL: 40,

  size(g) {
    const gw = g.cols * this.CELL, gh = g.rows * this.CELL;
    return { gw, gh, W: this.PAD_L + gw + this.PAD_R, H: this.PAD_T + gh + this.PAD_B };
  },

  // relative Lage des Rasterfeldes im Bild (0..1) – für die Klickauswertung
  geo(g) {
    const s = this.size(g);
    return {
      x0: this.PAD_L / s.W, y0: this.PAD_T / s.H,
      cw: this.CELL / s.W, ch: this.CELL / s.H,
      cols: g.cols, rows: g.rows, zx: g.zx, zy: g.zy
    };
  },

  svg(g) {
    const C = this.CELL, s = this.size(g);
    const L = this.PAD_L, T = this.PAD_T, R = L + s.gw, B = T + s.gh;
    let o = '<svg xmlns="http://www.w3.org/2000/svg" width="' + s.W + '" height="' + s.H + '" viewBox="0 0 ' + s.W + ' ' + s.H + '">';
    o += '<rect width="' + s.W + '" height="' + s.H + '" fill="#14171d"/>';
    o += '<rect x="' + (L - 7) + '" y="' + (T - 7) + '" width="' + (s.gw + 14) + '" height="' + (s.gh + 14) + '" rx="4" fill="#0a0c10" stroke="#6b7280" stroke-width="3"/>';
    o += '<rect x="' + L + '" y="' + T + '" width="' + s.gw + '" height="' + s.gh + '" fill="#05070a"/>';

    // Gitter
    for (let i = 0; i <= g.cols; i++) {
      const x = L + i * C;
      o += '<line x1="' + x + '" y1="' + T + '" x2="' + x + '" y2="' + B + '" stroke="#c9ced6" stroke-width="1.4"/>';
    }
    for (let j = 0; j <= g.rows; j++) {
      const y = T + j * C;
      o += '<line x1="' + L + '" y1="' + y + '" x2="' + R + '" y2="' + y + '" stroke="#c9ced6" stroke-width="1.4"/>';
    }
    // Punkte in den Zellenmitten
    for (let i = 0; i < g.cols; i++) {
      for (let j = 0; j < g.rows; j++) {
        const x = L + i * C + C / 2, y = T + j * C + C / 2;
        o += '<circle cx="' + x + '" cy="' + y + '" r="2.6" fill="#e8eaee"/>';
      }
    }
    // Nullpunkt liegt auf einem Linienkreuz
    const zx = L + g.zx * C, zy = T + g.zy * C;
    o += '<circle cx="' + zx + '" cy="' + zy + '" r="9" fill="none" stroke="#f2690c" stroke-width="3"/>';
    o += '<circle cx="' + zx + '" cy="' + zy + '" r="2.4" fill="#f2690c"/>';
    // Nulllinien
    o += '<line x1="' + L + '" y1="' + zy + '" x2="' + R + '" y2="' + zy + '" stroke="#f2690c" stroke-width="1" stroke-dasharray="3 4" opacity=".55"/>';
    o += '<line x1="' + zx + '" y1="' + T + '" x2="' + zx + '" y2="' + B + '" stroke="#f2690c" stroke-width="1" stroke-dasharray="3 4" opacity=".55"/>';

    const F = 'font-family="system-ui,sans-serif" fill="#e8eaee"';
    const arrow = (x1, y1, x2, y2) => '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="#e8eaee" stroke-width="2" marker-end="url(#ah)"/>';
    o += '<defs><marker id="ah" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">'
      + '<path d="M0,0 L7,3.5 L0,7 z" fill="#e8eaee"/></marker></defs>';

    // oben: FORWARD, Pfeil nach links
    const my = T - 18;
    o += arrow(L + s.gw * 0.52, my, L + s.gw * 0.16, my);
    o += '<text x="' + (L + s.gw * 0.58) + '" y="' + (my + 4) + '" ' + F + ' font-size="13" font-weight="700" letter-spacing="1">FORWARD</text>';

    // rechts: CAMBER, POS oben / NEG unten
    const rx = R + 26;
    o += arrow(rx, T + s.gh * 0.42, rx, T + s.gh * 0.10);
    o += arrow(rx, T + s.gh * 0.58, rx, T + s.gh * 0.90);
    o += '<text x="' + rx + '" y="' + (T + s.gh * 0.07) + '" ' + F + ' font-size="12" font-weight="700" text-anchor="middle" transform="rotate(90 ' + rx + ' ' + (T + s.gh * 0.07) + ')">POS</text>';
    o += '<text x="' + rx + '" y="' + (T + s.gh * 0.50) + '" ' + F + ' font-size="13" font-weight="700" text-anchor="middle" letter-spacing="1" transform="rotate(90 ' + rx + ' ' + (T + s.gh * 0.50) + ')">CAMBER</text>';
    o += '<text x="' + rx + '" y="' + (T + s.gh * 0.95) + '" ' + F + ' font-size="12" font-weight="700" text-anchor="middle" transform="rotate(90 ' + rx + ' ' + (T + s.gh * 0.95) + ')">NEG</text>';

    // unten: OUT <- TOE -> IN
    const by = B + 20;
    o += '<text x="' + L + '" y="' + (by + 4) + '" ' + F + ' font-size="12" font-weight="700">OUT</text>';
    o += arrow(L + 66, by, L + 44, by);
    o += '<text x="' + (L + s.gw / 2) + '" y="' + (by + 4) + '" ' + F + ' font-size="13" font-weight="700" text-anchor="middle" letter-spacing="1">TOE</text>';
    o += arrow(R - 66, by, R - 44, by);
    o += '<text x="' + R + '" y="' + (by + 4) + '" ' + F + ' font-size="12" font-weight="700" text-anchor="end">IN</text>';

    return o + '</svg>';
  },

  dataUrl(g) { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(this.svg(g)); },

  /* Klick (relative 0..1) -> gerasterter Punkt in Halbschritten.
     Skala laut Ablesetafel: eine ganze Gitterlinie = 2 mm pro Seite,
     der Punkt in der Mitte = 1 mm pro Seite. Ein Halbschritt im Raster
     entspricht also 1 mm pro Seite bzw. 2 mm gesamt. */
  MM_PER_HALFSTEP: 1,

  snap(g, rx, ry) {
    const q = this.geo(g);
    const zx = q.x0 + g.zx * q.cw, zy = q.y0 + g.zy * q.ch;
    const hx = q.cw / 2, hy = q.ch / 2;
    let sx = Math.round((rx - zx) / hx);
    let sy = Math.round((zy - ry) / hy);
    const maxX = (g.cols - g.zx) * 2, minX = -(g.zx * 2);
    const maxY = g.zy * 2, minY = -((g.rows - g.zy) * 2);
    sx = Math.max(minX, Math.min(maxX, sx));
    sy = Math.max(minY, Math.min(maxY, sy));
    return {
      sx, sy,
      x: zx + sx * hx, y: zy - sy * hy,
      toe: sx * this.MM_PER_HALFSTEP,      // mm pro Seite, + = IN
      camber: sy * this.MM_PER_HALFSTEP    // mm pro Seite, + = POS
    };
  },

  /* Punkt in Einheitskoordinaten des Rasterfeldes (0..1) -> Halbschritte */
  snapUnit(g, ux, uy) {
    const cellX = ux * g.cols, cellY = uy * g.rows;
    let sx = Math.round((cellX - g.zx) * 2), sy = Math.round((g.zy - cellY) * 2);
    sx = Math.max(-(g.zx * 2), Math.min((g.cols - g.zx) * 2, sx));
    sy = Math.max(-((g.rows - g.zy) * 2), Math.min(g.zy * 2, sy));
    return { sx, sy, toe: sx * this.MM_PER_HALFSTEP, camber: sy * this.MM_PER_HALFSTEP };
  },

  readout(g, p) {
    if (!p) return '';
    const one = (v, plus, minus) => {
      if (v === 0) return '0 mm';
      const dir = v > 0 ? plus : minus;
      return Math.abs(v) + ' mm ' + dir + ' / Seite (' + (Math.abs(v) * 2) + ' mm gesamt)';
    };
    return 'Sturz ' + one(p.camber, 'POS', 'NEG') + '  ·  Spur ' + one(p.toe, 'IN', 'OUT');
  },

  short(p) {
    if (!p) return '';
    const f = v => (v > 0 ? '+' : '') + v;
    return 'C ' + f(p.camber) + ' / T ' + f(p.toe) + ' mm je Seite';
  }
};
