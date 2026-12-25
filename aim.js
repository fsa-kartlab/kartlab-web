/* AiM MyChron (5/6) – CSV-Export aus Race Studio („AiM CSV File“) lesen.
   Format geprüft an einem echten Export (Dez. 2026, MyChron 6, Schaafheim, 20 Hz):
   - Kopf "Schlüssel","Wert": Format, Session, Racer, Date ("Saturday, September 12, 2026"), Time ("5:26 PM"),
     Sample Rate, Duration, Segment ("Session" = ganze Aufzeichnung),
     Beacon Markers (Zeitpunkte der Zieldurchfahrten in s, der letzte = Ende der Aufzeichnung),
     Segment Times (Dauer je Abschnitt, "m:ss.mmm")
   - danach Kopfzeile ("Time","GPS Speed",…), Einheitenzeile, Leerzeile, Messwerte
   - genutzt: Time, GPS Speed (km/h), GPS LatAcc/LonAcc (g, vom Gerät aus GPS berechnet und geglättet),
     GPS Latitude/Longitude, RPM, Water Temp, Exhaust Temp (°C)
   - AccelerometerX/Y sind Rohwerte mit Motorvibration (Y ≈ quer, Korrelation 0,95 zu GPS LatAcc);
     angezeigt werden deshalb die glatten GPS-Werte.
   Abschnitt 1 (Start der Aufzeichnung bis erste Zieldurchfahrt) und der letzte (bis Ende der Aufzeichnung)
   sind keine ganzen Runden und werden ausgelassen. Rundennummern wie in Race Studio.
   Temperaturkanäle mit unplausiblen Sprüngen (Sensor lose oder nicht angeschlossen) werden verworfen. */
const Aim = (() => {
  // Komma-getrennt, Felder in Anführungszeichen; leere Felder bleiben erhalten (Spalten verrutschen nicht)
  const cells = l => l.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(x => x.trim().replace(/^"|"$/g, ''));
  const isAim = text => /^\uFEFF?"?Format"?\s*,\s*"?AiM CSV File/i.test(String(text || '').slice(0, 80));
  const MON = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
    januar: 1, februar: 2, märz: 3, maerz: 3, mai: 5, juni: 6, juli: 7, oktober: 10, dezember: 12 };
  function isoDate(v) {
    v = String(v || '');
    let m = v.match(/([a-zäöü]+)\s+(\d{1,2}),?\s+(\d{4})/i);                       // "September 12, 2026"
    if (m && MON[m[1].toLowerCase()]) return m[3] + '-' + String(MON[m[1].toLowerCase()]).padStart(2, '0') + '-' + m[2].padStart(2, '0');
    m = v.match(/(\d{1,2})\.?\s+([a-zäöü]+)\s+(\d{4})/i);                          // "12. September 2026"
    if (m && MON[m[2].toLowerCase()]) return m[3] + '-' + String(MON[m[2].toLowerCase()]).padStart(2, '0') + '-' + m[1].padStart(2, '0');
    m = v.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    m = v.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);                                  // TT.MM.JJJJ
    if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    m = v.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);                                  // Schrägstrich: nur eindeutig lesen
    if (m && +m[1] > 12) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    if (m && +m[2] > 12) return m[3] + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0');
    return '';
  }
  function hhmm(v) {
    const m = String(v || '').match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/i);
    if (!m) return '';
    let h = +m[1];
    if (m[3]) { const pm = /pm/i.test(m[3]); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
    return String(h).padStart(2, '0') + ':' + m[2];
  }
  const secs = v => { const p = String(v).split(':'); let s = 0; for (const x of p) { const n = parseFloat(x); if (!isFinite(n)) return NaN; s = s * 60 + n; } return s; };
  // Temperatur springt nicht um > 15 °C zwischen zwei Messpunkten; ab 2 % solcher Sprünge ist der Kanal Rauschen
  function plausibleTemp(a) {
    let jumps = 0, n = 0;
    for (let i = 1; i < a.length; i++) if (isFinite(a[i]) && isFinite(a[i - 1])) { n++; if (Math.abs(a[i] - a[i - 1]) > 15) jumps++; }
    return n > 10 && jumps / n < 0.02 && a.some(x => x > 0);
  }

  function parse(text, fileName) {
    const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
    const meta = {};
    let h = -1;
    for (let i = 0; i < lines.length; i++) {
      const c = cells(lines[i]);
      if (c[0] === 'Time' && c.length > 5) { h = i; break; }
      if (c.length >= 2) meta[c[0].toLowerCase()] = c.length === 2 ? c[1] : c.slice(1);
    }
    if (h < 0) throw new Error('In der AiM-Datei fehlen die Messwerte. Bitte in Race Studio die ganze Session als CSV exportieren.');
    const head = cells(lines[h]), I = k => head.findIndex(x => x.toLowerCase() === k.toLowerCase());
    const col = { t: I('Time'), v: I('GPS Speed'), gl: I('GPS LatAcc'), ga: I('GPS LonAcc'), lat: I('GPS Latitude'), lon: I('GPS Longitude'),
      rpm: I('RPM'), wt: I('Water Temp'), egt: I('Exhaust Temp') };
    if (col.rpm < 0) col.rpm = I('Engine RPM');
    if (col.wt < 0) col.wt = I('Head Temp');
    // Messwerte spaltenweise (schneller und sparsamer als Objekte je Zeile)
    const C = {}; Object.keys(col).forEach(k => { if (col[k] >= 0) C[k] = []; });
    for (let i = h + 1; i < lines.length; i++) {
      const c = cells(lines[i]);
      if (c.length < head.length - 1) continue;
      const t = parseFloat(c[col.t]);
      if (!isFinite(t)) continue;                                  // Einheitenzeile
      for (const k in C) { const v = parseFloat(c[col[k]]); C[k].push(isFinite(v) ? v : undefined); }
    }
    const T = C.t || [];
    if (T.length < 20) throw new Error('In der AiM-Datei stehen zu wenige Messwerte.');
    if (C.wt && !plausibleTemp(C.wt)) { delete C.wt; }
    if (C.egt && !plausibleTemp(C.egt)) { delete C.egt; }
    const dropped = ['wt', 'egt'].filter(k => col[k] >= 0 && !C[k]);

    const out = { device: 'AiM MyChron', date: isoDate(meta.date), time: hhmm(meta.time), track: typeof meta.session === 'string' ? meta.session : '',
      driver: typeof meta.racer === 'string' ? meta.racer : '', start: null, nsec: 1, laps: [], unverified: false,
      warnings: dropped.map(k => (k === 'wt' ? 'Wassertemperatur' : 'Abgastemperatur') + ' unplausibel (springt stark) – Sensor oder Kabel prüfen, Kanal nicht übernommen.') };
    if (/mychron\s*\d/i.test(meta.vehicle || '')) out.device = 'AiM ' + meta.vehicle;
    const dur = parseFloat(meta.duration) || T[T.length - 1];
    const beac = (Array.isArray(meta['beacon markers']) ? meta['beacon markers'] : [meta['beacon markers']]).map(parseFloat).filter(isFinite);
    const segT = (Array.isArray(meta['segment times']) ? meta['segment times'] : [meta['segment times']]).map(secs);
    const seg = String(meta.segment || 'Session');

    const lapOf = (n, a, b, t) => {
      let i0 = 0; while (i0 < T.length && T[i0] < a) i0++;
      let i1 = i0; while (i1 < T.length && T[i1] < b) i1++;
      const sl = k => C[k] ? C[k].slice(i0, i1) : null;
      const s = { t: T.slice(i0, i1).map(x => x - a), v: sl('v'), rpm: sl('rpm'), wt: sl('wt'), egt: sl('egt'),
        lat: sl('lat'), lon: sl('lon'), gl: sl('gl'), ga: sl('ga'), gSrc: 'gps' };
      if (s.lat && !s.lat.some(x => x)) { s.lat = null; s.lon = null; }
      if (s.lat && !out.start) { const k = s.lat.findIndex(x => x); if (k >= 0) out.start = { lat: s.lat[k], lon: s.lon[k] }; }
      return { n, t: +t.toFixed(3), sec: [], samples: s.t.length > 1 ? s : null };
    };
    if (/^session$/i.test(seg) && beac.length) {
      const b = [0].concat(beac);
      // Abschnitt 0 = Ausfahrt bis zur ersten Zieldurchfahrt; endet der letzte Abschnitt am Aufzeichnungsende, ist er die Einfahrt
      for (let k = 1; k < b.length - 1; k++) {
        if (k === b.length - 2 && Math.abs(b[k + 1] - dur) < 0.5) break;
        const t = isFinite(segT[k]) ? segT[k] : b[k + 1] - b[k];
        out.laps.push(lapOf(k + 1, b[k], b[k + 1], t));
      }
    } else {
      // Export einer einzelnen Runde ("Segment","Lap 5")
      const m = seg.match(/(\d+)/);
      out.laps.push(lapOf(m ? +m[1] : 1, 0, dur + 1, isFinite(segT[0]) ? segT[0] : dur));
    }
    out.laps = out.laps.filter(l => l.t >= 5 && l.t <= 900);
    if (!out.laps.length) throw new Error('In der AiM-Datei sind keine ganzen Runden (Zieldurchfahrten) markiert. Bitte in Race Studio prüfen, ob die Ziellinie gesetzt ist.');
    if (!out.date) out.warnings.push('Datum in der Datei nicht erkannt – bitte in der Session prüfen.');
    out.warnings.push('Ausfahrt und Einfahrt (keine ganzen Runden) sind nicht übernommen.');
    if (out.laps.some(l => !l.samples)) out.warnings.push('Für ' + out.laps.filter(l => !l.samples).length + ' Runden fehlen Messwerte (Datei unvollständig?).');
    out.files = [fileName || 'AiM.csv'];
    return out;
  }
  return { isAim, parse };
})();
