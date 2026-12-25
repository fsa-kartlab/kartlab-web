/* Alfano 6 – Export der App „ADA“ (Android ADA CLASSIQUE 5.x) lesen, als ZIP oder als einzelne CSV-Dateien.
   Format geprüft an 6 echten Exporten (Dez. 2026, Alfano 6 SN8903, Liedolsheim/Harsewinkel/Kerpen/Walldorf/Wittgenborn).
   Eine Session = ein ZIP mit
   - SN<nr>_<TTMMJJ>_<HH>H<MM>_<FAHRER>_<STRECKE>_<runden>_<nr>.csv  Rundenübersicht
       Zeile 1: TT-MM-JJJJ, HH:MM, Runden, Seriennr., Strecke, Fahrer, … , „ALFANO 6“, END, Sektoren, … , Klasse, Art (FREE/WARMUP …)
       Zeile 2: Kopf „lap,time lap,time partiel 1..6,Min RPM,Max RPM,Min Speed GPS,Max Speed GPS,Min T1,Max T1 … max EGT,Hdop“
       Zeiten in ms, Speed in 1/10 km/h, Temperatur in 1/10 °C
   - LAP_<n>_ALFANO6_LAP_….csv  Messverlauf je Runde, 10 Hz, ohne Zeitspalte:
       Partiel,RPM,Speed GPS,T1,T2,Gf. X,Gf. Y,Orientation,Speed rear,RPM 1..5,Lat.,Lon.,Altitude
       Gf. X = Querbeschleunigung, Gf. Y = Längsbeschleunigung, beide 1000 = 0 G, 100 = 1 G
       (Y < 1000 beim Beschleunigen; gegen GPS geprüft, Korrelation 0,9 bzw. 0,97). Lat/Lon in 1e-6 Grad.
     Die letzte LAP-Datei ohne Zeile in der Übersicht ist die Einfahrt in die Box und wird ausgelassen.
   - lap_theorique.csv (Idealrunde), projection_orthogonale2023.csv, PARAMETRE….dat, EEPROM_*.dat: nicht gebraucht. */
const Alfano = (() => {
  const HZ = 10;
  // Komma oder Semikolon (je nach Spracheinstellung der ADA-App)
  const csvRows = t => { const L = String(t || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
    const sep = L.slice(0, 3).join('').split(';').length > L.slice(0, 3).join('').split(',').length ? ';' : ',';
    return L.map(l => l.split(sep).map(x => x.trim())); };
  const base = n => String(n || '').split(/[\\/]/).pop();
  const isSummary = f => /^SN\d+_.*\.csv$/i.test(base(f.name)) && /(^|\n)lap[,;]time lap[,;]/i.test(f.text.slice(0, 600));
  const lapNo = f => { const m = base(f.name).match(/^LAP_(\d+)_/i); return m ? +m[1] : 0; };
  const isLap = f => lapNo(f) > 0 && /^Partiel[,;]RPM[,;]/i.test(f.text.slice(0, 40));
  const isAda = files => files.some(f => isSummary(f) || isLap(f));

  // ZIP lesen (nur „stored“ und „deflate“, wie es ADA erzeugt); 'deflate-raw' kann DecompressionStream im WebView ab Chrome 103
  const isZip = b => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
  async function unzip(bytes, maxTotal) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let e = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('Das ZIP-Archiv ist beschädigt oder unvollständig.');
    const cnt = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true), total = 0;
    const out = [];
    for (let k = 0; k < cnt; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Das ZIP-Archiv ist beschädigt.');
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      const name = new TextDecoder('utf-8').decode(bytes.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + xl + cl;
      if (name.endsWith('/') || !/\.(csv|txt|uni)$/i.test(name)) continue;    // nur Messdaten, keine .dat/Ordner
      const big = () => new Error('Das ZIP-Archiv ist entpackt zu groß. Bitte nur eine Session exportieren.');
      total += usize;
      if (maxTotal && total > maxTotal) throw big();
      const ds = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
      const raw = bytes.subarray(ds, ds + csize);
      let data;
      if (method === 0) data = raw.slice();
      else if (method === 8) {
        let ds2;
        try { ds2 = new DecompressionStream('deflate-raw'); }     // fehlt in alten WebViews (vor Chrome 103)
        catch (x) { throw new Error('Dieses Handy kann das ZIP nicht entpacken. Bitte „Android System WebView“ im Play Store aktualisieren und den Import wiederholen.'); }
        try { data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(ds2)).arrayBuffer()); }
        catch (x) { throw new Error('Das ZIP-Archiv ist beschädigt. Bitte in der ADA-App neu exportieren.'); }
        if (maxTotal && (total += data.length - usize) > maxTotal) throw big();   // echte Größe zählt, nicht die Angabe im ZIP
      } else throw new Error('Dieses ZIP-Format kennt die App nicht. Bitte die Session in der ADA-App neu exportieren.');
      out.push({ name: base(name), bytes: data });
    }
    return out;
  }

  const SESSION_ART = { FREE: 'Freies Fahren', WARMUP: 'Training', PRACTICE: 'Training', TRAINING: 'Training', QUALIF: 'Zeittraining', QUALIFYING: 'Zeittraining' };

  // files: [{ name, text }] – Übersicht und/oder LAP-Dateien einer Session
  function parse(files) {
    const sum = files.find(isSummary);
    const lapFiles = new Map();
    files.filter(isLap).forEach(f => { if (!lapFiles.has(lapNo(f))) lapFiles.set(lapNo(f), f); });
    const out = { device: 'Alfano 6', date: '', time: '', track: '', driver: '', start: null, nsec: 1, laps: [], unverified: false };
    let rows = [];
    if (sum) {
      const R = csvRows(sum.text), m = R[0] || [];
      const d = (m[0] || '').match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
      if (d) out.date = d[3] + '-' + d[2].padStart(2, '0') + '-' + d[1].padStart(2, '0');
      if (/^\d{1,2}:\d{2}$/.test(m[1] || '')) out.time = m[1].padStart(5, '0');
      out.track = m[4] || ''; out.driver = m[5] || '';
      if (/alfano/i.test(m[10] || '')) out.device = m[10].replace(/\s+/g, ' ').replace(/^ALFANO/i, 'Alfano');
      const art = m.find(x => SESSION_ART[String(x).toUpperCase()]);
      if (art) out.type = SESSION_ART[art.toUpperCase()];
      const h = R[1] || [], c = k => h.findIndex(x => x.toLowerCase() === k);
      const I = { lap: c('lap'), t: c('time lap'), rpmMin: c('min rpm'), rpmMax: c('max rpm'), vMin: c('min speed gps'), vMax: c('max speed gps'),
        wtMin: c('min t1'), wtMax: c('max t1'), egt: c('max egt') };
      const P = h.map((x, i) => /^time partiel \d$/i.test(x) ? i : -1).filter(i => i >= 0);
      if (I.lap < 0 || I.t < 0) throw new Error('Die Alfano-Rundenübersicht hat ein unbekanntes Format.');
      rows = R.slice(2).filter(r => /^\d+$/.test(r[I.lap] || ''));
      const g = (r, i, f) => { if (i < 0) return undefined; const v = +r[i]; return isFinite(v) ? f(v) : undefined; };
      rows.forEach(r => {
        const t = +r[I.t] / 1000;
        if (!(t > 0)) return;
        const sec = P.map(i => +r[i] / 1000).filter(x => x > 0);
        const lap = { n: +r[I.lap], t, sec: sec.length > 1 ? sec : [] };
        const rmin = g(r, I.rpmMin, v => v), rmax = g(r, I.rpmMax, v => v);
        if (rmax > 0) lap.rpmMax = rmax;
        if (rmin >= 1000) lap.rpmMin = rmin;               // 0 = Motor stand (Box)
        const vmax = g(r, I.vMax, v => v / 10);
        if (vmax > 0) { lap.vMax = vmax; lap.vMin = g(r, I.vMin, v => v / 10); }
        const tmax = g(r, I.wtMax, v => v / 10);
        if (tmax > 0) { lap.wtMax = tmax; lap.wtMin = g(r, I.wtMin, v => v / 10); }
        const egt = g(r, I.egt, v => v);
        if (egt > 0) lap.egtMax = egt;
        out.laps.push(lap);
      });
      out.nsec = out.laps.reduce((x, l) => Math.max(x, l.sec.length), 0) || 1;
    } else {
      // nur LAP-Dateien: Rundenzeit aus der Zahl der Messpunkte (10 Hz), deshalb als ungeprüft markiert
      lapFiles.forEach((f, n) => { const k = csvRows(f.text).length - 1; if (k > 0) out.laps.push({ n, t: +(k / HZ).toFixed(1), sec: [] }); });
      out.unverified = true;
    }
    if (!out.laps.length) throw new Error('In den Alfano-Dateien stehen keine Rundenzeiten. Bitte die ganze Session als ZIP aus der ADA-App exportieren.');

    // Messverlauf je Runde
    out.laps.forEach(l => {
      const f = lapFiles.get(l.n); if (!f) return;
      const R = csvRows(f.text), h = R[0] || [], c = k => h.findIndex(x => x.toLowerCase() === k);
      const I = { rpm: c('rpm'), v: c('speed gps'), wt: c('t1'), gx: c('gf. x'), gy: c('gf. y'), lat: c('lat.'), lon: c('lon.') };
      const D = R.slice(1).filter(r => r.length >= h.length - 1);
      if (D.length < 2) return;
      const ch = (i, f) => i < 0 ? null : D.map(r => { const v = parseFloat(r[i]); return isFinite(v) ? f(v) : undefined; });
      const s = { t: D.map((_, i) => i / HZ), rpm: ch(I.rpm, v => v), v: ch(I.v, v => v / 10), wt: ch(I.wt, v => v / 10),
        gl: ch(I.gx, v => (v - 1000) / 100), ga: ch(I.gy, v => (1000 - v) / 100),
        lat: ch(I.lat, v => v / 1e6), lon: ch(I.lon, v => v / 1e6), egt: null };
      if (s.wt && !s.wt.some(x => x > 0)) s.wt = null;                     // T1 nicht angeschlossen
      if (s.gl && !s.gl.some(x => x)) { s.gl = null; s.ga = null; }
      if (s.lat && !s.lat.some(x => x)) { s.lat = null; s.lon = null; }
      if (s.lat && !out.start) { const k = s.lat.findIndex(x => x); if (k >= 0) out.start = { lat: s.lat[k], lon: s.lon[k] }; }
      l.samples = s;
    });
    out.laps.sort((a, b) => a.n - b.n);
    return out;
  }

  return { isZip, unzip, isAda, parse };
})();
