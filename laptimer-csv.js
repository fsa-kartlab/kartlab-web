/* Laptimer-Exporte als Text/CSV lesen (Alfano VisualData/ADA, AiM Race Studio, Off Camber Data u. a.).
   Kein Hersteller dokumentiert sein CSV-Layout. Der Leser ist deshalb bewusst tolerant:
   - Trennzeichen ; , oder Tab, Dezimalkomma wird erkannt
   - optionaler Kopfblock "Schlüssel;Wert" (Device, Date, Time, Track, Driver, Lap, LapTime …)
   - danach eine Tabelle, entweder
       a) Rundenliste (Spalte Rundenzeit, je Zeile eine Runde, optional Sektoren) oder
       b) Telemetrie (Zeit, Drehzahl, Speed, Temperaturen, Lat/Lon), je Datei eine Runde
          oder mit Spalte "Lap" für mehrere Runden.
   Mehrere Dateien einer Session (Alfano: eine Datei je Runde) führt merge() zusammen.
   Gestestet nur mit einer Demo-Datei im Alfano-Stil; echte Exporte können abweichen. */
const LaptimerCsv = (() => {
  const RX = {
    time: /^(time|zeit|t)(\s*\[?s\]?)?$|^time\s*\(s\)$/i,
    lap: /^(lap|runde|lap\s*n(r|o|um)?\.?|lap\s*#)$/i,
    laptime: /^(lap\s*time|laptime|rundenzeit|best\s*lap|zeit\s*runde)/i,
    sector: /^(sec(tor)?|split|sektor|s)\s*\d$/i,
    // Beschleunigung vor lat/lon prüfen: "LatAcc" ist keine Koordinate
    gl: /(lat(eral)?[\s_.-]*(acc|g)\b|acc[\s_.-]*(lat|y)|g[\s_.-]*(lat|quer)|quer)/i,
    ga: /(\blon(g|gitudinal)?[\s_.-]*(acc|g)\b|inline[\s_.-]*acc|acc[\s_.-]*(lon|x)|g[\s_.-]*(lon|längs|laengs)|längs|laengs)/i,
    egt: /(exhaust|egt|abgas)/i,
    wt: /(water|wasser|coolant|h2o|head\s*temp|cht|zylinderkopf|engine\s*temp|motor\s*temp)/i,
    rpm: /(rpm|drehzahl|^engine$|u\/min)/i,
    speed: /(speed|geschw|km\/?h|vel)/i,
    // Einheit in Klammern erlaubt: "Latitude [deg]", "GPS Latitude (°)"
    lat: /^(gps[\s_]*)?(lat|latitude|breite)(\s*[\[(].*)?$/i,
    lon: /^(gps[\s_]*)?(lon|lng|long|longitude|länge|laenge)(\s*[\[(].*)?$/i
  };
  const KEYS = {
    device: /^(device|logger|gerät|geraet|model)$/i, date: /^(date|datum)$/i, time: /^(time|uhrzeit|start)$/i,
    track: /^(track|circuit|strecke|venue)$/i, driver: /^(driver|racer|fahrer|pilot)$/i,
    lap: /^(lap|runde)$/i, laptime: /^(lap\s*time|laptime|rundenzeit)$/i
  };

  function sepOf(lines) {
    const c = { ';': 0, '\t': 0, ',': 0 };
    lines.slice(0, 40).forEach(l => { for (const s in c) c[s] += l.split(s).length - 1; });
    return c[';'] ? ';' : (c['\t'] >= c[','] ? '\t' : ',');
  }
  // "48.520", "48,520", "0:48.520", "1:02,345", "1'02.345"
  function secs(v) {
    v = String(v || '').trim().replace(/"/g, '');
    if (!v) return NaN;
    const p = v.replace(/'/g, ':').split(':');
    let s = 0;
    for (const x of p) { const n = parseFloat(x.replace(',', '.')); if (!isFinite(n)) return NaN; s = s * 60 + n; }
    return s;
  }
  const num = v => parseFloat(String(v || '').replace(/"/g, '').replace(',', '.'));
  function isoDate(v) {
    v = String(v || '').trim();
    let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    m = v.match(/^(\d{1,2})[./](\d{1,2})[./](\d{2,4})/); // europäisch TT.MM.JJJJ / TT/MM/JJJJ
    if (m) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    return '';
  }

  function parse(text, fileName) {
    const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/);
    if (!lines.some(l => l.trim())) throw new Error('Die Datei ist leer');
    const sep = sepOf(lines), split = l => l.split(sep).map(x => x.trim().replace(/^"|"$/g, ''));
    const meta = {};
    // Tabellenkopf: erste Zeile mit >= 2 Spalten, deren nächste Zeile mit einer Zahl beginnt
    let h = -1;
    for (let i = 0; i < lines.length - 1; i++) {
      const a = split(lines[i]), b = split(lines[i + 1]);
      if (a.length >= 2 && b.length >= a.length - 1 && a.filter(x => isNaN(num(x))).length >= a.length / 2
          && isFinite(secs(b[0]))) { h = i; break; }
      if (a.length === 2 && a[0]) {
        for (const k in KEYS) if (KEYS[k].test(a[0]) && !(k in meta)) meta[k] = a[1];
      }
    }
    const out = {
      device: meta.device || '', date: isoDate(meta.date), time: (meta.time || '').slice(0, 5),
      track: meta.track || '', driver: meta.driver || '', file: fileName || '', laps: [], channels: [], verified: false
    };
    if (h < 0) {
      if (meta.laptime) out.laps.push({ n: parseInt(meta.lap, 10) || 1, t: secs(meta.laptime), sec: [] });
      if (!out.laps.length) throw new Error('Keine Rundenzeiten oder Messwerte erkannt');
      return out;
    }
    const head = split(lines[h]), col = {};
    head.forEach((name, i) => {
      for (const k in RX) if (col[k] === undefined && RX[k].test(name)) { col[k] = i; break; }
    });
    const secCols = head.map((n, i) => RX.sector.test(n) ? i : -1).filter(i => i >= 0);
    out.channels = head.filter(Boolean);
    const rows = lines.slice(h + 1).map(split).filter(r => r.length > 1 && isFinite(secs(r[0])));

    if (col.laptime !== undefined) {
      // a) Rundenliste
      rows.forEach((r, i) => {
        const t = secs(r[col.laptime]);
        if (!(t > 0)) return;
        out.laps.push({ n: col.lap !== undefined ? parseInt(r[col.lap], 10) || i + 1 : i + 1, t,
          sec: secCols.map(c => secs(r[c])).filter(x => x > 0),
          rpmMax: col.rpm !== undefined ? num(r[col.rpm]) || undefined : undefined,
          vMax: col.speed !== undefined ? num(r[col.speed]) || undefined : undefined });
      });
    } else {
      // b) Telemetrie, nach Runde gruppiert
      const groups = new Map();
      rows.forEach(r => {
        const n = col.lap !== undefined ? parseInt(r[col.lap], 10) || 0 : (parseInt(meta.lap, 10) || 1);
        if (!groups.has(n)) groups.set(n, []);
        groups.get(n).push(r);
      });
      groups.forEach((rs, n) => {
        // Zeit nur aus der Zeitspalte; ohne Zeitspalte keine Rundenzeit aus dem Verlauf ableiten
        const ts = col.time !== undefined ? rs.map(r => secs(r[col.time])) : null;
        let t = groups.size === 1 && meta.laptime ? secs(meta.laptime) : NaN;
        if (!(t > 0) && ts && ts.length > 1) t = +(ts[ts.length - 1] - ts[0]).toFixed(3);
        // Rohverlauf der Runde; verdichtet wird in ltdata.js (Min/Max, 0,2-s-Raster, G aus GPS)
        const ch = k => col[k] === undefined ? null : rs.map(r => { const v = num(r[col[k]]); return isFinite(v) ? v : undefined; });
        const lap = { n, t, sec: [], samples: {
          t: ts ? ts.map(x => x - ts[0]) : null, v: ch('speed'), rpm: ch('rpm'), wt: ch('wt'), egt: ch('egt'),
          lat: ch('lat'), lon: ch('lon'), gl: ch('gl'), ga: ch('ga') } };
        out.laps.push(lap);
      });
    }
    // 5 s bis 15 min: alles andere ist keine Runde (z. B. ganze Session ohne Rundenspalte)
    const found = out.laps.length;
    out.laps = out.laps.filter(l => l.t >= 5 && l.t <= 900).sort((a, b) => a.n - b.n);
    if (found && !out.laps.length && col.laptime !== undefined) throw new Error('Keine gültigen Rundenzeiten (5 s bis 15 min) in der Datei gefunden.');
    out.laps.forEach(l => { if (!(l.rpmMax > 0)) delete l.rpmMax; if (!(l.vMax > 0)) delete l.vMax; });
    if (!out.laps.length) throw new Error('Keine Rundenzeiten erkannt. Die Datei enthält nur Messwerte ohne Rundenaufteilung – bitte in der Laptimer-Software je Runde oder mit Rundenspalte exportieren.');
    return out;
  }

  // Mehrere Dateien derselben Session zusammenführen (gleiche Runde: spätere Datei gewinnt nicht, erste bleibt)
  function merge(list) {
    if (!list.length) return null;
    const base = Object.assign({}, list[0], { laps: [], files: [] }), seen = new Set();
    list.forEach(x => {
      base.files.push(x.file);
      ['device', 'date', 'time', 'track', 'driver'].forEach(k => { if (!base[k] && x[k]) base[k] = x[k]; });
      x.laps.forEach(l => { if (!seen.has(l.n)) { seen.add(l.n); base.laps.push(l); } });
    });
    base.laps.sort((a, b) => a.n - b.n);
    return base;
  }

  return { parse, merge, secs };
})();
