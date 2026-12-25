/* pooldata.js – was „Setups für Auswertungen teilen“ aus einer Session macht (Versand: cloud.js).

   Erlaubnisliste, keine Sperrliste: Es geht nur hinaus, was hier ausdrücklich steht. Ein neues Feld in
   schema.js wird erst geteilt, wenn es in SETUP/WEATHER ergänzt wird – dann auch firestore.rules,
   tools/pool-export.js und den Zustimmungstext (CONSENT_VERSION erhöhen) anpassen.
   Nie dabei: Fahrernamen, Startnummern, Mitfahrer, Notizen/Freitext, Fotos, GPS, Tag und Uhrzeit,
   App-IDs, eigene Strecken. */
(function () {
  // Zahlenfelder des Setups; quad = vier Räder (fl, fr, rl, rr)
  const SETUP = ['tyre_laps', 'track_front', 'track_rear', 'ballast', 'weight_total', 'main_jet', 'needle_clip', 'air_screw', 'float',
    'plug_gap', 'exhaust_y', 'rad_tape', 'water_temp', 'egt', 'rpm_max', 'sprocket_f', 'sprocket_r'];
  const QUADS = ['p_cold', 'p_hot', 't_tyre'];
  const WEATHER = ['air_temp', 'track_temp', 'humidity', 'pressure', 'wind_speed', 'wind_dir', 'clouds', 'rain'];

  function n(v) {
    if (v === '' || v === null || v === undefined) return null;
    const s = String(v).trim().replace(',', '.');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;                  // „ca. 5“ oder Text: weglassen, nicht raten
    const x = Number(s);
    return isFinite(x) && Math.abs(x) < 100000 ? x : null;
  }
  const r3 = x => Math.round(x * 1000) / 1000;

  /* Motor und Reifen sind in der App Freitext (dort könnte ein Name stehen). Geteilt wird deshalb nie der
     Text selbst, sondern nur eine erkannte Bezeichnung aus dieser Liste, sonst „andere“. */
  const ENGINES = [[/micro\s*max/i, 'Rotax Micro Max'], [/mini\s*max/i, 'Rotax Mini Max'], [/dd2/i, 'Rotax DD2'],
    [/(rotax|max).*(junior|jun\b)/i, 'Rotax Max Junior'], [/(rotax|max).*(senior|sen\b)/i, 'Rotax Max Senior'], [/rotax/i, 'Rotax (sonstige)'],
    [/x\s?30/i, 'IAME X30'], [/\bok-?\s?j\b/i, 'OK-J'], [/\bok-?\s?n\b/i, 'OK-N'], [/\bOK\b/, 'OK'], [/\bkz\s?\d?\b/i, 'KZ'], [/mini\s*60|60\s*mini/i, 'Mini 60'], [/iame/i, 'IAME (sonstige)']];
  const TYRES = ['Mojo', 'MG', 'Vega', 'LeCont', 'Bridgestone', 'Dunlop', 'Komet', 'Maxxis'];
  function engineOf(v) { const s = String(v || '').trim(); if (!s) return ''; const h = ENGINES.find(e => e[0].test(s)); return h ? h[1] : 'andere'; }
  function tyreOf(v) {
    const s = String(v || '').trim(); if (!s) return '';
    const b = TYRES.find(x => new RegExp('\\b' + x + '\\b', 'i').test(s));
    if (!b) return 'andere';
    // Modell nur aus der Liste: ein freies Kürzel könnte Initialen mit Startnummer sein („Vega JD7“).
    // Bisher nur das Modell, das die App selbst als Beispiel nennt (schema.js); weitere erst mit Beleg ergänzen
    return b + (b === 'Mojo' && /\bD2\b/i.test(s) ? ' D2' : '');
  }
  function pick(groupKey, v) {                                      // Auswahlfeld: nur Werte aus der App-Liste
    for (const g of SETUP_GROUPS) for (const f of g.fields) if (f.k === groupKey) return (f.opts || []).indexOf(v) >= 0 ? v : '';
    return '';
  }

  // Strecke → Schlüssel der Standardstrecke; eigene Strecken: null
  function trackOf(t) {
    if (!t || t.conflictCopy) return null;
    const k = trackKey(t.name), d = DEFAULT_TRACKS.find(x => trackKey(x.name) === k);
    return d && nearDefault(t, d, 2) ? trackKey(d.name) : null;    // gleicher Name, andere Bahn: nicht teilen
  }

  // Werte ohne Strecke; null = nichts Auswertbares
  function body(s) {
    if (!s || s.deleted || s.conflictCopy) return null;
    const month = /^(\d{4}-(0[1-9]|1[0-2]))-\d{2}$/.exec(s.date || '');
    if (!month) return null;
    const src = s.setup || {}, w = s.weather || {}, setup = {}, weather = {};
    SETUP.forEach(k => { const v = n(src[k]); if (v !== null) setup[k] = v; });
    if (src.tyre_new === 'neu') delete setup.tyre_laps;            // ausgeblendet, evtl. noch vom alten Satz
    QUADS.forEach(q => ['fl', 'fr', 'rl', 'rr'].forEach(c => { const v = n((src[q] || {})[c]); if (v !== null) setup[q + '_' + c] = v; }));
    WEATHER.forEach(k => { const v = n(w[k]); if (v !== null) weather[k] = v; });
    const rho = airDensity(n(w.air_temp), n(w.humidity), n(w.pressure));
    if (rho && isFinite(rho.rho)) weather.rho = r3(rho.rho);
    const ok = v => typeof v === 'number' && isFinite(v) && v > 0 && v < 3600;
    // Fehltipps unter der Mindestzeit (okLapsOf, app.js) nicht teilen
    const laps = (typeof okLapsOf === 'function' ? okLapsOf(s, Array.isArray(s.laps) ? s.laps : []) : (Array.isArray(s.laps) ? s.laps : [])).filter(ok);
    // Nur gefahrene Turns: „Turn 4 starten“ übernimmt das Setup, ohne Runden wäre es nur eine Dublette (22.12.2026).
    // Schon geteilte Einträge ohne Runden löscht cloud.js beim nächsten Lauf samt Verzeichnis
    if (!laps.length) return null;
    const sectors = [];
    for (let i = 0; i < 6; i++) {
      const l = (Array.isArray(s.secLaps) ? s.secLaps : []).map(x => Array.isArray(x) ? x[i] : null).filter(ok);
      if (!l.length) break;
      sectors.push(r3(Math.min.apply(null, l)));
    }
    const c = BestOf.condOf(s);
    return {
      v: 1, month: month[1], type: SESSION_TYPES.indexOf(s.type) >= 0 ? s.type : '',
      klass: pick('frame_class', src.frame_class), engine: engineOf(src.engine), tyre: tyreOf(src.tyre_make),
      cond: c.unknown ? 'unbekannt' : (c.k === 'wet' ? 'nass' : 'trocken'),
      weather, setup, sectors,
      best: r3(Math.min.apply(null, laps)),
      avg: r3(laps.reduce((a, b) => a + b, 0) / laps.length)
    };
  }
  /* Rohwerte für „hat der Nutzer etwas geändert?“ (cloud.js, S.shareSkip). Diese Listen NIE ändern, auch nicht, wenn
     oben Felder dazukommen: sonst gälten nach dem Update alle alten Sessions als geändert und würden geteilt. */
  const RAW1 = ['frame_class', 'engine', 'tyre_make', 'tyre_laps', 'track_front', 'track_rear', 'ballast', 'weight_total', 'main_jet', 'needle_clip', 'air_screw',
    'float', 'plug_gap', 'exhaust_y', 'rad_tape', 'water_temp', 'egt', 'rpm_max', 'sprocket_f', 'sprocket_r'], RAWQ1 = ['p_cold', 'p_hot', 't_tyre'],
    RAWW1 = ['air_temp', 'track_temp', 'humidity', 'pressure', 'wind_speed', 'wind_dir', 'clouds', 'rain', 'condition'];
  function raw(s) {
    const a = s.setup || {}, w = s.weather || {}, t = v => (v === undefined || v === null ? '' : String(v));
    return JSON.stringify([t(s.date), t(s.type), s.laps || [], s.secLaps || [], RAW1.map(k => t(a[k])),
      RAWQ1.map(q => ['fl', 'fr', 'rl', 'rr'].map(c => t((a[q] || {})[c]))), RAWW1.map(k => t(w[k]))]);
  }
  function entry(s, t) {
    const track = trackOf(t), b = track ? body(s) : null;
    return b ? Object.assign({ track }, b) : null;
  }
  window.PoolData = { entry, body, raw, engineOf, tyreOf, trackOf, SETUP, QUADS, WEATHER };
})();
