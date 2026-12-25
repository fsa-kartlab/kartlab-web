/* Laptimer-Import (seit v2.8): Unipro .uni, Alfano 6 (ADA-ZIP, seit v2.10), AiM/OCD als CSV/TXT.
   Importierte Daten bleiben erkennbar: session.source = 'import' (eigene Session)
   oder session.importInfo an einer App-Session (angehängte Laptimer-Zeiten).
   importInfo: { device, files[], importedAt, hash, driver, skipped, lapData[], appLaps? }
   lapData je übernommener Runde: verdichtete Kanäle (Drehzahl, Speed, Temperaturen, Sektoren),
   keine Rohdaten, damit die Datenbank auf dem Handy klein bleibt.
   Braucht app.js (CUR, SESSIONS, TRACKS, DB …), extras.js (Sheets), unipro.js, alfano.js, laptimer-csv.js. */
let LTIMPORT = false;

// FNV-1a über alle Bytes: erkennt dieselbe Datei beim zweiten Import
function ltHash(bytes) {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16) + '-' + bytes.length;
}
function ltText(bytes) {
  const t = new TextDecoder('utf-8').decode(bytes);
  return t.includes('�') ? new TextDecoder('windows-1252').decode(bytes) : t;
}
// Runde 1 und Runden > 15 % über dem Median gelten als Ausfahrt/Box
function ltMarkSlow(laps) {
  const s = laps.map(l => l.t).sort((a, b) => a - b), med = s[Math.floor(s.length / 2)] || 0;
  laps.forEach((l, i) => { if (l.slow === undefined) l.slow = (i === 0 && laps.length > 2) || l.t > med * 1.15; });
}

// Datei(en) -> ein neutrales Ergebnis { device, date, time, track, driver, start, nsec, laps, files, hash }
// orig: die gewählten Dateien (für Prüfsumme und Anzeige), wenn ZIPs vorher entpackt wurden
function ltParse(files, orig) {
  const uni = [], texts = [], csv = [], hashes = (orig || files).map(f => ltHash(f.bytes));
  for (const f of files) {
    const buf = f.bytes.buffer.slice(f.bytes.byteOffset, f.bytes.byteOffset + f.bytes.byteLength);
    if (Unipro.isUnipro(buf)) {
      const r = Unipro.parse(buf);
      r.files = [f.name]; uni.push(r);
    } else texts.push({ name: f.name, text: ltText(f.bytes) });
  }
  const aim = texts.filter(t => Aim.isAim(t.text));
  if (aim.length && (aim.length > 1 || texts.length > 1)) throw new Error('Bitte eine AiM-Datei auf einmal importieren (eine CSV je Session).');
  const ada = !aim.length && texts.length && Alfano.isAda(texts);
  if (!ada && !aim.length) texts.forEach(t => csv.push(LaptimerCsv.parse(t.text, t.name)));
  if (uni.length + (texts.length ? 1 : 0) > 1) throw new Error('Bitte eine Session auf einmal importieren (eine .uni-Datei, ein Alfano-ZIP oder die CSV-Dateien einer Session).');
  let r;
  if (uni.length) r = uni[0];
  else if (aim.length) r = Aim.parse(aim[0].text, aim[0].name);
  else if (ada) { r = Alfano.parse(texts); r.files = texts.map(t => t.name); }
  else {
    const m = LaptimerCsv.merge(csv);
    const ns = m.laps.reduce((x, l) => Math.max(x, (l.sec || []).length), 0);
    const gl = m.laps.find(l => l.samples && (l.samples.lat || []).some(x => isFinite(x)));
    const k0 = gl ? gl.samples.lat.findIndex(x => isFinite(x) && x) : -1;
    const start = k0 >= 0 ? [{ lat: gl.samples.lat[k0], lon: gl.samples.lon[k0] }] : null;
    r = { device: m.device || 'Laptimer (CSV)', date: m.date, time: m.time, track: m.track, driver: m.driver,
      start: start ? start[0] : null, nsec: ns > 1 ? ns : 1, laps: m.laps, files: m.files, unverified: true };
  }
  if (orig) r.files = orig.map(f => f.name);
  ltMarkSlow(r.laps);
  r.hash = hashes.sort().join('+');
  return r;
}

function ltGuessTrack(r) {
  if (r.start && r.start.lat) {
    const n = nearestTrack(r.start.lat, r.start.lon);
    if (n && n.km <= 2) return n.t;
  }
  const k = trackKey(String(r.track || '').replace(/\bgps\b/ig, '').replace(/^kartbahn\s+/i, ''));
  if (!k) return null;
  return TRACKS.find(t => trackKey(t.name) === k)
    || TRACKS.find(t => { const tk = trackKey(t.name); return tk.length > 3 && (k.includes(tk) || tk.includes(k)); })
    || null;
}

// ZIP-Archive (Alfano ADA) entpacken; übrige Dateien bleiben, wie sie sind
async function ltExpand(files) {
  if (!files.some(f => Alfano.isZip(f.bytes))) return null;
  const out = [];
  for (const f of files) {
    if (Alfano.isZip(f.bytes)) out.push(...(await Alfano.unzip(f.bytes, 4 * LT_MAX_BYTES)));
    else out.push(f);
  }
  if (!out.length) throw new Error('Im ZIP-Archiv liegen keine Laptimer-Daten (.csv, .txt oder .uni).');
  return out;
}

async function ltImportFiles(files) {
  const st = $('#x_status');
  let r;
  try {
    const ex = await ltExpand(files);
    r = ex ? ltParse(ex, files) : ltParse(files);
  }
  catch (e) {
    // eigene Meldungen sind deutsch und nennen den nächsten Schritt; technische Fehler nicht roh zeigen
    const own = e && e.constructor === Error;
    st.textContent = '';
    infoSheet('Datei nicht lesbar', [own ? e.message : 'Die Datei ist beschädigt, abgeschnitten oder in einem unbekannten Format.'],
      'Unterstützt: Unipro .uni, Alfano-ZIP aus der ADA-App, AiM-MyChron-CSV aus Race Studio sowie CSV/TXT-Exporte (z. B. Off Camber Data). Bitte am Laptimer neu exportieren. Hilft das nicht, schick die Datei über „Feedback an den Entwickler“.');
    return;
  }

  // 1. schon importiert? Gleiche Datei (Prüfsumme) oder gleicher Inhalt (z. B. dasselbe ZIP zweimal heruntergeladen)
  const sig = [r.device, r.date, r.time, r.laps.map(l => l.t.toFixed(3)).join(',')].join('|');
  const dup = SESSIONS.find(s => s.importInfo && (s.importInfo.hash === r.hash || s.importInfo.sig === sig));
  if (dup && !(await askSheet('Schon importiert',
    'Diese Datei steckt schon in der Session vom ' + deDate(dup.date) + ' (' + trackName(dup.trackId) + ').',
    'Trotzdem importieren', { cancel: 'Abbrechen' }))) return;

  // 2. Vorschau + Rundenwahl
  const fast = r.laps.filter(l => !l.slow), best = r.laps.reduce((x, l) => Math.min(x, l.t), Infinity);
  const sub = [r.device, r.track, r.date ? deDate(r.date) + (r.time ? ' ' + r.time : '') : 'ohne Datum (heute wird eingetragen)',
    r.driver ? 'Fahrer in der Datei: ' + r.driver : '', 'Beste ' + fmtLap(best)].filter(Boolean).join(' · ');
  let laps = r.laps;
  if (fast.length && fast.length < r.laps.length) {
    const i = await pickSheet('Welche Runden übernehmen?', sub, [
      { label: 'Ohne Ausfahrt und Boxrunden', sub: fast.length + ' Runden · ' + (r.laps.length - fast.length) + ' ausgeblendet' },
      { label: 'Alle Runden', sub: r.laps.length + ' Runden' }
    ]);
    if (i === null) return;
    if (i === 0) laps = fast;
  } else if (!(await askSheet((r.laps.length === 1 ? 'Eine Runde' : r.laps.length + ' Runden') + ' importieren?', sub, 'Weiter'))) return;

  // 3. Strecke
  let tr = ltGuessTrack(r);
  if (!tr) {
    const list = TRACKS.slice().sort((a, b) => a.name.localeCompare(b.name));
    if (r.start && r.start.lat) list.sort((a, b) => (typeof a.lat === 'number' ? distKm(r.start.lat, r.start.lon, a.lat, a.lon) : 1e9)
      - (typeof b.lat === 'number' ? distKm(r.start.lat, r.start.lon, b.lat, b.lon) : 1e9));
    const i = await pickSheet('Auf welcher Strecke?', r.track ? 'In der Datei steht „' + r.track + '“.' : null,
      list.slice(0, 30).map(t => ({ label: t.name })));
    if (i === null) return;
    tr = list[i];
  }

  // 4. neue Session oder an eine App-Session vom selben Tag anhängen
  const same = SESSIONS.filter(s => s.date === r.date && s.trackId === tr.id && s.source !== 'import');
  let target = null;
  if (same.length) {
    const i = await pickSheet('Wohin mit den Zeiten?', tr.name + (r.date ? ' · ' + deDate(r.date) : ''), [
      { label: 'Als neue Session speichern', sub: 'eigene Session, als importiert markiert' }
    ].concat(same.map(s => ({ label: 'An Session ' + (s.time || '') + ' · ' + (s.type || '') + ' anhängen',
      sub: s.importInfo ? 'hat schon Laptimer-Zeiten – werden ersetzt, die gestoppten App-Zeiten bleiben gesichert'
        : (s.laps || []).length ? (s.laps.length + ' App-Runden werden durch die Laptimer-Zeiten ersetzt (bleiben gesichert)')
        : 'Setup und Notizen bleiben erhalten' }))));
    if (i === null) return;
    if (i > 0) target = same[i - 1];
  }

  const useSec = r.nsec > 1 && r.nsec <= SEC_MAX && laps.every(l => (l.sec || []).length === r.nsec);
  const info = {
    device: r.device, files: r.files, importedAt: Date.now(), hash: r.hash, sig, driver: r.driver || '',
    track: r.track || '', unverified: !!r.unverified, warnings: r.warnings && r.warnings.length ? r.warnings : undefined, skipped: r.laps.length - laps.length, nsec: r.nsec,
    lapData: laps.map(l => {
      // Min/Max: Werte aus der Rundenübersicht des Geräts haben Vorrang, der Rest kommt aus dem Verlauf
      const b = l.samples ? LtData.build(l.samples) : null, o = { n: l.n };
      Object.assign(o, b ? b.sum : {});
      ['rpmMin', 'rpmMax', 'vMin', 'vMax', 'wtMin', 'wtMax', 'egtMax'].forEach(k => { if (isFinite(l[k])) o[k] = l[k]; });
      if (b && b.tr) o.tr = b.tr;
      if ((l.sec || []).length && !useSec) o.sec = l.sec.map(v => +v.toFixed(3));
      return o;
    })
  };
  const lapT = laps.map(l => +l.t.toFixed(3)), secT = useSec ? laps.map(l => l.sec.map(v => +v.toFixed(3))) : null;

  await autosave(true);                       // offene Session vorher sichern
  let s;
  if (target) {
    s = JSON.parse(JSON.stringify(await DB.get('sessions', target.id)));
    const old = s.importInfo;
    if (old && old.appLaps) {            // schon einmal angehängt: der gesicherte App-Stand bleibt der ursprüngliche
      info.appLaps = old.appLaps; info.appSecLaps = old.appSecLaps || null; info.appNsec = old.appNsec || 1;
    } else {
      info.appLaps = s.laps || []; info.appSecLaps = s.secLaps || null; info.appNsec = s.nsec || 1;
    }
    s.laps = lapT;
    if (secT) { s.secLaps = secT; s.nsec = r.nsec; } else { delete s.secLaps; s.nsec = 1; }
    s.importInfo = info;
  } else {
    s = emptySession();
    // Grundeinstellung nur für heutige Fahrten: bei älteren wären Klasse, Motor oder Gewicht nur geraten
    if ((r.date || todayISO()) !== todayISO()) s.setup = {};
    Object.assign(s, { date: r.date || todayISO(), time: r.time || '', trackId: tr.id, laps: lapT, source: 'import', importInfo: info });
    if (r.type && SESSION_TYPES.includes(r.type)) s.type = r.type;
    if (secT) { s.secLaps = secT; s.nsec = r.nsec; }
  }
  s.updatedAt = Date.now();
  await DB.put('sessions', s);
  await loadSessions(); renderSessions();

  st.textContent = 'Importiert: ' + laps.length + ' Runden (' + r.device + ').';
  toast((laps.length === 1 ? 'Eine Runde' : laps.length + ' Runden') + ' importiert');
  // 5. Strecke ohne GPS-Layout: aus der Spur der Datei eines anbieten (erst nach der Erfolgsmeldung;
  //    „Nicht jetzt“ wird je Strecke gemerkt, Fehler hier gefährden den gespeicherten Import nicht)
  try {
    const tk = TRACKS.find(t => t.id === tr.id);
    if (tk && !tk.gps && !tk.ltNoLayout && ltGpsLaps(r).length) {
      const own = isUserImg(tk.img);
      const ok = await askSheet(own ? 'Streckenbild ersetzen?' : 'Streckenlayout erstellen?',
        'Die Datei enthält die GPS-Spur. Daraus zeichnet die App das Layout von ' + tk.name + ' maßstabsgetreu, mit Länge und Start/Ziel.'
        + (own ? ' Dein bisheriges Bild bleibt in der Strecke unter „Weitere Bilder“.' : '') + ltMarkerNote(tk)
        + ' Geht auch später jederzeit im Streckeneditor.',
        own ? 'Bild ersetzen' : 'Layout erstellen', { cancel: 'Nein, danke' });
      const t2 = JSON.parse(JSON.stringify(tk));
      let m = null;
      if (ok) m = ltApplyLayout(t2, r); else t2.ltNoLayout = true;     // später geht es über den Streckeneditor
      if (ok && own) await withTrackLock(async () => {                  // bisheriges eigenes Bild unter „Weitere Bilder“ aufheben
        const log = await mergeLog(); setAsideImg(log, tk.id, tk.img); await DB.put('meta', { k: 'tracks_merged', v: log });
      });
      await DB.put('tracks', t2); TRACKS = await DB.all('tracks');
      if (m) toast('Layout erstellt: ' + m.len + ' m');
    }
  } catch (e) {
    console.warn('Layout aus Import', e);
    toast('Layout konnte nicht erstellt werden – im Streckeneditor erneut versuchen');
  }
  await openSession(s.id);
}

// GPS-Spur je Runde aus dem Import (schnelle Runden zuerst; Box-/Ausfahrten verfälschen den Mittelwert)
function ltGpsLaps(r) {
  const spur = l => {
    const s = l.samples; if (!s || !s.lat || !s.lon) return null;
    const p = [];
    s.lat.forEach((la, i) => { const lo = s.lon[i]; if (isFinite(la) && isFinite(lo) && la && lo) p.push({ lat: la, lon: lo }); });
    return p.length > 50 && lapLength(p) > 200 ? p : null;
  };
  const fast = r.laps.filter(l => !l.slow).map(spur).filter(Boolean);
  return fast.length ? fast : r.laps.map(spur).filter(Boolean);
}
// Kurven/Sektorpunkte hängen am alten Bild: Hinweis, dass sie neu gesetzt werden müssen
function ltMarkerNote(t) {
  const n = (t.corners || []).filter(c => c.x !== undefined).length + (t.sectors || []).length;
  return t.img && n ? ' Die ' + n + ' gesetzten Kurven-/Sektorpunkte passen dann nicht mehr zum Bild und müssen neu gesetzt werden.' : '';
}
// Layout (wie bei KML/GPX) aus den gemittelten Runden; Ergebnis direkt am Streckenobjekt t
function ltApplyLayout(t, r) {
  const laps = ltGpsLaps(r);
  if (!laps.length) return null;
  const m = meanLap(laps, 600), out = buildLayoutFromTrack(m.pts, t.name);
  t.img = out.svg;
  t.gps = { pts: m.pts, len: Math.round(out.len), rec: Date.now(), src: (r.files || []).join(', ') || r.device, laps: m.used, from: 'lt' };   // from: beginnt an Start/Ziel
  if (!t.lat || !t.lon) { t.lat = +m.pts[0].lat.toFixed(5); t.lon = +m.pts[0].lon.toFixed(5); t.approx = false; }
  return { len: t.gps.len, used: m.used, total: m.total };
}
// Streckeneditor: „Layout aus Laptimer-Datei“ – wirkt auf CURTRACK, gespeichert wird mit „Speichern“ wie bei KML/GPX
async function ltLayoutFiles(files) {
  let r;
  try { const ex = await ltExpand(files); r = ex ? ltParse(ex, files) : ltParse(files); }
  catch (e) {
    infoSheet('Datei nicht lesbar', [e && e.constructor === Error ? e.message : 'Die Datei ist beschädigt oder in einem unbekannten Format.'],
      'Unterstützt: Unipro .uni, Alfano-ZIP aus der ADA-App sowie CSV/TXT mit GPS-Spalten.');
    return;
  }
  if (!ltGpsLaps(r).length) { infoSheet('Keine GPS-Spur', ['In dieser Datei stehen keine GPS-Positionen.'], 'Für das Layout braucht es einen Laptimer mit GPS (z. B. Unipro UniGo oder Alfano 6).'); return; }
  const own = isUserImg(CURTRACK.img);
  const mk = (own ? 'Dein eigenes Streckenbild wird ersetzt.' : '') + ltMarkerNote(CURTRACK);
  if (mk && !(await askSheet(own ? 'Streckenbild ersetzen?' : 'Layout ersetzen?', mk.trim(), own ? 'Bild ersetzen' : 'Layout ersetzen'))) return;
  const m = ltApplyLayout(CURTRACK, r);
  if (CURTRACK.lat) { $('#t_lat').value = CURTRACK.lat; $('#t_lon').value = CURTRACK.lon; }
  renderTrackLayout();
  recInfo('Layout aus ' + r.device + ': ' + m.len + ' m, gemittelt aus ' + m.used + ' von ' + m.total + ' Runden. Speichern nicht vergessen.');
  toast('Layout aus Laptimer-Datei erzeugt');
}

// Hinweis im Rundenbereich einer Session mit importierten Zeiten
function ltRenderHint() {
  const host = $('#lapImport'); if (!host) return;
  host.innerHTML = '';
  const ii = CUR && CUR.importInfo;
  if (typeof LtData !== 'undefined') LtData.refresh();      // Messdaten-Abschnitt bzw. Handfelder
  if (!ii) { host.hidden = true; return; }
  host.hidden = false;
  const d = new Date(ii.importedAt);
  const ld = ii.lapData || [];
  let txt = '⤓ Rundenzeiten importiert aus ' + ii.device + ' (' + ((ii.files || []).length > 3 ? ii.files.length + ' Dateien' : (ii.files || []).join(', ')) + ') am '
    + d.toLocaleDateString('de-DE') + '.';
  if (ii.skipped) txt += ' ' + ii.skipped + ' Ausfahrt-/Boxrunden ausgeblendet.';
  if (ii.nsec > SEC_MAX) txt += ' Die ' + ii.nsec + ' Sektorzeiten je Runde sind mitgesichert (die App zeigt höchstens ' + SEC_MAX + ').';
  if (ii.unverified) txt += ' Format nicht von einem echten Export geprüft – bitte Zeiten kurz gegenlesen.';
  (ii.warnings || []).forEach(w => { txt += ' ' + w; });
  host.appendChild(el('div', 'hint', txt));
  if (ii.appLaps) {
    const n = ii.appLaps.length;
    const b = el('button', 'btn ghost', n ? 'Gestoppte App-Zeiten wiederherstellen' : 'Laptimer-Zeiten wieder entfernen');
    b.type = 'button'; b.dataset.nodirty = '1';
    b.onclick = async () => {
      if (!(await askSheet(n ? 'App-Zeiten wiederherstellen?' : 'Laptimer-Zeiten entfernen?',
        (n ? 'Die ' + n + ' gestoppten Runden ersetzen wieder die Laptimer-Zeiten.' : 'Die Session hat dann wieder keine Runden.')
        + ' Die Laptimer-Datei kannst du jederzeit neu importieren.', n ? 'Wiederherstellen' : 'Entfernen'))) return;
      CUR.laps = ii.appLaps;
      if (ii.appSecLaps) CUR.secLaps = ii.appSecLaps; else delete CUR.secLaps;
      CUR.nsec = ii.appNsec || 1;
      delete CUR.importInfo;
      renderLaps(); updateGroupSummaries(); scheduleSave();
      toast(n ? 'App-Zeiten wiederhergestellt' : 'Laptimer-Zeiten entfernt');
    };
    const row = el('div', 'btnrow'); row.appendChild(b); host.appendChild(row);
  }
}

// Ein Import zur Zeit; jeder Fehler endet in einer verständlichen Meldung statt still
const LT_MAX_BYTES = 25 * 1024 * 1024;
let LTBUSY = false;
async function ltRun(getFiles, handler) {
  if (LTBUSY) { toast('Import läuft schon'); return; }
  LTBUSY = true;
  const st = $('#x_status');
  st.textContent = 'Datei wird gelesen …';
  try {
    const files = await getFiles();
    if (files.some(f => f.bytes.length > LT_MAX_BYTES)) {
      st.textContent = '';
      infoSheet('Datei zu groß', ['Laptimer-Dateien über 25 MB liest die App nicht.'], 'Bitte nur die eine Session exportieren, nicht den ganzen Speicher des Laptimers.');
      return;
    }
    await (handler || ltImportFiles)(files);
    if (st.textContent === 'Datei wird gelesen …') st.textContent = '';
  } catch (e) {
    st.textContent = '';
    const db = e && (e.name === 'QuotaExceededError' || /quota|IDB|transaction/i.test(String(e.name) + ' ' + String(e.message)));
    infoSheet('Import nicht gespeichert', [db ? 'Der Speicher ist voll.' : 'Beim Import ist etwas schiefgelaufen.'],
      db ? 'Fotos löschen oder ein Backup exportieren und es dann noch einmal versuchen.' : 'Bitte noch einmal versuchen. Hilft das nicht, schick die Datei über „Feedback an den Entwickler“.');
  } finally { LTBUSY = false; }
}

// Knopf, Dateiauswahl (Browser: mehrere Dateien), Android-Rückruf (eine Datei, base64, Name seit v2.8)
(() => {
  const btn = $('#x_ltimport'), inp = $('#x_ltfile'), lb = $('#t_ltlayout');
  if (!btn || !inp) return;
  let mode = null;                                  // Handler für die nächste Dateiauswahl
  const pick = h => {
    mode = h;
    if (window.Android && window.Android.openFile) { LTIMPORT = true; WKIMPORT = false; window.Android.openFile(); return; }
    inp.click();
  };
  btn.onclick = () => pick(ltImportFiles);
  if (lb) lb.onclick = () => pick(ltLayoutFiles);
  inp.onchange = e => {
    const fs = Array.from(e.target.files || []); e.target.value = '';
    if (!fs.length) return;
    ltRun(() => Promise.all(fs.map(f => f.arrayBuffer().then(b => ({ name: f.name, bytes: new Uint8Array(b) })))), mode);
  };
  const prev = window.__onFileImported;
  window.__onFileImported = (b64, name) => {
    if (!LTIMPORT) return prev(b64, name);
    LTIMPORT = false;
    ltRun(async () => {
      const bin = atob(b64), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return [{ name: name || 'Laptimer-Datei', bytes }];
    }, mode);
  };
})();
