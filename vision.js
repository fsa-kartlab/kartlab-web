/* Foto-Auswertung des Sniper-Rasters – reine Bildverarbeitung, kein Netz,
   keine KI. Ablauf: die vier Ecken des Rasterfeldes im Foto antippen,
   danach sucht die App den Laserpunkt (stärkster roter bzw. grüner Fleck)
   und rechnet ihn über eine Homographie auf die Rasterkoordinaten um. */
const VIS = {

  /* Homographie Einheitsquadrat -> Viereck (4 Ecken im Uhrzeigersinn:
     oben-links, oben-rechts, unten-rechts, unten-links).
     Zurück kommt die INVERSE Abbildung Foto -> Einheitsquadrat. */
  homography(c) {
    const src = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const dst = [[c[0].x, c[0].y], [c[1].x, c[1].y], [c[2].x, c[2].y], [c[3].x, c[3].y]];
    // 8x8 Gleichungssystem für h11..h32 (h33 = 1)
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [u, v] = src[i], [x, y] = dst[i];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
    }
    const h = this.solve(A, b);
    if (!h) return null;
    const H = [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]];
    return this.invert3(H);
  },

  solve(A, b) {
    const n = b.length, M = A.map((r, i) => r.concat([b[i]]));
    for (let col = 0; col < n; col++) {
      let piv = col;
      for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      if (Math.abs(M[piv][col]) < 1e-12) return null;
      const t = M[col]; M[col] = M[piv]; M[piv] = t;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const f = M[r][col] / M[col][col];
        for (let k = col; k <= n; k++) M[r][k] -= f * M[col][k];
      }
    }
    return M.map((r, i) => r[n] / r[i]);
  },

  invert3(m) {
    const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
    const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    if (Math.abs(det) < 1e-12) return null;
    return [
      [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
      [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
      [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det]
    ];
  },

  apply(H, x, y) {
    const w = H[2][0] * x + H[2][1] * y + H[2][2];
    if (!w) return null;
    return { x: (H[0][0] * x + H[0][1] * y + H[0][2]) / w, y: (H[1][0] * x + H[1][1] * y + H[1][2]) / w };
  },

  /* Sucht den Laserpunkt. Gibt relative Bildkoordinaten (0..1) zurück.
     roi = optionales Viereck (relative Ecken), außerhalb wird ignoriert. */
  findSpot(imgEl, roi) {
    const max = 700;
    let w = imgEl.naturalWidth || imgEl.width, h = imgEl.naturalHeight || imgEl.height;
    if (!w || !h) return null;
    const sc = Math.min(1, max / Math.max(w, h));
    w = Math.max(1, Math.round(w * sc)); h = Math.max(1, Math.round(h * sc));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(imgEl, 0, 0, w, h);
    let d;
    try { d = ctx.getImageData(0, 0, w, h).data; } catch (e) { return null; }

    const inRoi = (x, y) => {
      if (!roi) return true;
      // Punkt-in-Viereck über Kreuzprodukte (konvex angenommen)
      let sign = 0;
      for (let i = 0; i < 4; i++) {
        const a = roi[i], b = roi[(i + 1) % 4];
        const cr = (b.x - a.x) * (y / h - a.y) - (b.y - a.y) * (x / w - a.x);
        if (cr === 0) continue;
        const s = cr > 0 ? 1 : -1;
        if (sign === 0) sign = s; else if (s !== sign) return false;
      }
      return true;
    };

    // Score: Farbstich rot bzw. grün, gewichtet mit Helligkeit
    let best = null;
    const acc = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const red = r - (g + b) / 2, grn = g - (r + b) / 2;
        const chroma = Math.max(red, grn);
        if (chroma < 40) continue;
        const bri = (r + g + b) / 3;
        const score = chroma * 2 + bri;
        if (!inRoi(x, y)) continue;
        acc.push({ x, y, score });
        if (!best || score > best.score) best = { x, y, score };
      }
    }
    if (!best) return null;
    // Schwerpunkt aller Pixel nahe am Maximum -> stabiler als ein Einzelpixel
    const thr = best.score * 0.85;
    let sx = 0, sy = 0, n = 0;
    acc.forEach(p => {
      if (p.score < thr) return;
      if (Math.abs(p.x - best.x) > w * 0.06 || Math.abs(p.y - best.y) > h * 0.06) return;
      sx += p.x; sy += p.y; n++;
    });
    if (!n) { sx = best.x; sy = best.y; n = 1; }
    return { x: (sx / n + 0.5) / w, y: (sy / n + 0.5) / h, px: n, score: Math.round(best.score) };
  }
};
