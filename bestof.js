/* bestof.js – „Best of“ je Strecke (seit v2.16)
   Zeigt in der Streckenansicht, mit welchem Setup die schnellste Runde gefahren wurde,
   getrennt nach trocken und nass. Wird bei jedem Öffnen der Strecke frisch aus den
   gespeicherten Sessions berechnet – es wird nichts zusätzlich gespeichert, also auch
   keine Migration nötig. Neue Bestzeit = neues Best of, automatisch.

   Zuordnung trocken/nass über das Wetterfeld „Streckenzustand“ (weather.condition):
     trocken                               -> Trocken
     abtrocknend, feucht, nass, stehendes Wasser -> Nass (alles, was kein reines Trocken ist)
     nicht erfasst -> Niederschlag > 0 mm ? Nass : Trocken (Hinweis „aus dem Niederschlag geschätzt“)
     weder Zustand noch Niederschlag -> Trocken mit Hinweis „als trocken gewertet“, in der CSV „unbekannt“
   Alle Ausgaben laufen über textContent (Werte können aus importierten Backups stammen). */
(function () {
  const WET = ['abtrocknend', 'feucht', 'nass', 'stehendes Wasser'];
  let DRV = null;          // gewählter Fahrer im Best of (null = automatisch)
  let SEL = 'dry';         // welche Kachel ist aufgeklappt

  /* Zustand einer Session: { k: 'dry'|'wet', guess: true, wenn nur aus dem Niederschlag geschlossen } */
  function condOf(s) {
    const w = s.weather || {};
    const c = String(w.condition || '').trim();
    if (c === 'trocken') return { k: 'dry', guess: false };
    if (WET.indexOf(c) >= 0) return { k: 'wet', guess: false };
    const r = parseFloat(String(w.rain === undefined || w.rain === null ? '' : w.rain).replace(',', '.'));
    if (isFinite(r)) return { k: r > 0 ? 'wet' : 'dry', guess: true };
    return { k: 'dry', guess: true, unknown: true };   // weder Zustand noch Niederschlag: als trocken gewertet
  }
  /* gültige Runden einer Session (nur positive, endliche Zahlen) */
  // plausible Runden (unter 30 s = Fehltipp, siehe okLapsOf in app.js)
  function lapsOf(s) { return typeof okLapsOf === 'function' ? okLapsOf(s) : (s.laps || []).filter(v => typeof v === 'number' && isFinite(v) && v > 0); }
  function bestLapOf(s) { const L = lapsOf(s); return L.length ? Math.min.apply(null, L) : null; }
  function sortKey(s) { return (s.date || '') + ' ' + (s.time || ''); }

  /* Kern (auch für den Rauchtest): bestes Ergebnis je Zustand für eine Strecke und optional einen Fahrer */
  function compute(trackId, driver, sessions) {
    const out = { dry: null, wet: null, n: { dry: 0, wet: 0 }, last: { dry: null, wet: null } };
    (sessions || []).forEach(s => {
      if (s.trackId !== trackId) return;
      if (driver && (s.driver || '') !== driver) return;
      const b = bestLapOf(s); if (b === null) return;
      const c = condOf(s);
      out.n[c.k]++;
      const cur = out[c.k];
      // bei Gleichstand gewinnt die frühere Session (wer zuerst da war)
      if (!cur || b < cur.lap || (b === cur.lap && sortKey(s) < sortKey(cur.s))) out[c.k] = { s, lap: b, guess: c.guess, unknown: !!c.unknown };
      const l = out.last[c.k];
      if (!l || sortKey(s) > sortKey(l.s)) out.last[c.k] = { s, lap: b };
    });
    return out;
  }
  function driversAt(trackId, sessions) {
    const set = new Set();
    (sessions || []).forEach(s => { if (s.trackId === trackId && lapsOf(s).length) set.add(s.driver || ''); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'de'));
  }

  // Anzeige mit deutschem Komma; „.91“ (ohne führende Null eingetippt) wird „0,91“
  const deDec = t => String(t).replace(/(\d)\.(\d)/g, '$1,$2').replace(/(^|[^\d,])\.(\d)/g, '$10,$2');

  /* Setup-Werte einer Session als Liste [{g: Gruppe, l: Bezeichnung, v: Wert}] – nur ausgefüllte */
  function setupRows(s) {
    const rows = [];
    const unit = f => f.unit ? ' ' + f.unit : '';
    SETUP_GROUPS.forEach(g => g.fields.forEach(f => {
      if (f.type === 'quad') {
        const parts = [['fl', 'VL'], ['fr', 'VR'], ['rl', 'HL'], ['rr', 'HR']]
          .map(p => [p[1], deDec(getVal(s.setup, f.k + '.' + p[0]))]).filter(p => p[1] !== '');
        if (parts.length) rows.push({ g: g.title, k: f.k, l: f.label + (f.unit ? ' (' + f.unit + ')' : ''), q: parts, v: parts.map(p => p[0] + ' ' + p[1]).join(' · ') + unit(f) });
      } else {
        const v = getVal(s.setup, f.k);
        if (v !== '' && v !== '-') rows.push({ g: g.title, k: f.k, l: f.label, v: deDec(v) + unit(f) });
      }
    }));
    return rows;
  }
  function weatherLine(s) {
    const w = s.weather || {}, p = [];
    if (w.air_temp !== undefined && w.air_temp !== '' && w.air_temp !== null) p.push('Luft ' + w.air_temp + ' °C');
    if (w.track_temp !== undefined && w.track_temp !== '' && w.track_temp !== null) p.push('Bahn ' + w.track_temp + ' °C');
    if (w.condition) p.push(w.condition);
    return deDec(p.join(' · '));
  }


  /* Neue Session mit dem Setup der Bestzeit anlegen (wie „Als neue Session kopieren“,
     aber ohne Wetter: das gilt für heute und wird neu abgerufen bzw. eingetragen). */
  function cloneForAdopt(s) {
    const c = JSON.parse(JSON.stringify(s));
    c.id = uid(); c.date = todayISO(); c.time = nowHM(); c.laps = []; c.feedback = ''; c.next = ''; c.check = [];
    c.weather = {}; c.photos = []; c.type = 'Training';
    // keine Messwerte der alten Session als heutige ausgeben (Drehzahl/km/h von Hand, Importdaten)
    delete c._saved; delete c.secLaps; delete c.source; delete c.importInfo; delete c.lt; delete c.perf;
    c.updatedAt = Date.now(); c.createdAt = Date.now();
    (c.rivals || []).forEach(r => { r.laps = []; delete r.secLaps; });
    (c.corners || []).forEach(x => { x.rate = 0; x.note = ''; });
    return c;
  }
  async function adopt(s) {
    const c = cloneForAdopt(s);
    await DB.put('sessions', c); await loadSessions();
    toast('Neue Session mit dem Best-of-Setup angelegt'); openSession(c.id);
  }

  /* Streckeneditor hat ungespeicherte Änderungen? (Schlüssel sortiert vergleichen) */
  function stable(o) {
    if (Array.isArray(o)) return '[' + o.map(stable).join(',') + ']';
    if (o && typeof o === 'object') return '{' + Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(o[k])).join(',') + '}';
    return JSON.stringify(o);
  }
  async function leaveOk() {
    if (typeof CURTRACK === 'undefined' || !CURTRACK) return true;
    const o = TRACKS.find(t => t.id === CURTRACK.id);
    if (!o) return true;
    if (stable(Object.assign({ sectors: [] }, o)) === stable(CURTRACK)) return true;
    return askSheet('Strecke nicht gespeichert', 'Deine Änderungen an dieser Strecke gehen verloren, wenn du jetzt wechselst.', 'Trotzdem wechseln');
  }
  function tile(kind, res, n, onTap) {
    const b = el('button', 'botile' + (SEL === kind ? ' on' : '') + (res ? '' : ' none'));
    b.type = 'button'; b.setAttribute('aria-pressed', SEL === kind ? 'true' : 'false');
    b.appendChild(el('span', 'bolab', kind === 'dry' ? '☀ Trocken' : '☂ Nass'));
    b.appendChild(el('span', 'botime', res ? deDec(fmtLap(res.lap)) : '–'));
    b.appendChild(el('span', 'bosub', res ? deDate(res.s.date) + ' · ' + n + (n === 1 ? ' Session' : ' Sessions') : 'noch keine Runde'));
    b.onclick = onTap;
    return b;
  }

  function render(trackId, fresh) {
    const host = document.getElementById('t_best'); if (!host) return;
    host.innerHTML = '';
    const sessions = (typeof SESSIONS !== 'undefined') ? SESSIONS : [];
    const onTrack = sessions.filter(s => s.trackId === trackId);
    // neue/leere Strecke ohne Sessions: Karte ganz weglassen (64 Standardstrecken bleiben ruhig)
    if (!trackId || !onTrack.length) { host.hidden = true; return; }
    host.hidden = false;
    const head = el('div', 'bohead');
    head.appendChild(el('h3', null, 'Best of'));
    host.appendChild(head);

    const drv = driversAt(trackId, sessions);
    if (!drv.length) {
      host.appendChild(el('div', 'hint', 'Noch keine Rundenzeit auf dieser Strecke. Sobald eine Session hier Runden hat, steht hier automatisch das Setup deiner schnellsten Runde – getrennt nach trocken und nass.'));
      return;
    }
    // Fahrer: mehrere Fahrer (z. B. Geschwister in verschiedenen Klassen) nie vermischen
    if (DRV === null || drv.indexOf(DRV) < 0) DRV = drv.indexOf(DRIVER) >= 0 ? DRIVER : drv[0];
    if (drv.length > 1) {
      const chips = el('div', 'chips'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Fahrer');
      drv.forEach(d => {
        const c = el('button', 'chip' + (d === DRV ? ' on' : ''), d || 'ohne Namen');
        c.type = 'button'; c.setAttribute('aria-pressed', d === DRV ? 'true' : 'false');
        c.onclick = () => { DRV = d; render(trackId, false); };
        chips.appendChild(c);
      });
      host.appendChild(chips);
    }
    const r = compute(trackId, drv.length > 1 ? DRV : null, sessions);
    if (fresh && !r[SEL]) SEL = r.dry ? 'dry' : 'wet';   // nur beim Öffnen; ein Tipp auf die leere Kachel zeigt den Leerzustand
    const tiles = el('div', 'botiles');
    tiles.appendChild(tile('dry', r.dry, r.n.dry, () => { SEL = 'dry'; render(trackId, false); }));
    tiles.appendChild(tile('wet', r.wet, r.n.wet, () => { SEL = 'wet'; render(trackId, false); }));
    host.appendChild(tiles);

    const res = r[SEL];
    const box = el('div', 'bodetail');
    if (!res) {
      box.appendChild(el('div', 'hint', SEL === 'wet'
        ? 'Noch keine Session im Nassen. Trag beim nächsten Regentraining den Streckenzustand ein – dann erscheint hier dein Nass-Setup.'
        : 'Noch keine Session im Trockenen.'));
      host.appendChild(box); return;
    }
    const s = res.s;
    const meta = [deDate(s.date) + (s.time ? ' ' + s.time : ''), s.type || 'Session', s.driver || ''].filter(Boolean).join(' · ');
    box.appendChild(el('div', 'bometa', meta));
    const wl = weatherLine(s);
    if (wl) box.appendChild(el('div', 'bometa', wl));
    if (res.guess) box.appendChild(el('div', 'hint', res.unknown
      ? 'Streckenzustand nicht eingetragen – als trocken gewertet. In der Session unter Wetter nachtragen.'
      : 'Streckenzustand nicht eingetragen – aus dem Niederschlag geschätzt.'));
    // Bonus: wie weit liegt die letzte Session unter gleichen Bedingungen weg?
    const last = r.last[SEL];
    if (last && last.s !== s) {
      const d = last.lap - res.lap;
      const dl = el('div', 'bodelta');
      dl.appendChild(el('span', null, 'Letzte Session ' + deDate(last.s.date) + ': ' + deDec(fmtLap(last.lap))));
      dl.appendChild(el('b', null, '+' + deDec(d.toFixed(3)) + ' s'));
      box.appendChild(dl);
    }

    // Setup: markierte Felder (Sterne) zuerst, Rest aufklappbar
    const rows = setupRows(s);
    const starred = (typeof RELEVANT !== 'undefined' && RELEVANT.size) ? rows.filter(x => RELEVANT.has(x.k)) : [];
    const kv = list => {
      const d = el('div', 'bokv');
      list.forEach(x => {
        const row = el('div', 'borow'); row.appendChild(el('span', null, x.l));
        if (x.q) {   // Reifenwerte je Rad als 2×2-Raster (VL VR / HL HR) – auf einen Blick lesbar
          const g = el('div', 'boquad');
          x.q.forEach(p => { const c = el('div'); c.appendChild(el('small', null, p[0])); c.appendChild(el('b', null, p[1])); g.appendChild(c); });
          row.appendChild(g);
        } else row.appendChild(el('b', null, x.v));
        d.appendChild(row);
      });
      return d;
    };
    if (!rows.length) box.appendChild(el('div', 'hint', 'In dieser Session sind keine Setup-Werte eingetragen.'));
    else {
      if (starred.length) box.appendChild(kv(starred));
      const rest = starred.length ? rows.filter(x => starred.indexOf(x) < 0) : rows;
      if (rest.length) {
        const det = el('details', 'bomore');
        if (!starred.length && rest.length <= 6) det.open = true;
        det.appendChild(el('summary', null, starred.length ? 'Alle weiteren Werte (' + rest.length + ')' : 'Setup-Werte (' + rest.length + ')'));
        let g = null; const wrap = el('div');
        rest.forEach(x => { if (x.g !== g) { g = x.g; wrap.appendChild(el('div', 'bogrp', g)); } wrap.appendChild(kv([x])); });
        det.appendChild(wrap); box.appendChild(det);
      }
    }
    // eine Hauptaktion in voller Breite, darunter die Nebenaktion zurückhaltend
    const a = el('button', 'btn boact', 'Neue Session mit diesem Setup');
    a.type = 'button'; a.onclick = async () => { if (await leaveOk()) adopt(s).catch(e => toast('Nicht angelegt: ' + (e && e.message || 'Fehler'))); };
    const o = el('button', 'btn ghost bosec', 'Bestzeit-Session öffnen');
    o.type = 'button'; o.onclick = async () => { if (await leaveOk()) openSession(s.id); };
    box.appendChild(a); box.appendChild(o);
    host.appendChild(box);
  }

  window.BestOf = { compute, condOf, setupRows, cloneForAdopt, lapsOf,
    render: id => render(id, true),                       // beim Öffnen der Strecke
    refresh: () => { if (CURTRACK) render(CURTRACK.id, false); } };   // Rückkehr aus einer Session
})();
