/* Messdaten importierter Sessions (seit v2.9): verdichten, speichern, anzeigen.
   Eingang je Runde (aus unipro.js oder laptimer-csv.js), alle Listen gleich lang, Zeit ab Rundenstart:
     { t[], v[] km/h, rpm[], wt[] Motor-/Wassertemp., egt[] Abgas, lat[], lon[], gl[] G quer, ga[] G längs }
   Fehlende Kanäle dürfen fehlen. G-Kräfte ohne Sensor werden aus GPS berechnet (gSrc 'gps').
   Gespeichert wird je Runde nur: Min/Max-Werte + ein Verlauf im 0,2-s-Raster als ganze Zahlen
   (d m, v 0,1 km/h, rpm, gl/ga 0,01 G, wt/egt 0,1 °C). So bleibt eine Session unter ~150 KB.
   Angezeigt wird alles nur bei importierten Sessions; App-Sessions haben drei Handfelder. */
const LtData = (() => {
  const DT = 0.2, G = 9.81;
  const fin = x => typeof x === 'number' && isFinite(x);
  const has = a => Array.isArray(a) && a.some(fin);
  const mm = a => {
    let lo = Infinity, hi = -Infinity;
    for (const x of a) if (fin(x)) { if (x < lo) lo = x; if (x > hi) hi = x; }
    return hi === -Infinity ? null : [lo, hi];
  };
  const smooth = (a, w) => a.map((_, i) => {
    let s = 0, n = 0;
    for (let k = i - w; k <= i + w; k++) if (fin(a[k])) { s += a[k]; n++; }
    return n ? s / n : undefined;
  });

  // G-Kräfte aus GPS: längs = dv/dt, quer = v · Gierrate (Kurs aus Positionen)
  function gFromGps(s) {
    const n = s.t.length, ga = new Array(n), gl = new Array(n);
    const vs = smooth(s.v.map(x => fin(x) ? x / 3.6 : undefined), 3);
    const R = 6371000, rad = Math.PI / 180;
    const hd = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 3), b = Math.min(n - 1, i + 3);
      const dy = (s.lat[b] - s.lat[a]) * rad * R, dx = (s.lon[b] - s.lon[a]) * rad * R * Math.cos(s.lat[i] * rad);
      hd[i] = (Math.abs(dx) + Math.abs(dy) > 0.5) ? Math.atan2(dx, dy) : undefined;
    }
    // Differenzen über ±0,2 s und Glättung über ±0,3 s: GPS-Rauschen würde sonst Spitzen > 3 G erzeugen
    for (let i = 2; i < n - 2; i++) {
      const dt = s.t[i + 2] - s.t[i - 2];
      if (!(dt > 0)) continue;
      if (fin(vs[i + 2]) && fin(vs[i - 2])) ga[i] = (vs[i + 2] - vs[i - 2]) / dt / G;
      if (fin(hd[i + 2]) && fin(hd[i - 2]) && fin(vs[i])) {
        let d = hd[i + 2] - hd[i - 2];
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        gl[i] = vs[i] * d / dt / G;
      }
    }
    const clip = x => fin(x) ? Math.max(-4, Math.min(4, x)) : undefined;   // Ausreißer aus GPS-Sprüngen
    return { gl: smooth(gl, 3).map(clip), ga: smooth(ga, 3).map(clip) };
  }

  function interp(t, a, x) {
    let j = 0;
    return x.map(tx => {
      while (j + 1 < t.length && t[j + 1] < tx) j++;
      const t0 = t[j], t1 = t[j + 1];
      if (!fin(a[j])) return undefined;
      if (t1 === undefined || !fin(a[j + 1]) || t1 === t0) return a[j];
      const f = Math.max(0, Math.min(1, (tx - t0) / (t1 - t0)));
      return a[j] + (a[j + 1] - a[j]) * f;
    });
  }

  // Rohdaten einer Runde -> { sum, tr }
  function build(s) {
    if (!s || !s.t || s.t.length < 2) return null;
    let gl = s.gl, ga = s.ga, gSrc = 'sensor';
    if (!has(gl) && !has(ga) && has(s.v) && has(s.lat) && has(s.lon)) { ({ gl, ga } = gFromGps(s)); gSrc = 'gps'; }
    else if (!has(gl) && !has(ga)) gSrc = null;
    else if (s.gSrc) gSrc = s.gSrc;                          // z. B. AiM: Gerät rechnet G aus GPS
    const sum = {};
    const put = (k, a, f) => { const r = has(a) ? mm(a) : null; if (r) f(r); };
    put('rpm', s.rpm, r => { if (r[1] > 0) sum.rpmMax = Math.round(r[1]); });
    // Drehzahl min nur aus Laufwerten (>= 1000), sonst steht bei Boxenrunden 0 da
    { const run = has(s.rpm) ? s.rpm.filter(x => fin(x) && x >= 1000) : []; if (run.length) sum.rpmMin = Math.round(Math.min(...run)); }
    put('v', s.v, r => { sum.vMin = +r[0].toFixed(1); sum.vMax = +r[1].toFixed(1); });
    put('wt', s.wt, r => { sum.wtMin = +r[0].toFixed(1); sum.wtMax = +r[1].toFixed(1); });
    put('egt', s.egt, r => { sum.egtMax = Math.round(r[1]); });
    put('gl', gl, r => { sum.gLat = +Math.max(Math.abs(r[0]), Math.abs(r[1])).toFixed(2); });
    put('ga', ga, r => { sum.gAcc = +Math.max(0, r[1]).toFixed(2); sum.gBrk = +Math.max(0, -r[0]).toFixed(2); });
    if (gSrc && (fin(sum.gLat) || fin(sum.gAcc))) sum.gSrc = gSrc;
    // 0,2-s-Raster – erst ab 10 Messpunkten sinnvoll
    if (s.t.length < 10) return { sum, tr: null };
    const t0 = s.t[0], tEnd = s.t[s.t.length - 1], x = [];
    for (let tx = t0; tx <= tEnd + 1e-6; tx += DT) x.push(tx);
    const tr = {};
    const add = (k, a, f) => { if (has(a)) tr[k] = interp(s.t, a, x).map(v => fin(v) ? Math.round(v * f) : null); };
    add('v', s.v, 10); add('rpm', s.rpm, 1); add('gl', gl, 100); add('ga', ga, 100); add('wt', s.wt, 10); add('egt', s.egt, 1);
    if (tr.v) {           // Weg aus Geschwindigkeit: Runden lassen sich so über die Strecke vergleichen
      let d = 0; tr.d = tr.v.map((v, i) => { if (i) d += ((v || 0) + (tr.v[i - 1] || 0)) / 2 / 10 / 3.6 * DT; return Math.round(d); });
    }
    return { sum, tr: Object.keys(tr).length ? tr : null };
  }

  // Zeitdifferenz über den Weg: beide Runden auf ihren Streckenanteil normiert (die Wege aus der
  // Geschwindigkeit weichen um einige Meter ab), Zeiten auf die echte Rundenzeit skaliert.
  // Ergebnis an den Stützstellen der besten Runde: x = Weg der besten Runde, y = Sekunden (+ = langsamer)
  function delta(cur, best) {
    const dc = cur.tr.d, db = best.tr.d;
    if (!dc || !db || dc.length < 10 || db.length < 10) return null;
    const ec = dc[dc.length - 1], eb = db[db.length - 1];
    if (!(ec > 0 && eb > 0)) return null;
    const kc = cur.t / ((dc.length - 1) * DT), kb = best.t / ((db.length - 1) * DT);
    const y = [], x = [];
    let j = 0;
    db.forEach((d, i) => {
      if (!fin(d)) return;
      const f = d / eb * ec;                                   // gleicher Streckenanteil in der Runde
      while (j + 1 < dc.length && dc[j + 1] < f) j++;
      const d0 = dc[j], d1 = dc[Math.min(j + 1, dc.length - 1)];
      const tc = (j + (d1 > d0 ? Math.max(0, Math.min(1, (f - d0) / (d1 - d0))) : 0)) * DT * kc;
      x.push(d); y.push(+(tc - i * DT * kb).toFixed(3));
    });
    return { x, y };
  }
  // Abschnitt mit dem größten Zeitverlust (Fenster ~ 1/8 der Runde)
  function worst(dl) {
    const n = dl.x.length, w = Math.max(3, Math.round(n / 8));
    let bi = -1, bv = 0;
    for (let i = 0; i + w < n; i++) { const g = dl.y[i + w] - dl.y[i]; if (g > bv) { bv = g; bi = i; } }
    return bi < 0 || bv < 0.05 ? null : { a: dl.x[bi], b: dl.x[bi + w], s: bv };
  }

  /* ---------- Anzeige ---------- */
  // Kanäle in fester Reihenfolge (Farbe folgt nicht dem Rang)
  const CH = [
    { k: 'v', label: 'Geschwindigkeit', unit: 'km/h', f: 10, dec: 0 },
    { k: 'rpm', label: 'Drehzahl', unit: 'U/min', f: 1, dec: 0 },
    { k: 'gl', label: 'G quer', unit: 'G', f: 100, dec: 2 },
    { k: 'ga', label: 'G längs', unit: 'G', f: 100, dec: 2 },
    { k: 'wt', label: 'Motortemperatur', unit: '°C', f: 10, dec: 1 },
    { k: 'egt', label: 'Abgastemperatur', unit: '°C', f: 1, dec: 0 }
  ];
  // abgeleiteter Kanal: Zeitdifferenz zur besten Runde über die Strecke
  const DELTA = { k: 'dt', label: 'Zeitverlust', unit: 's', f: 1, dec: 2 };
  let VIEW = { id: null, ch: 'v', lap: null };   // je Session: beim Wechsel wieder die beste Runde
  const rng = (a, b, d) => fin(b) ? (fin(a) ? nf(a, 0) + '–' : '') + nf(b, d) : '–';
  const nf = (v, d) => fin(v) ? v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–';

  const SVGNS = 'http://www.w3.org/2000/svg';
  const sv = (t, a) => { const e = document.createElementNS(SVGNS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };

  // Linien über dem Weg (m); series: [{ name, cls, x[], y[] }]
  function chart(host, series, ch, mark) {
    // viewBox in echten Pixeln der Breite: Schrift 12 px und Linien 2 px bleiben auch am Handy so groß
    const cs = getComputedStyle(host), inner = host.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const W = Math.max(260, Math.round(inner > 0 ? inner : 640)), H = W < 480 ? 200 : 230, L = 46, R = 10, T = 12, B = 26;
    const xs = series.flatMap(s => s.x.filter(fin)), ys = series.flatMap(s => s.y.filter(fin));
    if (!xs.length || !ys.length) { host.appendChild(el('div', 'hint', 'Für diesen Kanal gibt es in dieser Runde keine Werte.')); return; }
    const x1 = Math.max.apply(null, xs.length > 50000 ? [xs[xs.length - 1]] : xs);
    let y0 = ys.reduce((a, b) => Math.min(a, b)), y1 = ys.reduce((a, b) => Math.max(a, b));
    if (ch.k === 'gl' || ch.k === 'ga' || ch.k === 'dt') { const m = Math.max(Math.abs(y0), Math.abs(y1)); y0 = -m; y1 = m; }
    if (y1 === y0) { y1 += 1; y0 -= 1; }
    const pad = (y1 - y0) * 0.06; y0 -= pad; y1 += pad;
    const X = v => L + (v / x1) * (W - L - R), Y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
    const svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'ltchart', role: 'img',
      'aria-label': ch.label + ' über die Runde, ' + series.map(s => s.name).join(' und ') });
    // Raster: 4 Linien, leise
    for (let k = 0; k <= 4; k++) {
      const v = y0 + (y1 - y0) * k / 4, y = Y(v);
      svg.appendChild(sv('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'grid' }));
      const tx = sv('text', { x: L - 6, y: y + 4, class: 'ax', 'text-anchor': 'end' }); tx.textContent = nf(v, ch.dec > 0 ? 1 : 0); svg.appendChild(tx);
    }
    if (y0 < 0 && y1 > 0) svg.appendChild(sv('line', { x1: L, x2: W - R, y1: Y(0), y2: Y(0), class: 'zero' }));
    // markierter Abschnitt (z. B. größter Zeitverlust), leise hinterlegt
    if (mark && fin(mark.a) && fin(mark.b)) svg.appendChild(sv('rect', { x: X(mark.a), y: T, width: Math.max(2, X(mark.b) - X(mark.a)), height: H - T - B, class: 'mark' }));
    for (let k = 0; k <= 4; k++) {
      const v = x1 * k / 4, tx = sv('text', { x: X(v), y: H - 8, class: 'ax', 'text-anchor': k === 0 ? 'start' : k === 4 ? 'end' : 'middle' });
      tx.textContent = Math.round(v) + (k === 4 ? ' m' : ''); svg.appendChild(tx);
    }
    series.forEach(s => {
      let d = '', pen = false;
      s.x.forEach((xv, i) => { const yv = s.y[i]; if (!fin(xv) || !fin(yv)) { pen = false; return; } d += (pen ? 'L' : 'M') + X(xv).toFixed(1) + ',' + Y(yv).toFixed(1); pen = true; });
      svg.appendChild(sv('path', { d, class: 'ln ' + s.cls }));
    });
    // Fadenkreuz + Tooltip
    const cross = sv('line', { y1: T, y2: H - B, class: 'cross', visibility: 'hidden' }); svg.appendChild(cross);
    const dots = series.map(s => { const c = sv('circle', { r: 4, class: 'dot ' + s.cls, visibility: 'hidden' }); svg.appendChild(c); return c; });
    const wrap = el('div', 'ltchartwrap'); wrap.appendChild(svg);
    const tip = el('div', 'lttip'); tip.hidden = true; wrap.appendChild(tip);
    const move = e => {
      const r = svg.getBoundingClientRect(); if (!r.width) return;
      const px = (e.clientX - r.left) / r.width * W;
      const xv = Math.max(0, Math.min(x1, (px - L) / (W - L - R) * x1));
      cross.setAttribute('x1', X(xv)); cross.setAttribute('x2', X(xv)); cross.setAttribute('visibility', 'visible');
      tip.innerHTML = ''; tip.appendChild(el('b', null, Math.round(xv) + ' m'));
      series.forEach((s, i) => {
        let j = 0, best = Infinity;
        s.x.forEach((v, k) => { const dd = Math.abs(v - xv); if (dd < best) { best = dd; j = k; } });
        const yv = s.y[j];
        if (fin(yv)) { dots[i].setAttribute('cx', X(s.x[j])); dots[i].setAttribute('cy', Y(yv)); dots[i].setAttribute('visibility', 'visible'); }
        const row = el('div', 'ttrow'); row.appendChild(el('i', 'sw ' + s.cls));
        row.appendChild(el('span', null, s.name + ': ' + nf(yv, ch.dec) + ' ' + ch.unit)); tip.appendChild(row);
      });
      tip.hidden = false;
      const left = (e.clientX - r.left) / r.width;
      tip.style.left = left > 0.6 ? '' : (left * 100 + 3) + '%'; tip.style.right = left > 0.6 ? ((1 - left) * 100 + 3) + '%' : '';
    };
    const leave = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dots.forEach(d => d.setAttribute('visibility', 'hidden')); };
    svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move); svg.addEventListener('pointerleave', leave);
    host.appendChild(wrap);
    // Legende (bei 2 Linien) – Text in Textfarbe, Farbe nur am Strich
    if (series.length > 1) {
      const lg = el('div', 'ltlegend');
      series.forEach(s => { const it = el('span'); it.appendChild(el('i', 'sw ' + s.cls)); it.appendChild(document.createTextNode(s.name)); lg.appendChild(it); });
      host.appendChild(lg);
    }
  }

  // v2.13: Zeitgewinn/-verlust je Abschnitt im Streckenlayout (braucht das GPS-Layout der Strecke).
  // Die Runde wird in gleich lange Abschnitte geteilt; Grundlage ist dieselbe Zeitdifferenz wie im Diagramm.
  const NSEC = 8;
  function yAt(dl, f) {                       // Zeitdifferenz beim Streckenanteil f (0..1)
    const n = dl.x.length, end = dl.x[n - 1], x = f * end;
    if (x <= dl.x[0]) return f === 0 ? 0 : dl.y[0];
    for (let i = 1; i < n; i++) if (dl.x[i] >= x) {
      const a = dl.x[i - 1], b = dl.x[i], k = b > a ? (x - a) / (b - a) : 0;
      return dl.y[i - 1] + (dl.y[i] - dl.y[i - 1]) * k;
    }
    return dl.y[n - 1];
  }
  function sections(dl) {
    const out = [];
    for (let k = 0; k < NSEC; k++) {
      const a = k / NSEC, b = (k + 1) / NSEC;
      out.push({ n: k + 1, a, b, s: +(yAt(dl, b) - (k ? yAt(dl, a) : 0)).toFixed(3) });
    }
    return out;
  }
  // Zeit einer Runde beim Streckenanteil f (0..1), auf die echte Rundenzeit skaliert
  function tAt(r, f) {
    const d = r.tr.d, n = d.length, end = d[n - 1];
    if (!(end > 0)) return null;
    const x = f * end, k = r.t / ((n - 1) * DT);
    if (x <= 0) return 0;
    if (f >= 1) return r.t;                   // Ende = echte Rundenzeit, auch wenn der Weg am Schluss stehen bleibt
    for (let i = 1; i < n; i++) if (d[i] >= x) {
      const a = d[i - 1], b = d[i], q = b > a ? (x - a) / (b - a) : 0;
      return (i - 1 + q) * DT * k;
    }
    return r.t;
  }
  // Theoretisch erreichbare Runde: je Achtel der Runde die schnellste Zeit aus allen Runden, summiert.
  // Nur Runden mit Weg (Geschwindigkeit) und plausibler Zeit (≤ 110 % der besten: Box-/Ausrollrunden raus).
  function ideal(rows) {
    const ok = rows.filter(r => r.tr && r.tr.d && r.tr.d.length >= 10 && fin(r.t));
    if (ok.length < 2) return null;
    const bestT = Math.min(...ok.map(r => r.t));
    const use = ok.filter(r => r.t <= bestT * 1.1);
    if (use.length < 2) return null;
    const secs = [];
    for (let k = 0; k < NSEC; k++) {
      let b = null;
      use.forEach(r => {
        const a = tAt(r, k / NSEC), e = tAt(r, (k + 1) / NSEC);
        if (fin(a) && fin(e) && e > a && (!b || e - a < b.s)) b = { s: e - a, n: r.n || r.i + 1 };
      });
      if (!b) return null;
      secs.push(b);
    }
    const t = secs.reduce((a, s) => a + s.s, 0);
    // Abstand zur echten Bestzeit der Session (auch wenn deren Runde keinen Messverlauf hat)
    const bestAll = Math.min(...rows.map(r => r.t).filter(fin));
    return { t, gain: bestAll - t, secs, laps: use.length, bestNoTr: bestAll < bestT - 1e-6 };
  }

  function trackMap(host, dl, title) {
    const t = (typeof TRACKS !== 'undefined' ? TRACKS : []).find(x => x.id === CUR.trackId);
    // Nur Layouts aus Laptimer-Runden beginnen sicher an Start/Ziel. KML/GPX und eigene Aufzeichnung
    // starten irgendwo – die Abschnitte lägen dann an der falschen Kurve. Ältere Laptimer-Layouts
    // (vor v2.13 ohne „from“) erkennt man an der Quelle: kein .kml/.gpx und gemittelte Runden.
    const g = t && t.gps;
    const fromSF = !!(g && (g.from === 'lt' || (!g.from && g.src && g.laps && !/\.(kml|gpx)$/i.test(g.src))));
    const pts = fromSF ? g.pts : null;
    const secs = sections(dl);
    const box = el('div', 'ltmapbox');
    box.appendChild(el('div', 'ltmaphead', 'Im Streckenlayout'));
    const flat = pts && (() => { const la = pts.map(p => p.lat), lo = pts.map(p => p.lon); return Math.max(...la) - Math.min(...la) < 1e-5 || Math.max(...lo) - Math.min(...lo) < 1e-5; })();
    if (!pts || pts.length < 20 || flat) {
      box.appendChild(el('div', 'hint', (g && !fromSF
        ? 'Das Layout von ' + t.name + ' stammt aus KML/GPX oder einer eigenen Aufzeichnung, dort ist Start/Ziel nicht sicher bekannt. '
        : 'Für die Darstellung im Layout braucht ' + (t ? t.name : 'die Strecke') + ' ein GPS-Layout. ')
        + 'Im Streckeneditor „Layout aus Laptimer-Datei“ wählen, dann erscheint hier die Karte. Bis dahin die Abschnitte als Liste.'));
    } else {
      // Meter-Koordinaten wie im Streckenlayout (Nord oben), Streckenanteil je Punkt
      const lat0 = pts[0].lat, k = mPerDeg(lat0);
      const xy = pts.map(p => ({ x: (p.lon - pts[0].lon) * k.x, y: -(p.lat - lat0) * k.y }));
      const cd = [0];
      for (let i = 1; i < xy.length; i++) cd.push(cd[i - 1] + Math.hypot(xy[i].x - xy[i - 1].x, xy[i].y - xy[i - 1].y));
      const L = cd[cd.length - 1] || 1;
      const xs = xy.map(p => p.x), ys = xy.map(p => p.y);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      const cs = getComputedStyle(host), inner = host.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      const W = Math.max(260, Math.round(inner > 0 ? inner : 640)), P = 34;   // Rand: Platz für die Nummern außen
      const sc = (W - 2 * P) / Math.max(1, maxX - minX), H = Math.round(Math.min(W * 0.9, (maxY - minY) * sc + 2 * P));
      const sc2 = Math.min(sc, (H - 2 * P) / Math.max(1, maxY - minY));
      const ox = P + ((W - 2 * P) - (maxX - minX) * sc2) / 2, oy = P + ((H - 2 * P) - (maxY - minY) * sc2) / 2;
      const X = p => (ox + (p.x - minX) * sc2).toFixed(1), Y = p => (oy + (p.y - minY) * sc2).toFixed(1);
      const at = f => {                              // Punkt beim Streckenanteil f
        const d = f * L; let i = 1; while (i < cd.length - 1 && cd[i] < d) i++;
        const a = cd[i - 1], b = cd[i], q = b > a ? (d - a) / (b - a) : 0;
        return { x: xy[i - 1].x + (xy[i].x - xy[i - 1].x) * q, y: xy[i - 1].y + (xy[i].y - xy[i - 1].y) * q };
      };
      const seg = (fa, fb) => {
        const p = [at(fa)];
        cd.forEach((d, i) => { if (d / L > fa && d / L < fb) p.push(xy[i]); });
        p.push(at(fb));
        return p.map((q, i) => (i ? 'L' : 'M') + X(q) + ',' + Y(q)).join('');
      };
      const svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'ltmap', role: 'img',
        'aria-label': title + ' im Streckenlayout, ' + NSEC + ' Abschnitte. Liste darunter.' });
      svg.appendChild(sv('path', { d: seg(0, 1), class: 'base' }));
      const mx = Math.max(0.05, ...secs.map(s => Math.abs(s.s)));
      secs.forEach(s => {
        const cls = s.s > 0.01 ? 'loss' : s.s < -0.01 ? 'gain' : 'even';
        svg.appendChild(sv('path', { d: seg(s.a, s.b), class: 'sec ' + cls, 'stroke-width': (5 + 5 * Math.min(1, Math.abs(s.s) / mx)).toFixed(1) }));
      });
      // Abschnittsnummern neben der Linie (nach außen versetzt, damit sie die Farbe nicht verdecken)
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      secs.forEach(s => {
        const m = at((s.a + s.b) / 2), dx = m.x - cx, dy = m.y - cy, dd = Math.hypot(dx, dy) || 1;
        const q = { x: m.x + dx / dd * 14 / sc2, y: m.y + dy / dd * 14 / sc2 };
        const bg = sv('g', { class: 'badge' });
        bg.appendChild(sv('circle', { cx: X(q), cy: Y(q), r: 10 }));
        const tx = sv('text', { x: X(q), y: (+Y(q) + 4).toFixed(1), 'text-anchor': 'middle' }); tx.textContent = s.n;
        bg.appendChild(tx); svg.appendChild(bg);
      });
      const s0 = at(0), s1 = at(0.02);
      svg.appendChild(sv('circle', { cx: X(s0), cy: Y(s0), r: 6, class: 'sf' }));
      // links vom Punkt, der Pfeil zeigt nach vorn
      const lb = sv('text', { x: (+X(s0) - 9).toFixed(1), y: (+Y(s0) + 4).toFixed(1), class: 'sft', 'text-anchor': 'end' }); lb.textContent = 'S/Z';
      svg.appendChild(lb);
      // Fahrtrichtung: kurzer Pfeil am Start
      const ang = Math.atan2(s1.y - s0.y, s1.x - s0.x) * 180 / Math.PI;
      svg.appendChild(sv('path', { d: 'M-5,-5L5,0L-5,5', class: 'dir', transform: 'translate(' + X(s1) + ',' + Y(s1) + ') rotate(' + ang.toFixed(0) + ')' }));
      box.appendChild(svg);
    }
    // Liste: zugleich Legende und Textfassung (Farbe nie allein)
    const ls = el('div', 'ltsecs');
    secs.forEach(s => {
      const cls = s.s > 0.01 ? 'loss' : s.s < -0.01 ? 'gain' : 'even';
      const it = el('div', 'ltsec ' + cls);
      it.appendChild(el('b', null, String(s.n)));
      it.appendChild(el('span', null, (s.s > 0 ? '+' : s.s < 0 ? '−' : '±') + nf(Math.abs(s.s), 2) + ' s'));
      ls.appendChild(it);
    });
    box.appendChild(ls);
    box.appendChild(el('div', 'hint', 'Rot = hier Zeit verloren, Lila = hier Zeit gutgemacht (wie in der Formel 1), je Achtel der Runde ab Start/Ziel. '
      + 'Je dicker die Linie, desto größer der Unterschied.'));
    host.appendChild(box);
  }

  // „Theoretisch möglich“: Idealrunde mit Herkunft je Abschnitt
  function idealBox(host, rows) {
    const idl = ideal(rows);
    if (!idl) {
      host.appendChild(el('div', 'hint', 'Theoretisch mögliche Zeit: braucht mindestens zwei vollständige Runden mit Messverlauf (Box- und Ausrollrunden zählen nicht).'));
      return;
    }
    const box = el('div', 'ltideal');
    const h = el('div', 'ltidealhead');
    h.appendChild(el('span', null, 'Theoretisch möglich (8 Abschnitte)'));
    h.appendChild(el('b', null, fmtLap(idl.t)));
    box.appendChild(h);
    box.appendChild(el('div', 'hint', idl.gain > 0.0005
      ? idl.gain.toFixed(3) + ' s schneller als deine Bestzeit – wenn du jedes Achtel so fährst wie in der Runde, in der es dir am besten gelungen ist (unten: welche Runde). '
        + 'Feiner geteilt als die Sektoren des Laptimers, deshalb meist etwas optimistischer als dessen Idealrunde.'
      : idl.bestNoTr
        ? 'Deine Bestzeit-Runde hat keinen Messverlauf, deshalb ist die Idealrunde nur aus den übrigen Runden berechnet und liegt darüber.'
        : 'Deine beste Runde ist in jedem Achtel schon die schnellste – mehr ist aus diesen Runden nicht herauszuholen.'));
    const ls = el('div', 'ltsecs');
    idl.secs.forEach((s, k) => {
      const it = el('div', 'ltsec best');
      it.appendChild(el('b', null, String(k + 1)));
      it.appendChild(el('span', null, 'Rd ' + s.n));
      ls.appendChild(it);
    });
    box.appendChild(ls);
    host.appendChild(box);
  }

  function render(host) {
    const ii = CUR && CUR.importInfo, ld = (ii && ii.lapData) || [];
    host.innerHTML = '';
    const laps = CUR.laps || [];
    const rows = ld.map((x, i) => Object.assign({ i, t: laps[i] }, x)).filter(r => fin(r.t));
    if (!rows.length) { host.appendChild(el('div', 'hint', 'Die Datei enthielt keine Messwerte, nur Rundenzeiten.')); return; }
    const bestI = rows.reduce((a, r) => r.t < a.t ? r : a).i;
    if (VIEW.id !== CUR.id) VIEW = { id: CUR.id, ch: VIEW.ch, lap: null };
    if (VIEW.lap === null || !rows.some(r => r.i === VIEW.lap)) VIEW.lap = bestI;
    const withTr = rows.filter(r => r.tr);
    const chans = CH.filter(c => withTr.some(r => r.tr[c.k] && r.tr.d));
    if (withTr.filter(r => r.tr.d).length > 1) chans.unshift(DELTA);
    if (!chans.some(c => c.k === VIEW.ch)) VIEW.ch = (chans[0] || {}).k;

    // 1. Kopfzahlen der Session
    const col = k => rows.map(r => r[k]).filter(fin);
    const kpi = el('div', 'ltkpi');
    const tile = (lab, val) => { const d = el('div', 'kp'); d.appendChild(el('b', null, val)); d.appendChild(el('small', null, lab)); kpi.appendChild(d); };
    if (col('rpmMax').length) tile('Drehzahl max', nf(Math.max.apply(null, col('rpmMax')), 0));
    if (col('vMax').length) tile('km/h max', nf(Math.max.apply(null, col('vMax')), 1));
    if (col('gLat').length) tile('G quer max', nf(Math.max.apply(null, col('gLat')), 2));
    if (col('wtMax').length) tile('Temp. max', nf(Math.max.apply(null, col('wtMax')), 1) + ' °C');
    const idl = ideal(rows);
    if (idl && idl.gain > 0.0005) tile('Ideal (8 Abschn.)', fmtLap(idl.t));
    if (kpi.childNodes.length) host.appendChild(kpi);

    // 2. Diagramm: Kanalwahl + Runde, Vergleich mit der besten Runde
    if (!withTr.length) host.appendChild(el('div', 'hint', 'Für diese Datei gibt es keinen Messverlauf, nur Min/Max-Werte je Runde. Ein Diagramm ist deshalb nicht möglich.'));
    if (withTr.length && VIEW.ch) {
      const bar = el('div', 'ltseg'); bar.setAttribute('role', 'tablist');
      chans.forEach(c => {
        const b = el('button', VIEW.ch === c.k ? 'on' : '', c.label); b.type = 'button'; b.dataset.nodirty = '1';
        b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', VIEW.ch === c.k);
        b.onclick = () => { VIEW.ch = c.k; render(host); };
        bar.appendChild(b);
      });
      host.appendChild(bar);
      const sel = document.createElement('select'); sel.className = 'ltlap'; sel.dataset.nodirty = '1';
      sel.setAttribute('aria-label', 'Runde fürs Diagramm');
      withTr.forEach(r => sel.appendChild(new Option('Runde ' + (r.n || r.i + 1) + ' · ' + fmtLap(r.t) + (r.i === bestI ? ' (beste)' : ''), r.i)));
      sel.value = String(VIEW.lap);
      sel.onchange = e => { VIEW.lap = +e.target.value; render(host); };
      host.appendChild(sel);
      const ch = VIEW.ch === 'dt' ? DELTA : CH.find(c => c.k === VIEW.ch);
      const ser = r => ({ x: r.tr.d, y: (r.tr[ch.k] || []).map(v => fin(v) ? v / ch.f : null) });
      const cur = withTr.find(r => r.i === VIEW.lap) || withTr[0], best = withTr.find(r => r.i === bestI);
      const nm = r => 'Runde ' + (r.n || r.i + 1);
      if (ch.k === 'dt') {
        const dl = best && best !== cur ? delta(cur, best) : null;
        if (!best || best === cur) { host.appendChild(el('div', 'hint', 'Das ist die beste Runde. Wähle oben eine andere Runde, dann siehst du, wo sie gegenüber der besten Zeit verliert.')); idealBox(host, rows); }
        else if (!dl) host.appendChild(el('div', 'hint', 'Für diese Runden fehlt der Weg (Geschwindigkeit), der Vergleich ist nicht möglich.'));
        else {
          const w = worst(dl);
          chart(host, [Object.assign(dl, { name: nm(cur) + ' gegenüber Runde ' + (best.n || best.i + 1), cls: 's1' })], ch, w);
          host.appendChild(el('div', 'hint', 'Über 0 ist ' + nm(cur) + ' langsamer als die beste Runde. Wo die Linie steigt, geht Zeit verloren, wo sie fällt, wird Zeit gutgemacht.'
            + (w ? ' Am meisten verloren (hinterlegt): zwischen ' + Math.round(w.a) + ' m und ' + Math.round(w.b) + ' m (+' + nf(w.s, 2) + ' s).' : '')));
          trackMap(host, dl, nm(cur) + ' gegenüber Runde ' + (best.n || best.i + 1));
          idealBox(host, rows);
        }
      } else {
        const series = [Object.assign(ser(cur), { name: nm(cur), cls: 's1' })];
        if (best && best !== cur) series.push(Object.assign(ser(best), { name: 'Beste (Rd ' + (best.n || best.i + 1) + ')', cls: 's2' }));
        chart(host, series, ch);
      }
      if ((ch.k === 'gl' || ch.k === 'ga') && cur.gSrc === 'gps')
        host.appendChild(el('div', 'hint', 'G-Kräfte aus der GPS-Spur berechnet, nicht vom Beschleunigungssensor. Gut für den Vergleich der Runden untereinander, kein exakter Messwert.'));
    }

    // 3. Tabelle: Min/Max je Runde (auch die Textfassung der Diagramme)
    const cols = [
      ['Zeit', r => fmtLap(r.t), 't', 'min'],
      ['U/min', r => rng(r.rpmMin, r.rpmMax, 0), 'rpmMax', 'max'],
      ['km/h', r => rng(r.vMin, r.vMax, 1), 'vMax', 'max'],
      ['G quer', r => nf(r.gLat, 2), 'gLat', 'max'],
      ['Bremsen', r => nf(r.gBrk, 2), 'gBrk', 'max'],
      ['Beschl.', r => nf(r.gAcc, 2), 'gAcc', 'max'],
      ['Temp. °C', r => rng(r.wtMin, r.wtMax, 0), 'wtMax', 'none'],
      ['Abgas °C', r => nf(r.egtMax, 0), 'egtMax', 'none']
    ].filter(c => c[2] === 't' || rows.some(r => fin(r[c[2]])));
    const best = {};
    cols.forEach(c => { const v = col(c[2]); if (v.length && c[3] !== 'none') best[c[2]] = c[3] === 'min' ? Math.min.apply(null, v) : Math.max.apply(null, v); });
    const tw = el('div', 'lttablewrap'), tb = document.createElement('table'); tb.className = 'lt ltmm';
    const hr = document.createElement('tr'); hr.appendChild(el('th', null, 'Rd')); cols.forEach(c => hr.appendChild(el('th', null, c[0]))); tb.appendChild(hr);
    rows.forEach(r => {
      const tr = document.createElement('tr'); if (r.i === VIEW.lap) tr.className = 'sel';
      tr.appendChild(el('td', null, String(r.n || r.i + 1)));
      cols.forEach(c => { const td = el('td', fin(best[c[2]]) && r[c[2]] === best[c[2]] ? 'best ob' : '', c[1](r)); tr.appendChild(td); });
      if (r.tr) {
        tr.tabIndex = 0; tr.onclick = () => { VIEW.lap = r.i; render(host); };
        tr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tr.onclick(); } };
      }
      tb.appendChild(tr);
    });
    tw.appendChild(tb); host.appendChild(tw);
    host.appendChild(el('div', 'hint', 'Beste Werte je Spalte sind hervorgehoben. Zeile antippen, um die Runde im Diagramm zu sehen.'));
  }

  // Importe aus v2.8 hatten andere Feldnamen
  const OLD = { vmax: 'vMax', waterMax: 'wtMax', exhaustMax: 'egtMax' };
  function norm(ld) {
    (ld || []).forEach(x => { for (const k in OLD) if (k in x) { if (!(OLD[k] in x)) x[OLD[k]] = x[k]; delete x[k]; } });
  }
  // Abschnitt ein-/ausblenden: Messdaten nur bei Importen, Handfelder nur bei App-Sessions
  function refresh() {
    const grp = $('#grpTele'), perf = $('#lapPerf');
    const ii = CUR && CUR.importInfo;
    if (ii) norm(ii.lapData);
    const show = !!(ii && (ii.lapData || []).some(x => Object.keys(x).some(k => k !== 'n' && k !== 'sec')));
    if (grp) {
      grp.hidden = !show;
      if (show) {
        const sumEl = $('#tele_sum'), ld = ii.lapData;
        const rm = ld.map(x => x.rpmMax).filter(fin), vm = ld.map(x => x.vMax).filter(fin);
        if (sumEl) sumEl.textContent = [rm.length ? nf(Math.max.apply(null, rm), 0) + ' U/min' : '', vm.length ? nf(Math.max.apply(null, vm), 0) + ' km/h' : ''].filter(Boolean).join(' · ');
        if (grp.open) render($('#teleBody'));
        grp.ontoggle = () => { if (grp.open) render($('#teleBody')); };
      }
    }
    if (perf) {
      perf.hidden = !!ii;
      if ($('#perfMsg') && document.activeElement && !perf.contains(document.activeElement)) $('#perfMsg').textContent = '';
      if (!ii) {
        const p = CUR.perf || {};
        perf.querySelectorAll('input[data-perf]').forEach(inp => { const v = p[inp.dataset.perf]; if (document.activeElement !== inp) { inp.value = fin(v) ? String(v).replace('.', ',') : ''; inp.removeAttribute('aria-invalid'); } });
      }
    }
  }
  // Handfelder (App-Session): Drehzahl min/max, Höchstgeschwindigkeit – mit Plausibilitätsprüfung
  const PERF = {
    rpmMin: { lo: 500, hi: 25000, int: true, msg: 'Bitte Drehzahl als ganze Zahl zwischen 500 und 25.000 eingeben, z. B. 6500.' },
    rpmMax: { lo: 500, hi: 25000, int: true, msg: 'Bitte Drehzahl als ganze Zahl zwischen 500 und 25.000 eingeben, z. B. 14500.' },
    vMax: { lo: 5, hi: 250, int: false, msg: 'Bitte km/h zwischen 5 und 250 eingeben, z. B. 104,5.' }
  };
  function perfVal(k, raw) {
    const d = PERF[k], t = String(raw || '').trim();
    if (!t) return { v: undefined };
    // Drehzahl: Punkte/Leerzeichen sind Tausendertrenner ("14.500", "14 500")
    const v = d.int ? Number(t.replace(/[.\s']/g, '')) : Number(t.replace(/\s/g, '').replace(',', '.'));
    if (!fin(v) || v < d.lo || v > d.hi || (d.int && v % 1)) return { err: d.msg };
    return { v };
  }
  document.addEventListener('input', e => {
    const k = e.target && e.target.dataset && e.target.dataset.perf;
    if (!k || !CUR || !PERF[k]) return;
    const msg = $('#perfMsg'), r = perfVal(k, e.target.value);
    const next = Object.assign({}, CUR.perf || {});
    if (r.err) { if (msg) msg.textContent = r.err; e.target.setAttribute('aria-invalid', 'true'); return; }
    if (r.v === undefined) delete next[k]; else next[k] = r.v;
    if (fin(next.rpmMin) && fin(next.rpmMax) && next.rpmMin > next.rpmMax) {
      if (msg) msg.textContent = 'Drehzahl min ist größer als max – bitte prüfen.';
      e.target.setAttribute('aria-invalid', 'true'); return;
    }
    e.target.removeAttribute('aria-invalid');
    if (msg) msg.textContent = '';
    if (Object.keys(next).length) CUR.perf = next; else delete CUR.perf;
    scheduleSave();
  });

  // Ungültige Eingabe beim Verlassen verwerfen: gespeicherten Wert wieder anzeigen
  document.addEventListener('focusout', e => {
    const k = e.target && e.target.dataset && e.target.dataset.perf;
    if (!k || !CUR || !PERF[k] || e.target.getAttribute('aria-invalid') !== 'true') return;
    const v = (CUR.perf || {})[k];
    e.target.value = fin(v) ? String(v).replace('.', ',') : '';
    e.target.removeAttribute('aria-invalid');
    const msg = $('#perfMsg'); if (msg) msg.textContent = 'Ungültige Eingabe verworfen – gespeichert bleibt ' + (fin(v) ? String(v).replace('.', ',') : 'leer') + '.';
  });

  // Für Liste/Export: Session-Kennzahlen aus Import oder Handfeldern
  function sessionPerf(s) {
    const ld = (s.importInfo && s.importInfo.lapData) || [];
    norm(ld);
    const pick = (k, f) => { const v = ld.map(x => x[k]).filter(fin); return v.length ? f.apply(null, v) : undefined; };
    // Messwerte aus dem Laptimer gehen vor; Handfelder zählen nur ohne Import (sie sind dann ausgeblendet)
    const p = (s.importInfo && ld.some(x => fin(x.rpmMax) || fin(x.vMax))) ? {} : (s.perf || {});
    return {
      rpmMin: fin(p.rpmMin) ? p.rpmMin : pick('rpmMin', Math.min), rpmMax: fin(p.rpmMax) ? p.rpmMax : pick('rpmMax', Math.max),
      vMax: fin(p.vMax) ? p.vMax : pick('vMax', Math.max), gLat: pick('gLat', Math.max), wtMax: pick('wtMax', Math.max)
    };
  }

  // Drehen/Größe ändern: Diagramm in neuer Breite zeichnen (Schrift bleibt 12 px)
  let RS = null, LASTW = 0;
  window.addEventListener('resize', () => {
    clearTimeout(RS);
    RS = setTimeout(() => {
      const grp = $('#grpTele'), body = $('#teleBody');
      if (!grp || grp.hidden || !grp.open || !body || !CUR) return;
      if (Math.abs(body.clientWidth - LASTW) < 8) return;
      LASTW = body.clientWidth; render(body);
    }, 200);
  });

  return { build, render, refresh, sessionPerf, delta, ideal };
})();
