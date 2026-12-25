/* KartLab – Zusatzfunktionen (v2.7)
   - Eingabeblatt: Werte direkt in der Kart-Skizze eintragen (Reifen, Spur, Übersetzung, Achse,
     seit v6 auch Distanzscheiben, Torsionsstab, Vermessung, Kette und Reifenzustand per Regler)
   - Kaltdruck-Rechner: lernt den Druckanstieg kalt -> warm aus den eigenen Sessions
   - Checkliste vor dem Start (je Session abhakbar, Punkte frei bearbeitbar)
   - Lautstärketasten als Rundentaste auf dem Stoppuhr-Screen (nur Android-App)
   - Sonnenmodus: helles Farbschema für direkte Sonne
   - "Als Erfahrung ins Wiki": Setup und Fazit einer Session als Wiki-Notiz
   Wird nach app.js geladen und nutzt dessen globale Helfer ($, $$, el, toast, CUR, ...). */

/* ---------- Hilfen ---------- */
const WHEELS = ['fl', 'fr', 'rl', 'rr'];
const WHEEL_NAME = { fl: 'vorne links', fr: 'vorne rechts', rl: 'hinten links', rr: 'hinten rechts' };
const WHEEL_SHORT = { fl: 'VL', fr: 'VR', rl: 'HL', rr: 'HR' };
function fieldDef(key) {
  const base = key.split('.')[0];
  for (const g of SETUP_GROUPS) for (const f of g.fields) if (f.k === base) return f;
  return null;
}
function formInput(key) { return document.querySelector('#setupGroups [data-key="' + key + '"]'); }
// schreibt in das normale Formularfeld, damit Speichern, Autosave und Anzeigen wie gewohnt laufen
function setFormVal(key, v) {
  const i = formInput(key); if (!i) return;
  i.value = v;
  i.dispatchEvent(new Event('input', { bubbles: true }));
}
// Rückgängig nur, solange dieselbe Session offen ist (sonst landen Werte in der falschen Session)
function sameSession(fn) {
  const sid = CUR ? CUR.id : null;
  return () => {
    if (!CUR || CUR.id !== sid) { toast('Nicht mehr möglich – inzwischen ist eine andere Session offen'); return; }
    fn();
  };
}
// Zahleneingabe pruefen: leer oder eine Zahl mit Punkt oder Komma
const NUM_RE = /^-?\d+(?:[.,]\d+)?$/;
const NUM_PART = /^-?\d*[.,]?\d*$/;     // Zwischenstand beim Tippen ("0," / "-") ist kein Fehler
const deNum = (v, dec) => (v === null || v === undefined || isNaN(v)) ? '–' : v.toFixed(dec).replace('.', ',');
const stepDec = s => { const p = String(s || '1').split('.'); return p[1] ? p[1].length : 0; };

/* ---------- Eingabeblatt (Bottom-Sheet) ---------- */
let SHEET = null;
function closeSheet() {
  if (!SHEET) return;
  const cb = SHEET._onclose;               // Dialoge erfahren so, dass ohne Auswahl geschlossen wurde
  const back = SHEET._from;                // Fokus zurück auf den auslösenden Knopf (z. B. ⋯)
  SHEET.remove(); SHEET = null;
  document.body.classList.remove('noscroll');
  if (cb) cb();
  if (!SHEET && back && back.isConnected && back.focus) back.focus({ preventScroll: true });
}
/* rows: [[key, Beschriftung], ...]; foot: Liste von Knöpfen; extra: zusätzlicher Knoten */
function openSheet(title, sub, rows, foot, extra) {
  const from = SHEET ? SHEET._from : document.activeElement;
  closeSheet();
  const wrap = el('div', 'sheet'); wrap.dataset.nodirty = '1';   // Blatt-Eingaben laufen über setFormVal
  const bg = el('div', 'shbg'); bg.onclick = closeSheet; wrap.appendChild(bg);
  const p = el('div', 'shpanel'); p.setAttribute('role', 'dialog'); p.setAttribute('aria-modal', 'true');
  p.setAttribute('aria-label', title);
  const hd = el('div', 'shhead');
  hd.appendChild(el('b', null, title));
  if (sub) hd.appendChild(el('small', null, sub));
  p.appendChild(hd);
  const body = el('div', 'shbody');
  (rows || []).forEach(([k, lab]) => body.appendChild(sheetRow(k, lab)));
  if (extra) body.appendChild(extra);
  p.appendChild(body);
  const ft = el('div', 'shfoot');
  (foot && foot.length ? foot : [sheetBtn('Fertig', 'primary', closeSheet)]).forEach(b => ft.appendChild(b));
  p.appendChild(ft);
  wrap.appendChild(p);
  document.body.appendChild(wrap);
  document.body.classList.add('noscroll');
  SHEET = wrap;
  wrap._from = from;
  p.tabIndex = -1; p.focus({ preventScroll: true });
  // Tab bleibt im Blatt (aria-modal)
  p.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const f = Array.from(p.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter(n => !n.disabled && n.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === p)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  wrap.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
  return wrap;
}
function sheetBtn(txt, cls, fn) { const b = el('button', 'btn ' + (cls || ''), txt); b.onclick = fn; return b; }

/* ---------- Eigene Dialoge statt confirm/prompt/alert (seit v2.7.2) ----------
   Graue System-Dialoge wirken wie Fehlermeldungen, sind auf Android klein und
   folgen nicht dem Sonnenmodus. Alle Dialoge liefern ein Promise; Wegtippen,
   Escape und die Zurück-Taste zählen als Abbrechen. */
function dlgDone(res) { let done = false; return v => { if (!done) { done = true; res(v); } }; }
// Ja/Nein. opt: { danger, cancel, sub }  ->  true/false
function askSheet(title, text, okLabel, opt) {
  opt = opt || {};
  return new Promise(res => {
    const fin = dlgDone(res);
    const w = openSheet(title, opt.sub || null, [], [
      sheetBtn(opt.cancel || 'Abbrechen', 'ghost', () => { fin(false); closeSheet(); }),
      sheetBtn(okLabel, opt.danger ? 'dangerfill' : 'primary', () => { fin(true); closeSheet(); })
    ], text ? el('p', 'shtext', text) : null);
    const tx = w.querySelector('.shtext');
    if (tx) { tx.id = 'sh_desc'; w.querySelector('.shpanel').setAttribute('aria-describedby', 'sh_desc'); }
    w._onclose = () => fin(false);
  });
}
// Hinweis mit Liste, nur "Fertig"
function infoSheet(title, lines, note) {
  const box = el('div');
  if (lines && lines.length) { const ul = el('ul', 'shlist'); lines.forEach(l => ul.appendChild(el('li', null, l))); box.appendChild(ul); }
  if (note) box.appendChild(el('p', 'shtext', note));
  openSheet(title, null, [], [sheetBtn('Fertig', 'primary', closeSheet)], box);
}
// Texteingabe  ->  Text oder null
function textSheet(title, label, value, okLabel) {
  return new Promise(res => {
    const fin = dlgDone(res);
    const lab = el('label', null, label);
    const inp = document.createElement('input'); inp.type = 'text'; inp.value = value || '';
    lab.appendChild(inp);
    const ok = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } fin(v); closeSheet(); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
    const w = openSheet(title, null, [], [
      sheetBtn('Abbrechen', 'ghost', () => { fin(null); closeSheet(); }),
      sheetBtn(okLabel || 'OK', 'primary', ok)
    ], lab);
    w._onclose = () => fin(null);
    setTimeout(() => { inp.focus(); inp.select(); }, 50);
  });
}
// Auswahl aus einer Liste: items [{ label, sub, danger, primary }]  ->  Index oder null; cancel: Text des Abbruchknopfs
function pickSheet(title, sub, items, cancel) {
  return new Promise(res => {
    const fin = dlgDone(res);
    const box = el('div', 'shpicks');
    items.forEach((it, i) => {
      const b = el('button', 'shpick' + (it.danger ? ' danger' : '') + (it.primary ? ' primary' : ''));
      b.type = 'button';
      b.appendChild(el('b', null, it.label));
      if (it.sub) b.appendChild(el('small', null, it.sub));
      b.onclick = () => { fin(i); closeSheet(); };
      box.appendChild(b);
    });
    const w = openSheet(title, sub, [], [sheetBtn(cancel || 'Abbrechen', 'ghost', () => { fin(null); closeSheet(); })], box);
    w._onclose = () => fin(null);
  });
}
function sheetRow(key, label) {
  const f = fieldDef(key) || { type: 'text', label: key };
  const src = formInput(key);
  const row = el('div', 'shrow');
  // Beschriftung als div, nicht als <label>: ein <label> um die Stepper-Knöpfe würde einen Tipp
  // auf den Text an den „−“-Knopf weiterreichen und den Wert still verringern.
  const labTxt = (label || f.label) + (f.unit ? ' [' + f.unit + ']' : '');
  const lab = el('div', 'shlab', labTxt);
  row.appendChild(lab);
  let inp;
  if (f.type === 'select') {
    inp = document.createElement('select');
    inp.appendChild(new Option('–', ''));
    f.opts.forEach(o => inp.appendChild(new Option(o, o)));
    inp.value = src ? src.value : '';
    inp.onchange = () => setFormVal(key, inp.value);
    inp.setAttribute('aria-label', labTxt);
    lab.appendChild(inp);
    return row;
  }
  const isNum = f.type === 'num' || f.type === 'quad';
  inp = document.createElement('input');
  inp.type = 'text';
  if (isNum) inp.inputMode = 'decimal';
  if (f.ph) inp.placeholder = f.ph;
  inp.value = src ? (isNum ? String(src.value).replace('.', ',') : src.value) : '';
  inp.dataset.key = key;
  inp.setAttribute('aria-label', labTxt);
  // Grenze des Reglements wie im Formular (fieldLimit in app.js), folgt dem Tippen; nur Hinweis, sperrt nichts
  const lim = LIMIT_KEYS.includes(key) ? el('small', 'lim') : null;
  const paintLim = () => {
    if (!lim || !CUR) return;
    const r = fieldLimit(CUR.setup, key, CUR.date, inp.value), out = !!r && r.out;
    lim.hidden = !r; lim.textContent = r ? r.text : '';
    lim.classList.toggle('out', out); inp.classList.toggle('out', out);
  };
  if (lim) { lim.id = 'shlim_' + key; inp.setAttribute('aria-describedby', lim.id); paintLim(); }
  const err = el('div', 'sherr hidden', 'Bitte nur eine Zahl eingeben, z. B. 0,62');
  inp.oninput = () => {
    if (!isNum) { setFormVal(key, inp.value); return; }
    const t = inp.value.trim();
    const ok = t === '' || NUM_RE.test(t), part = NUM_PART.test(t);
    inp.classList.toggle('bad', !part); err.classList.toggle('hidden', part);
    if (ok) setFormVal(key, t.replace(',', '.'));
    paintLim();
  };
  // beim Verlassen: unvollständige Zahl jetzt als Fehler zeigen
  inp.onblur = () => { if (isNum) { const t = inp.value.trim(); const ok = t === '' || NUM_RE.test(t); inp.classList.toggle('bad', !ok); err.classList.toggle('hidden', ok); } };
  if (!isNum) { lab.appendChild(inp); return row; }
  // Zahlenfeld mit -/+ (Handschuhe): Schrittweite aus dem Schema
  const st = parseFloat(f.step) || 1, dec = stepDec(f.step);
  const box = el('div', 'stepper');
  const bump = d => {
    let v = num(inp.value.replace(',', '.'));
    if (v === null) v = neighbourVal(key);
    if (v === null) { inp.focus(); return; }
    v = Math.round((v + d * st) * 1e6) / 1e6;
    inp.value = v.toFixed(dec).replace('.', ',');
    inp.oninput();
  };
  const m = el('button', 'stp', '−'); m.type = 'button'; m.setAttribute('aria-label', 'weniger'); m.onclick = () => bump(-1);
  const pl = el('button', 'stp', '+'); pl.type = 'button'; pl.setAttribute('aria-label', 'mehr'); pl.onclick = () => bump(1);
  box.appendChild(m); box.appendChild(inp); box.appendChild(pl);
  lab.appendChild(box);
  if (lim) lab.appendChild(lim);
  row.appendChild(err);
  return row;
}
// leeres Rad: Startwert vom Nachbarrad desselben Feldes übernehmen (statt einen Wert zu erfinden)
function neighbourVal(key) {
  const p = key.split('.'); if (p.length < 2) return null;
  for (const w of WHEELS) {
    const v = num(getVal(CUR.setup, p[0] + '.' + w));
    if (v !== null) return v;
  }
  return null;
}

/* Aus einem Eingabeblatt zu einem Bereich der Session springen (Sniper-Bild, Kaltdruck-Rechner):
   Blatt zu, Gruppe auf, hinscrollen. Ist die Gruppe durch „Meine Felder“ ausgeblendet, alle zeigen. */
function goToGroup(id, sel) {
  closeSheet();
  const d = $('#grp_' + id); if (!d) return;
  if (d.classList.contains('hidden') && typeof RELONLY !== 'undefined') { RELONLY = false; applyRelFilter(); }
  d.open = true;
  const t = (sel && d.querySelector(sel)) || d;
  setTimeout(() => t.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
}
/* Reifen: Rad für Rad, mit "Weiter" zum nächsten Rad */
function openWheel(k) {
  if (!CUR) return;
  const i = WHEELS.indexOf(k), nx = WHEELS[i + 1];
  const box = el('div');
  const extra = el('div', 'btnrow');
  box.appendChild(extra);
  // Hinweis auf den Kaltdruck-Rechner (Steffen 22.12.2026), direkt antippbar
  const pc = el('button', 'shlink');
  pc.type = 'button';
  pc.appendChild(el('b', null, 'Kaltdruck-Rechner ›'));
  pc.appendChild(el('small', null, Object.keys(pressureRise()).length
    ? 'Zieldruck warm eingeben, der Rechner schlägt den Kaltdruck je Rad vor.'
    : 'Lernt aus deinen Sessions mit Kalt- und Warmdruck und schlägt dann den Kaltdruck vor.'));
  pc.onclick = () => goToGroup('reifen', '.pcalc');
  box.appendChild(pc);
  extra.appendChild(sheetBtn('Kaltdruck auf alle 4 Räder', 'ghost', () => {
    const v = getVal(CUR.setup, 'p_cold.' + k);
    if (v === '') { toast('Erst den Kaltdruck für dieses Rad eintragen'); return; }
    const old = {}; WHEELS.forEach(w => { old[w] = getVal(CUR.setup, 'p_cold.' + w); });
    WHEELS.forEach(w => setFormVal('p_cold.' + w, v));
    toast('Kaltdruck ' + String(v).replace('.', ',') + ' bar auf alle Räder', { label: 'Rückgängig',
      fn: sameSession(() => { WHEELS.forEach(w => setFormVal('p_cold.' + w, old[w])); toast('Vorherige Werte zurück'); }) });
  }));
  const foot = nx
    ? [sheetBtn('Fertig', 'ghost', closeSheet), sheetBtn('Nächstes Rad ›', 'primary', () => openWheel(nx))]
    : [sheetBtn('Fertig', 'primary', closeSheet)];
  openSheet('Reifen ' + WHEEL_NAME[k], (i + 1) + ' von 4',
    [['p_cold.' + k, 'Druck kalt'], ['p_hot.' + k, 'Druck warm'], ['t_tyre.' + k, 'Temperatur']], foot, box);
}
function openTrackSheet(which) {
  openSheet(which === 'front' ? 'Spurweite vorne' : 'Spurweite hinten', 'außen bis außen gemessen',
    [[which === 'front' ? 'track_front' : 'track_rear', 'Spurweite']]);
}
function openGearSheet() {
  const out = el('div', 'density');
  const paint = () => {
    const f = num(getVal(CUR.setup, 'sprocket_f')), r = num(getVal(CUR.setup, 'sprocket_r'));
    out.textContent = (f && r) ? 'Übersetzung ' + deNum(r / f, 2) + ' : 1' : 'Übersetzung: Ritzel und Kettenrad eintragen';
  };
  paint();
  const s = openSheet('Übersetzung', 'Zähne Ritzel und Kettenrad',
    [['sprocket_f', 'Ritzel (Motor)'], ['sprocket_r', 'Kettenrad (Achse)']], null, out);
  s.addEventListener('input', paint); s.addEventListener('click', () => setTimeout(paint, 0));
}
function openAxleSheet() {
  openSheet('Hinterachse', null, [['axle_type', 'Achse (Typ / Härte)'], ['bearing3', '3. Lager (mittleres)']]);
}
/* v6-Skizze: Eingabeblätter für die neuen Felder */
function openSpacerSheet() {
  openSheet('Distanzscheiben vorne innen', 'ein Wert, gilt für beide Seiten', [['spacer_f_in', 'Distanzscheiben innen (je Seite)']]);
}
function openTorsionSheet() {
  openSheet('Torsionsstab vorne', null, [['tor_front', 'Torsionsstab vorne']]);
}
// Motordaten aus der Skizze (Steffen 22.12.2026): dieselben Felder wie im Bereich Motor / Vergaser
function openMotorSheet() {
  const go = el('button', 'shlink'); go.type = 'button';
  go.appendChild(el('b', null, 'Alle Motorwerte ›'));
  go.appendChild(el('small', null, 'Nadel, Leerlaufdüse, Zündkerze und mehr im Bereich Motor / Vergaser'));
  go.onclick = () => goToGroup('motor');
  openSheet('Vergaser', null, [['main_jet', 'Hauptdüse'], ['needle_clip', 'Nadelposition (Clip von oben)']], null, go);
}
function openChainSheet() {
  openSheet('Kette', null, [['chain', 'Kettentyp'], ['chain_len', 'Kettenlänge']]);
}
function openSniperSheet() {
  // Weg zum Sniper-Bild (Steffen 22.12.2026): dort messen und mit einem Tipp in die Felder übertragen
  const box = el('div');
  const ap = $('#sn_apply');
  if (ap && CUR && CUR.sniper && CUR.sniper.point) {
    const b = el('button', 'shlink'); b.type = 'button';
    b.appendChild(el('b', null, 'Messung aus dem Sniper-Bild übernehmen'));
    b.appendChild(el('small', null, 'trägt Sturz und Spur aus dem gesetzten Laserpunkt ein'));
    b.onclick = () => { ap.click(); };
    box.appendChild(b);
  }
  const go = el('button', 'shlink'); go.type = 'button';
  go.appendChild(el('b', null, 'Zum Sniper-Bild ›'));
  go.appendChild(el('small', null, 'Laserpunkt auf dem Raster setzen, dann „Werte in die Felder übernehmen“'));
  go.onclick = () => goToGroup('sniper', '#sn_wrap');
  box.appendChild(go);
  openSheet('Vermessung (Sniper)', 'Sturz, Spur und Nachlauf je Seite',
    [['sn_camber_l', 'Sturz links'], ['sn_camber_r', 'Sturz rechts'], ['sn_toe_l', 'Spur links'], ['sn_toe_r', 'Spur rechts'],
     ['sn_toe_sum', 'Spur gesamt'], ['sn_caster_l', 'Nachlauf links'], ['sn_caster_r', 'Nachlauf rechts']], null, box);
}
/* Reifenzustand per Schieberegler: rastet in den 5 Stufen des Feldes ein (links abgefahren,
   rechts neu). Schreibt erst, wenn der Regler bewegt wird – ein leerer Wert bleibt leer. */
function openTyreStateSheet() {
  if (!CUR) return;
  const box = el('div', 'tyrebox');
  const head = el('div', 'tyrehead'), val = el('b', 'tyreval'), bars = el('span', 'tyrebars');
  head.appendChild(val); head.appendChild(bars); box.appendChild(head);
  const rng = document.createElement('input');
  rng.type = 'range'; rng.min = '0'; rng.max = '4'; rng.step = '1'; rng.className = 'tyrerng';
  rng.setAttribute('aria-label', 'Reifenzustand');
  const cur = TYRE_ST.indexOf(getVal(CUR.setup, 'tyre_new'));
  rng.value = String(cur >= 0 ? cur : 2);
  const paint = set => {
    const i = TYRE_ST.indexOf(getVal(CUR.setup, 'tyre_new'));
    val.textContent = i >= 0 ? TYRE_ST[i] : 'noch nicht eingetragen';
    rng.setAttribute('aria-valuetext', i >= 0 ? TYRE_ST[i] : 'leer');
    rng.classList.toggle('empty', i < 0);          // leer: Knopf blass, noch nichts gewählt
    bars.innerHTML = '';
    for (let k = 0; k < 5; k++) bars.appendChild(el('i', 'kamp' + (k <= i ? (i >= 3 ? ' a3' : i === 2 ? ' a2' : ' a1') : '')));
  };
  const pick = i => { rng.value = String(i); setFormVal('tyre_new', TYRE_ST[i]); paint(); };
  rng.oninput = () => pick(+rng.value);
  box.appendChild(rng);
  const ticks = el('div', 'tyreticks');
  TYRE_ST.forEach((t, i) => {
    const b = el('button', 'tyretick', i === 0 ? 'abgefahren' : i === 4 ? 'neu' : '●');
    b.type = 'button'; b.setAttribute('aria-label', t); b.onclick = () => pick(i);
    ticks.appendChild(b);
  });
  box.appendChild(ticks);
  paint();
  openSheet('Reifenzustand', 'gilt für den ganzen Satz', [], [
    sheetBtn('Leeren', 'ghost', () => { setFormVal('tyre_new', ''); paint(); }),
    sheetBtn('Fertig', 'primary', closeSheet)
  ], box);
}

/* ---------- Kaltdruck-Rechner ----------
   Je Rad: mittlerer Anstieg (warm - kalt) aus bis zu 10 gespeicherten Sessions,
   bevorzugt von derselben Strecke (ab 2 Werten). Nur eigene Daten, nichts vorbelegt. */
let PTARGET = '';
function pressureRise() {
  const res = {};
  WHEELS.forEach(w => {
    const same = [], all = [];
    SESSIONS.forEach(s => {
      if (CUR && s.id === CUR.id) return;
      const c = num(getVal(s.setup || {}, 'p_cold.' + w)), h = num(getVal(s.setup || {}, 'p_hot.' + w));
      if (c === null || h === null || h < c) return;
      all.push(h - c);
      if (CUR && s.trackId === CUR.trackId) same.push(h - c);
    });
    const use = same.length >= 2 ? same.slice(0, 10) : all.slice(0, 10);
    if (use.length >= 2) res[w] = { rise: use.reduce((a, b) => a + b, 0) / use.length, n: use.length, track: same.length >= 2 };
  });
  return res;
}
function renderPCalc() {
  const h = $('#setupGroups .pcalc'); if (!h || !CUR) return;
  h.innerHTML = '';
  h.appendChild(el('div', 'pchead', 'Kaltdruck-Rechner'));
  const r = pressureRise();
  if (!Object.keys(r).length) {
    h.appendChild(el('div', 'hint', 'Lernt aus deinen Sessions. Sobald zwei gespeicherte Sessions Kalt- und Warmdruck haben, schlägt die App hier den Kaltdruck für deinen Zieldruck vor.'));
    return;
  }
  const lab = el('label', null, 'Zieldruck warm [bar]');
  const inp = document.createElement('input'); inp.type = 'text'; inp.inputMode = 'decimal'; inp.placeholder = 'z. B. 0,80';
  inp.value = PTARGET.replace('.', ',');
  lab.appendChild(inp); h.appendChild(lab);
  const grid = el('div', 'pcgrid'); h.appendChild(grid);
  const info = el('div', 'hint'); h.appendChild(info);
  const take = el('button', 'btn', 'Als Kaltdruck übernehmen'); take.disabled = true;
  const row = el('div', 'btnrow'); row.appendChild(take); h.appendChild(row);
  let sugg = {};
  const paint = () => {
    const t = num(inp.value.replace(',', '.'));
    grid.innerHTML = ''; sugg = {};
    WHEELS.forEach(w => {
      const c = el('div', 'pccell');
      c.appendChild(el('small', null, WHEEL_SHORT[w]));
      let v = (t !== null && r[w]) ? Math.round((t - r[w].rise) * 100) / 100 : null;
      if (v !== null && v <= 0) v = null;            // Zieldruck kleiner als der Anstieg: kein Vorschlag
      if (v !== null) sugg[w] = v;
      c.appendChild(el('b', null, v !== null ? deNum(v, 2) : '–'));
      grid.appendChild(c);
    });
    const rw = WHEELS.filter(w => r[w]);
    const riseTxt = rw.map(w => WHEEL_SHORT[w] + ' +' + deNum(r[w].rise, 2)).join(' · ');
    const ns = rw.map(w => r[w].n), nMin = Math.min.apply(null, ns), nMax = Math.max.apply(null, ns);
    const tr = rw.filter(w => r[w].track).length;
    const src = tr === rw.length ? ' auf dieser Strecke' : (tr ? ' (teils dieser Strecke, teils allen Strecken)' : ' (alle Strecken)');
    const low = t !== null && rw.some(w => !sugg[w]);
    info.textContent = (low ? 'Zieldruck ist kleiner als der Anstieg – bitte prüfen. ' : '')
      + 'Anstieg kalt → warm: ' + riseTxt + ' bar, Mittel aus ' + (nMin === nMax ? nMin : nMin + '–' + nMax) + ' Sessions' + src
      + '. Richtwert: Wetter und Bahntemperatur verändern den Anstieg.';
    take.disabled = !Object.keys(sugg).length;
  };
  inp.oninput = () => { PTARGET = inp.value.replace(',', '.').trim(); DB.put('meta', { k: 'ptarget', v: PTARGET }); paint(); };
  take.onclick = () => {
    const old = {}; WHEELS.forEach(w => { old[w] = getVal(CUR.setup, 'p_cold.' + w); });
    Object.keys(sugg).forEach(w => setFormVal('p_cold.' + w, sugg[w].toFixed(2)));
    toast('Kaltdruck eingetragen', { label: 'Rückgängig',
      fn: sameSession(() => { WHEELS.forEach(w => setFormVal('p_cold.' + w, old[w])); toast('Vorherige Werte zurück'); }) });
  };
  paint();
}
// Strecke gewechselt: Anstieg ggf. von der neuen Strecke nehmen
$('#s_track').addEventListener('input', () => renderPCalc());

/* ---------- Checkliste vor dem Start ----------
   Punkte gelten für alle Sessions (meta 'checklist'), die Haken je Session (CUR.check). */
const CHECK_DEFAULT = ['Reifendruck kalt geprüft', 'Radmuttern und Achsschrauben fest', 'Kette gespannt und geschmiert',
  'Bremse geprüft', 'Tank gefüllt', 'Transponder montiert und geladen', 'Helm, Handschuhe, Rippenschutz'];
let CHECK_ITEMS = CHECK_DEFAULT.slice();
// nur Texte, getrimmt, ohne Dubletten, hoechstens 50 Punkte a 120 Zeichen
function cleanChecklist(v) {
  if (!Array.isArray(v)) return null;
  const out = Array.from(new Set(v.filter(x => typeof x === 'string').map(x => x.trim().slice(0, 120)).filter(Boolean))).slice(0, 50);
  return out.length ? out : null;
}
function renderChecklist() {
  const h = $('#ck_list'); if (!h || !CUR) return;
  h.innerHTML = '';
  const done = new Set(CUR.check || []);
  CHECK_ITEMS.forEach(t => {
    const l = el('label', 'chk ckitem');
    const c = document.createElement('input'); c.type = 'checkbox'; c.checked = done.has(t);
    c.onchange = () => {
      const s = new Set(CUR.check || []);
      if (c.checked) s.add(t); else s.delete(t);
      CUR.check = CHECK_ITEMS.filter(x => s.has(x));
      l.classList.toggle('done', c.checked);
      ckSummary();
      if (c.checked && CUR.check.length === CHECK_ITEMS.length) toast('Alles erledigt – gute Fahrt!');
    };
    l.appendChild(c); l.appendChild(document.createTextNode(' ' + t));
    l.classList.toggle('done', c.checked);
    h.appendChild(l);
  });
  ckSummary();
}
function ckSummary() {
  const e = $('#ck_sum'); if (!e || !CUR) return;
  const n = (CUR.check || []).filter(x => CHECK_ITEMS.indexOf(x) >= 0).length;
  e.textContent = n === CHECK_ITEMS.length && n ? 'alles erledigt' : n + ' von ' + CHECK_ITEMS.length;
}
$('#ck_reset').onclick = () => {
  if (!CUR) return;
  const old = (CUR.check || []).slice();
  CUR.check = []; markDirty(); renderChecklist();
  toast('Haken entfernt', { label: 'Rückgängig', fn: sameSession(() => { CUR.check = old; markDirty(); renderChecklist(); }) });
};
$('#ck_edit').onclick = () => {
  const ta = document.createElement('textarea'); ta.rows = 9; ta.value = CHECK_ITEMS.join('\n');
  const lab = el('label', null, 'Ein Punkt pro Zeile'); lab.appendChild(ta);
  openSheet('Checkliste bearbeiten', 'gilt für alle Sessions', [], [
    sheetBtn('Abbrechen', 'ghost', closeSheet),
    sheetBtn('Speichern', 'primary', async () => {
      const items = ta.value.split('\n').map(x => x.trim()).filter(Boolean);
      CHECK_ITEMS = cleanChecklist(items) || CHECK_DEFAULT.slice();
      await DB.put('meta', { k: 'checklist', v: CHECK_ITEMS });
      closeSheet(); renderChecklist(); toast('Checkliste gespeichert');
    })], lab);
};

/* ---------- Lautstärketasten als Rundentaste ----------
   Nur in der Android-App (Bridge captureVolume). Aktiv, solange der Stoppuhr-Screen
   offen ist und die Uhr läuft: lauter = Fahrer 1, leiser = Fahrer 2 (sonst Fahrer 1). */
let VOLKEY = true, VOLHINT = false;
const HAS_VOL = !!(window.Android && typeof Android.captureVolume === 'function');
function volSync() {
  if (!HAS_VOL) return;
  const on = VOLKEY && !$('#view-watch').classList.contains('hidden') && sw.run;
  try { Android.captureVolume(on); } catch (e) { /* Bridge fehlt */ }
  // einmaliger Hinweis beim ersten Mal, damit niemand von Runden aus der Tasche ueberrascht wird
  if (on && !VOLHINT) {
    VOLHINT = true; DB.put('meta', { k: 'volkey_hint', v: true });
    toast('Lautstärketasten nehmen jetzt Runden: lauter = Fahrer 1, leiser = Fahrer 2', { label: 'Ausschalten',
      fn: () => { VOLKEY = false; const c = $('#wa_vol'); if (c) c.checked = false; volSync(); DB.put('meta', { k: 'volkey', v: false }); toast('Lautstärketasten wieder normal'); } });
  }
}
window.__volKey = dir => {
  if ($('#view-watch').classList.contains('hidden') || !sw.run) return false;
  const i = dir === 'down' && drivers().length >= 2 ? 2 : 1;
  lapFor(i);
  // sichtbare Rueckmeldung auf der Fahrertaste (Haptik kommt nativ aus MainActivity)
  const b = document.querySelector('#wa_btns .wbtn.d' + i);
  if (b) { b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); }
  try { if (navigator.vibrate) navigator.vibrate(40); } catch (e) { /* ohne Vibration */ }
  return true;
};
(function volUi() {
  const r = $('#wa_volrow'); if (!r) return;
  r.classList.toggle('hidden', !HAS_VOL);
  $('#wa_vol').onchange = async e => {
    VOLKEY = e.target.checked; volSync();
    await DB.put('meta', { k: 'volkey', v: VOLKEY });
    toast(VOLKEY ? 'Lautstärketasten nehmen Runden' : 'Lautstärketasten wieder normal');
  };
})();

/* ---------- Sonnenmodus ----------
   Merkt sich die Wahl in localStorage, damit beim Start nichts aufblitzt. */
function applySun(on) {
  document.documentElement.classList.toggle('sun', on);
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = on ? '#eef2f7' : '#0b1a2c';
  const b = $('#sunBtn');
  if (b) { b.textContent = on ? '☾︎' : '☀︎'; b.setAttribute('aria-label', on ? 'Dunkles Design' : 'Sonnenmodus (hell)'); }
  const c = $('#x_sun'); if (c) c.checked = on;
}
function setSun(on) {
  try { localStorage.setItem('kl_sun', on ? '1' : '0'); } catch (e) { /* Speicher voll/gesperrt */ }
  applySun(on);
  toast(on ? 'Sonnenmodus an' : 'Dunkles Design');
}
applySun((() => { try { return localStorage.getItem('kl_sun') === '1'; } catch (e) { return false; } })());
$('#sunBtn').onclick = () => setSun(!document.documentElement.classList.contains('sun'));
$('#x_sun').onchange = e => setSun(e.target.checked);

/* ---------- Als Erfahrung ins Wiki ---------- */
function setupLines(s) {
  const out = [];
  SETUP_GROUPS.forEach(g => {
    if (g.sniper) return;
    const lines = [];
    g.fields.forEach(f => {
      if (f.type === 'quad') {
        const v = WHEELS.map(w => getVal(s.setup || {}, f.k + '.' + w));
        if (v.every(x => x === '')) return;
        lines.push('- ' + f.label + ': ' + WHEELS.map((w, i) => WHEEL_SHORT[w] + ' ' + (v[i] === '' ? '–' : String(v[i]).replace('.', ','))).join(' · ') + (f.unit ? ' ' + f.unit : ''));
        return;
      }
      const v = getVal(s.setup || {}, f.k);
      if (v === '' || v === null || v === undefined) return;
      lines.push('- ' + f.label + ': ' + String(v).replace(/\n+/g, ' ') + (f.unit && f.type === 'num' ? ' ' + f.unit : ''));
    });
    if (g.id === 'motor') {
      const f = num(getVal(s.setup || {}, 'sprocket_f')), r = num(getVal(s.setup || {}, 'sprocket_r'));
      if (f && r) lines.push('- Übersetzung ' + deNum(r / f, 2) + ' : 1');
    }
    if (lines.length) { out.push('## ' + g.title); lines.forEach(l => out.push(l)); out.push(''); }
  });
  return out;
}
$('#s_wiki').onclick = async () => {
  if (!CUR) return;
  await autosave(true);                       // Session-Stand sichern, bevor wir die Ansicht wechseln
  const tn = trackName(CUR.trackId), b = bestOf(CUR), w = CUR.weather || {};
  const body = ['# Ergebnis'];
  // bewusst ohne Fahrernamen: das Wiki wird exportiert und weitergegeben, Fahrer sind oft minderjaehrig
  body.push('- Session: ' + (CUR.type || '–') + ' am ' + deDate(CUR.date));
  if (b !== null) body.push('- Bestzeit ' + fmtLap(b).replace('.', ',') + ' aus ' + CUR.laps.length + ' Runden');
  const wx = [];
  if (num(w.air_temp) !== null) wx.push('Luft ' + String(w.air_temp).replace('.', ',') + ' °C');
  if (num(w.track_temp) !== null) wx.push('Bahn ' + String(w.track_temp).replace('.', ',') + ' °C');
  if (wx.length) body.push('- ' + wx.join(' · '));
  body.push('');
  setupLines(CUR).forEach(l => body.push(l));
  if (CUR.feedback) { body.push('# Fahrerfeedback'); body.push(CUR.feedback.trim()); body.push(''); }
  if (CUR.next) { body.push('# Für nächstes Mal'); body.push(CUR.next.trim()); body.push(''); }
  body.push('# Was hat funktioniert');
  body.push('- ');
  goView('tune'); switchTune('c'); openWiki(null);
  $('#wk_title').value = 'Erfahrung ' + tn + ' ' + deDate(CUR.date);
  $('#wk_tags').value = [tn, 'Erfahrung', CUR.type].filter(Boolean).join(', ');
  $('#wk_body').value = body.join('\n');
  toast('Entwurf angelegt – ergänze, was funktioniert hat, und speichere');
};

/* ---------- Zurück-Taste: offenes Blatt zuerst schließen ---------- */
const __backBase = window.__androidBack;
window.__androidBack = () => { if (SHEET) { closeSheet(); return true; } return __backBase(); };

/* ---------- Einstellungen laden und zentrale Anzeige ---------- */
async function loadExtras() {
  const ck = await DB.get('meta', 'checklist'); const cl = ck ? cleanChecklist(ck.v) : null; if (cl) CHECK_ITEMS = cl;
  const vk = await DB.get('meta', 'volkey'); VOLKEY = vk ? vk.v !== false : true;
  const vh = await DB.get('meta', 'volkey_hint'); VOLHINT = !!(vh && vh.v);
  const pt = await DB.get('meta', 'ptarget'); PTARGET = pt && pt.v ? String(pt.v) : '';
  const c = $('#wa_vol'); if (c) c.checked = VOLKEY;
}
// wird von fillForm() aufgerufen
function renderExtras() { renderPCalc(); renderChecklist(); }
loadExtras().then(() => { if (CUR) renderExtras(); });
