/* KartLab – Tune it. Log it. Lokale App,
   Daten: IndexedDB, offline zuerst. Optional (standardmäßig aus):
   Cloud-Sicherung und Online-Bestenliste in cloud.js. */

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };

let TRACKS = [], SESSIONS = [], CUR = null, CURTRACK = null, DRIVER = '';
// Standard-Sterne, solange der Nutzer keine eigene Auswahl gespeichert hat
// Stand: Entwickler-Backup vom 09.12.2026 (17 Felder)
const REL_DEFAULT = ['air_temp', 'p_cold', 'p_hot', 'spacer_f_in', 'track_rear', 'hub_rear', 'tor_front',
  'sn_camber_l', 'sn_camber_r', 'sn_toe_l', 'sn_toe_r', 'sn_toe_sum', 'main_jet', 'needle_clip', 'sprocket_f', 'sprocket_r', 'axle_type'];
let RELSAVED = false;
let RELEVANT = new Set(), RELONLY = false, RASTER = null, snipMode = false;
let GRID = Object.assign({}, SNIPER_GRID_DEFAULT);

/* ---------- Helpers ---------- */
/* Kurzmeldung unten. act = { label, fn } zeigt zusaetzlich eine Aktion (z.B. "Rückgängig")
   und laesst die Meldung 8 statt 2 Sekunden stehen. */
/* Offene Tastatur (Ergonomie-Audit 22.12.2026): Die feste Leiste „Turn beenden“ und die untere Navigation
   verdeckten sonst das Feld, in das man gerade tippt. Ein Tipp in ein Textfeld öffnet auf dem Handy immer die
   Tastatur, deshalb reicht der Fokus als Zeichen. Auswahllisten öffnen keine Tastatur und zählen nicht. */
const KB_SEL = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=range]):not([type=file]):not([type=date]):not([type=time]),textarea,[contenteditable="true"]';
document.addEventListener('focusin', e => { if (e.target.matches && e.target.matches(KB_SEL)) document.body.classList.add('kbopen'); });
document.addEventListener('focusout', () => setTimeout(() => {
  const a = document.activeElement;
  if (!(a && a.matches && a.matches(KB_SEL))) document.body.classList.remove('kbopen');
}, 0));
// Android-Zurück schließt die Tastatur, das Feld behält aber den Fokus: Wird die sichtbare Fläche wieder fast voll
// hoch, ist die Tastatur zu – Leiste und Navigation kommen zurück. Ohne visualViewport bleibt es beim Fokus.
if (window.visualViewport) {
  let vvMax = visualViewport.height, shrunk = false;
  visualViewport.addEventListener('resize', () => {
    const h = visualViewport.height;
    if (h > vvMax) vvMax = h;
    if (h < vvMax * 0.8) shrunk = true;              // Tastatur ist wirklich aufgegangen
    // erst freigeben, wenn sie aufging und wieder zu ist – frühe Zwischenschritte beim Öffnen lösen nichts aus
    if (shrunk && h >= vvMax * 0.9 && document.body.classList.contains('kbopen')) {
      shrunk = false;
      document.body.classList.remove('kbopen');
      const a = document.activeElement; if (a && a.matches && a.matches(KB_SEL)) a.blur();
    }
  });
  addEventListener('orientationchange', () => { vvMax = 0; });
}
function toast(m, act, ms) {   // ms: Anzeigedauer, sonst 2 s (mit Knopf 8 s)
  const t = $('#toast');
  t.textContent = '';
  t.appendChild(el('span', null, m));
  if (act) {
    const b = el('button', null, act.label);
    b.onclick = () => { clearTimeout(t._t); t.classList.remove('show', 'act'); act.fn(); };
    t.appendChild(b);
  }
  t.classList.toggle('act', !!act);
  // im Stoppuhr-Screen unter die grosse Uhr, damit die Zeit sichtbar bleibt
  const wt = document.querySelector('#view-watch:not(.hidden) .wtop');
  t.style.top = wt ? Math.max(64, wt.getBoundingClientRect().bottom + 8) + 'px' : '';
  t.classList.add('show');
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.remove('show', 'act'), ms || (act ? 8000 : 2000));
}
const pad = n => String(n).padStart(2, '0');
function todayISO() { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function nowHM() { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
function deDate(iso) { if (!iso) return ''; const p = iso.split('-'); return p[2] + '.' + p[1] + '.' + p[0]; }
const num = v => (v === '' || v === null || v === undefined) ? null : (isNaN(parseFloat(v)) ? null : parseFloat(v));

function parseLap(s) {
  if (!s) return null;
  s = String(s).trim().replace(',', '.');
  let m = s.match(/^(\d+):(\d+(?:\.\d+)?)$/);
  if (m) return parseInt(m[1], 10) * 60 + parseFloat(m[2]);
  m = s.match(/^(\d+(?:\.\d+)?)$/);
  if (m) { const v = parseFloat(m[1]); return v > 0 ? v : null; }
  return null;
}
function fmtLap(sec) {
  if (sec === null || sec === undefined || isNaN(sec)) return '–';
  if (sec >= 60) { const m = Math.floor(sec / 60); const r = sec - m * 60; return m + ':' + (r < 10 ? '0' : '') + r.toFixed(3); }
  return sec.toFixed(3);
}
function airDensity(tC, rh, hPa) {
  if (tC === null || hPa === null) return null;
  if (rh === null) rh = 50;
  const T = tC + 273.15;
  const es = 6.1078 * Math.pow(10, (7.5 * tC) / (237.3 + tC));
  const pv = (rh / 100) * es;
  const pd = hPa - pv;
  const rho = (pd * 100) / (287.058 * T) + (pv * 100) / (461.495 * T);
  const da = (44.3308 - 42.2665 * Math.pow(rho, 0.234969)) * 1000;
  return { rho, da, rel: rho / 1.225 * 100 };
}

/* ---------- Navigation ---------- */
const VIEWS = ['start', 'sessions', 'session', 'tracks', 'track', 'watch', 'compare', 'tune', 'settings', 'spiel'];
const TITLES = { start: 'KartLab', watch: 'Stoppuhr', spiel: 'Strecke üben', sessions: 'Sessions', session: 'Session', tracks: 'Strecken', track: 'Strecke', compare: 'Vergleich', tune: 'Abstimmung', settings: 'Einstellungen' };
let stack = ['start'];
let DIRTY = false;            // ungespeicherte Aenderungen in CUR
let AUTOSAVE_MS = 3000;      // Intervall des Autosave

function show(v, push = true) {
  // Session/Stoppuhr verlassen: sofort sichern statt auf den Takt zu warten
  if (CUR && v !== 'session' && v !== 'watch') autosave(true);
  VIEWS.forEach(x => $('#view-' + x).classList.toggle('hidden', x !== v));
  $('#title').textContent = TITLES[v];
  const isSub = (v === 'session' || v === 'track' || v === 'watch' || v === 'settings' || v === 'spiel');
  // Spiel verlassen: Rechenschleife, Sensoren und „Bildschirm an“ sofort beenden
  if (v !== 'spiel' && window.Spiel) Spiel.stop();
  $('#backBtn').classList.toggle('hidden', !isSub);
  // Zahnrad (Einstellungen) nur auf den Hauptseiten; Unterseiten zeigen dafür Zurück
  $('#setBtn').classList.toggle('hidden', isSub);
  // großer Titel auf Hauptseiten, kompakter Titel auf Unterseiten (Apple-Navigation)
  document.body.classList.toggle('subview', isSub);
  $$('#nav button').forEach(b => b.classList.toggle('active', b.dataset.v === v));
  if (push) stack.push(v);
  // Stoppuhr ist Vollbild: ohne untere Leiste, damit ein Fehltipp mit Handschuh
  // nicht mitten im Training den Screen verlässt. Zurück geht über ‹ oder die Zurück-Taste.
  document.body.classList.toggle('watchmode', v === 'watch' || v === 'spiel');
  document.body.classList.toggle('spielmode', v === 'spiel');
  document.body.classList.toggle('sessview', v === 'session');   // Meldungen unter die Turn-Leiste
  // Session: seltene Aktionen (Kopieren, Setup, Wiki, Löschen) liegen im ⋯-Menü oben rechts,
  // damit unten nur noch die eine Hauptaktion (Stoppuhr) steht
  const ha = $('#headAction');
  ha.classList.toggle('hidden', v !== 'session');
  ha.onclick = v === 'session' ? openSessionMenu : null;
  if (typeof saveState === 'function') saveState();
  if (v === 'track' && !push && window.BestOf) BestOf.refresh();   // zurück aus einer Session: Best of neu rechnen
  if (v === 'track' && !push && window.Spiel && CURTRACK) Spiel.tile(CURTRACK.id);   // neue Spiel-Bestzeit in der Kachel
  window.scrollTo(0, 0);
  if (typeof volSync === 'function') volSync();
}
function goBack() {
  stack.pop();
  const prev = stack.length ? stack[stack.length - 1] : 'start';
  show(prev, false);
  refreshView(prev);
}
$('#backBtn').onclick = goBack;
$('#setBtn').onclick = () => { show('settings'); refreshView('settings'); };
$$('#nav button').forEach(b => b.onclick = () => { stack = [b.dataset.v]; show(b.dataset.v, false); refreshView(b.dataset.v); });
function refreshView(v) {
  if (v === 'start') renderStart();
  if (v === 'watch') renderWatch();
  if (v === 'sessions') renderSessions();
  if (v === 'tracks') renderTracks();
  if (v === 'compare') fillCompare();
  if (v === 'tune') { renderTune(); renderTuneSketch(); }
  if (v === 'settings') { foldBasics(); renderBases(); renderRasterPrev(); renderRel(); renderGridCfg(); $('#x_sketch').checked = SKETCH === true; $('#x_sun').checked = document.documentElement.classList.contains('sun'); }
}
window.__androidBack = () => {
  // Wiki-Leseansicht/-Bearbeitung zuerst schliessen, statt die App zu verlassen
  if (!$('#view-tune').classList.contains('hidden') && !$('#tune_wiki').classList.contains('hidden')) {
    if (!$('#wk_edit').classList.contains('hidden')) { cancelWikiEdit(); return true; }
    if (!$('#wk_view').classList.contains('hidden')) { wikiMode('list'); return true; }
  }
  if (stack.length > 1) { goBack(); return true; }
  return false;
};

/* ---------- Doppelte Strecken zusammenführen ----------
   Doppelte entstehen z.B. durch ein Backup von einem anderen Gerät (gleiche Strecke,
   andere ID) oder durch zwei Namen für dieselbe Bahn. Gleich ist, was nach
   Normalisierung gleich heißt oder per Alias auf denselben Namen zeigt.
   Nichts geht verloren: Sessions und der Entwurf werden auf die bleibende ID
   umgehängt, fehlende Angaben (Layout, Kurven, Sektoren, GPS, Notiz) übernommen,
   der entfernte Datensatz wird in meta 'tracks_merged' aufbewahrt. Ein eigenes Bild der
   bleibenden Strecke wird nie ersetzt; das andere eigene Bild bleibt im Streckeneditor
   unter „Weitere Bilder“ auswählbar (mergedImgs). */
const TRACK_ALIAS = {
  'stefan bellof': 'oppenrod',            // Stefan-Bellof-Kartbahn liegt in Oppenrod (gleiche Koordinate)
  'kartbahn stefan bellof': 'oppenrod',
  'stefan bellof kartbahn': 'oppenrod',
  'kartbahn oppenrod': 'oppenrod',
  'kerpen (erftlandring)': 'kerpen',
  'saarlandring': 'uchtelfangen',         // Saarlandring = Kartbahn Uchtelfangen (gleiche Start/Ziel-Koordinate laut Laptimer-Streckendatenbank)
  'saarland ring': 'uchtelfangen',
  'kartbahn saarlandring': 'uchtelfangen'
};
const normTrackName = n => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
function trackKey(name) { const k = normTrackName(name); return TRACK_ALIAS[k] || k; }
/* Gruppenschlüssel für das Zusammenführen (v2.16): zuerst der Name. Heißt eine Strecke
   anders als jede Standardstrecke (z. B. „Kerpen GPS“, Name aus einem Laptimer-Import
   oder einer alten App-Version), hat aber eine genaue Koordinate höchstens 300 m vom
   Start/Ziel oder einem Messpunkt GENAU EINER Standardstrecke, gehört sie zu dieser Bahn.
   300 m: Start/Ziel-Koordinaten aus Laptimer-Dateien liegen auf der Linie; die nächsten
   zwei Standardstrecken liegen 8,4 km auseinander (Lichtenberg/Saxoniaring). Ein Punkt
   im Fahrerlager trifft bei Strecken mit nur einem Messpunkt evtl. nicht – dann bleibt
   die Strecke einfach getrennt. Ungefähre Koordinaten zählen nicht. Strecken, die der
   Nutzer im Editor gespeichert hat (named), behalten ihren Namen: Varianten wie
   „Kerpen Kurzanbindung“ am selben Ort bleiben getrennt. */
const DEFAULT_KEYS = new Set(DEFAULT_TRACKS.map(d => trackKey(d.name)));
const COORD_MATCH_KM = 0.3;
function defaultNear(t) {
  if (typeof t.lat !== 'number' || typeof t.lon !== 'number' || t.approx) return null;
  const hits = DEFAULT_TRACKS.filter(d => [[d.lat, d.lon]].concat(d.pts || [])
    .some(p => distKm(t.lat, t.lon, p[0], p[1]) <= COORD_MATCH_KM));
  return hits.length === 1 ? hits[0] : null;
}
function dedupeKey(t, byCoord) {
  const k = trackKey(t.name);
  if (!k || !byCoord || t.named || DEFAULT_KEYS.has(k)) return k;
  const d = defaultNear(t);
  return d ? trackKey(d.name) : k;
}
/* Eigene Strecken schützen (tracks_v7, Steffens Entscheidung 13.12.2026): Strecken, die
   der Nutzer vor 2.16 selbst angelegt hat (Name keiner Standardstrecke), gelten als
   „vom Nutzer benannt“. Sie werden dann nicht über die Koordinate mit einer
   Standardstrecke zusammengelegt (z. B. Halle neben der Freiluftbahn, „Kerpen kurz“) und
   bekommen kein Layout aufgedrückt. Gilt beim Update und beim Import eines Backups von
   vor 2.16; danach setzt der Streckeneditor named beim Speichern. Rückgabe: Anzahl. */
function protectOwnTracks(list) {
  let n = 0;
  for (const t of list || []) {
    if (t && typeof t.name === 'string' && t.name.trim() && !t.named && !DEFAULT_KEYS.has(trackKey(t.name))) { t.named = true; n++; }
  }
  return n;
}
/* Layout für Strecken ohne gültiges Bild (layouts_v5, außerdem nach jedem Backup-Import).
   Nur leeres/kaputtes Bildfeld; Strecken mit Kurven-/Sektorpunkten eines früheren Bildes
   bleiben, eigene Fotos und SVGs sowieso. Im Editor gespeicherte Strecken (named) auch:
   Wer dort das Bild entfernt hat, will es nicht nach dem nächsten Import zurück.
   Zuordnung: Name + 2 km oder Koordinate. */
async function fillLayouts() {
  let n = 0;
  for (const t of await DB.all('tracks')) {
    if (t.named || (typeof t.img === 'string' && t.img.indexOf('data:image/') === 0)) continue;
    if ((t.corners || []).some(c => c.x !== undefined) || (t.sectors || []).length) continue;
    const d = DEFAULT_TRACKS.find(x => LAYOUTS[x.name] && trackKey(x.name) === trackKey(t.name) && nearDefault(t, x, 2))
      || (() => { const c = defaultNear(t); return c && LAYOUTS[c.name] ? c : null; })();
    if (!d) continue;
    t.img = LAYOUTS[d.name]; await DB.put('tracks', t); n++;
  }
  TRACKS = await DB.all('tracks');
  return n;
}
/* preferId: diese Strecke bleibt (Editor). Ohne preferId (Start, Import) werden nur
   Strecken zusammengelegt, die höchstens 2 km auseinander liegen oder keine Koordinate
   haben – zwei verschiedene Bahnen mit zufällig gleichem Namen bleiben getrennt.
   Rückgabe: Liste { from, into } der zusammengeführten Namen. */
/* Verweise von entfernten auf bleibende Strecken umhängen (moved: alte ID -> neue ID).
   Genutzt beim Zusammenführen und wenn eine Zusammenführung von einem anderen Gerät kommt. */
function moveTrackRefsInMemory(moved) {
  if (CUR && moved[CUR.trackId]) {
    CUR.trackId = moved[CUR.trackId];
    // neue, noch leere Session: das Umhängen ist keine Eingabe und legt keine Session an
    if (!CUR._saved && !DIRTY && typeof snapOf === 'function') LASTSNAP = snapOf(CUR);
  }
  if (DRAFT && moved[DRAFT.trackId]) DRAFT.trackId = moved[DRAFT.trackId];
}
async function moveTrackRefs(moved) {
  for (const s of await DB.all('sessions')) if (moved[s.trackId]) {
    const cur = await DB.get('sessions', s.id);              // frisch lesen: Autosave kann inzwischen geschrieben haben
    if (cur && moved[cur.trackId]) { cur.trackId = moved[cur.trackId]; await DB.put('sessions', cur); }
  }
  if (DRAFT) await DB.put('meta', { k: 'draft', v: DRAFT });
  else {
    const dr = await DB.get('meta', 'draft');
    if (dr && dr.v && moved[dr.v.trackId]) { dr.v.trackId = moved[dr.v.trackId]; await DB.put('meta', dr); }
  }
  // Spiel-Bestzeiten („Strecke üben“) mit umhängen, sonst verwaisen sie nach einem Gerätewechsel
  if (window.Spiel) await Spiel.remap(moved);
}
/* Eigenes Bild des Nutzers: Foto ODER selbst erzeugtes Layout (GPS, KML/GPX, Laptimer).
   Nicht eigen: leer, kaputt oder ein Layout, das die App mitbringt (layouts.js). */
const STD_IMGS = new Set(Object.values(LAYOUTS));
function isUserImg(v) { return typeof v === 'string' && v.indexOf('data:image/') === 0 && !STD_IMGS.has(v); }
/* Sicher vom Nutzer: Foto oder Layout mit dem Vermerk aus buildLayoutFromTrack (seit v2.6.3 unverändert).
   Andere SVGs können frühere App-Layouts sein (altes Backup): Sie werden aufbewahrt und sind wählbar,
   verdrängen aber nie von selbst das heutige Standard-Layout. */
const OWN_SVG_MARK = encodeURIComponent('aus GPS-Aufzeichnung, ma');
function isOwnMade(v) { return isUserImg(v) && (v.indexOf('data:image/svg+xml') !== 0 || v.indexOf(OWN_SVG_MARK) > 0); }
/* Darf das Bild von o das der bleibenden Strecke ersetzen? Nie ein eigenes, und nicht, wenn auf dem
   jetzigen Bild eigene Kurven-/Sektorpunkte liegen (sie säßen auf dem neuen falsch). */
function mayTakeImg(keep, o) {
  if (!keep.img) return !!o.img;
  const same = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
  return isOwnMade(o.img) && !isUserImg(keep.img)
    && (!(keep.sectors || []).length || same(keep.sectors, o.sectors))
    && (!(keep.corners || []).some(c => c && c.x !== undefined) || same(keep.corners, o.corners));
}
/* Zusammenlegen, Trennen und jede Änderung am Protokoll laufen nacheinander. Sonst schreibt einer den
   Stand zurück, den er vor dem anderen gelesen hat. Nicht verschachteln und keine Rückfrage darin! */
let trackLock = Promise.resolve();
function withTrackLock(fn) {
  const run = trackLock.then(fn);
  trackLock = run.catch(() => {});
  return run;
}
const dedupeTracks = preferId => withTrackLock(() => dedupeTracksNow(preferId));
async function dedupeTracksNow(preferId) {
  const all = await DB.all('tracks');
  const groups = {};
  // Koordinaten-Abgleich nur beim Start/Import – beim Speichern im Editor gilt der Name, den der Nutzer gewählt hat
  all.forEach(t => { const k = dedupeKey(t, !preferId); if (k) (groups[k] = groups[k] || []).push(t); });
  const dupes = Object.keys(groups).filter(k => groups[k].length > 1);
  if (!dupes.length) return [];
  const sessions = await DB.all('sessions');
  const cnt = {}; sessions.forEach(s => { cnt[s.trackId] = (cnt[s.trackId] || 0) + 1; });
  // eigenes Foto = gültiges data:-Bild, das kein SVG-Layout ist (kaputte Werte zählen nicht)
  const ownImg = t => typeof t.img === 'string' && t.img.indexOf('data:image/') === 0 && t.img.indexOf('data:image/svg+xml') !== 0;
  // ungefähre Koordinaten (alte Backups: Ortsmitte statt Bahn) zählen nicht als Position
  const hasPos = t => typeof t.lat === 'number' && typeof t.lon === 'number' && !t.approx;
  const near = (a, b) => !hasPos(a) || !hasPos(b) || distKm(a.lat, a.lon, b.lat, b.lon) <= 2;
  // Cloud-Sicherung: imgElsewhere = eigenes Foto liegt auf einem anderen Gerät (zählt wie ein Foto);
  // eine Strecke, die schon in der Cloud liegt, gewinnt Gleichstände – so löscht ein neues Gerät nie
  // die Strecke eines anderen Geräts, nur seine eigenen, noch nie hochgeladenen Standardstrecken.
  const known = t => (window.Cloud && Cloud.known && Cloud.known('tracks', t.id)) ? 4 : 0;
  const score = t => (t.id === preferId ? 1e9 : 0) + (cnt[t.id] || 0) * 1000 + (ownImg(t) || t.imgElsewhere ? 500 : 0)
    + ((t.corners || []).length + (t.sectors || []).length) * 10 + (t.gps ? 5 : 0) + known(t) + (t.img ? 1 : 0);
  const addNote = (t, x) => { x = String(x || '').trim(); if (x && String(t.note || '').indexOf(x) < 0) t.note = t.note ? t.note + ' · ' + x : x; };
  const moved = {};          // entfernte ID -> bleibende ID
  const entries = [], keeps = [], report = [];
  for (const k of dupes) {
    const g = groups[k].slice().sort((a, b) => score(b) - score(a) || (String(a.id) < String(b.id) ? -1 : 1));   // Gleichstand: eindeutig
    const keep = g[0];
    const merge = g.slice(1).filter(o => preferId === keep.id || near(keep, o));
    if (!merge.length) continue;
    for (const o of merge) {
      // Bild nur übernehmen, wenn die bleibende Strecke kein eigenes hat (bis 2.16.0 ersetzte ein Foto
      // ihr selbst erzeugtes Layout). Vorheriges Bild ins Protokoll, damit „Wieder trennen“ es zurückgibt.
      const tookImg = mayTakeImg(keep, o);
      const keepImg = tookImg ? (keep.img || null) : undefined;
      if (tookImg) keep.img = o.img;
      // Punkte nur mitnehmen, wenn sie zum Bild der bleibenden Strecke passen; sonst dort unter „Weitere Bilder“ wählbar
      const fits = !keep.img || !o.img || keep.img === o.img;
      const loose = (o.corners || []).every(c => c && c.x === undefined);      // nur Nummer und Bezeichnung: passt zu jedem Bild
      if ((fits || loose) && !(keep.corners || []).length && (o.corners || []).length) keep.corners = o.corners;
      if (fits && !(keep.sectors || []).length && (o.sectors || []).length) keep.sectors = o.sectors;
      if (!keep.gps && o.gps) keep.gps = o.gps;
      if (!(keep.pts || []).length && (o.pts || []).length) keep.pts = o.pts;
      if (!keep.country && o.country) keep.country = o.country;
      if (!hasPos(keep) && hasPos(o)) { keep.lat = o.lat; keep.lon = o.lon; keep.approx = o.approx; }
      addNote(keep, o.note);
      moved[o.id] = keep.id;
      entries.push({ ts: Date.now(), into: keep.id, keepName: keep.name, tookImg, keepImg, track: o, sessions: sessions.filter(s => s.trackId === o.id).map(s => s.id) });
    }
    // Standardstrecke behält ihren Standardnamen (z.B. "Stefan Bellof" -> "Oppenrod");
    // andere Namen derselben Bahn bleiben in der Notiz auffindbar.
    const def = DEFAULT_TRACKS.find(d => trackKey(d.name) === k);
    const finalName = def ? def.name : keep.name;
    const seen = new Set([normTrackName(finalName)]);
    [keep].concat(merge).forEach(t => { const n = normTrackName(t.name); if (!seen.has(n)) { seen.add(n); addNote(keep, 'auch: ' + t.name); } });
    merge.forEach(o => report.push({ from: o.name.trim(), into: finalName }));
    if (normTrackName(keep.name) !== normTrackName(finalName)) report.push({ from: keep.name.trim(), into: finalName, rename: true });
    keep.name = finalName;
    keeps.push(keep);
  }
  if (!entries.length) return [];
  // 1. Verweise im Speicher sofort umhängen, damit ein Autosave dazwischen nichts Altes zurückschreibt
  moveTrackRefsInMemory(moved);
  // 2. Protokoll zuerst (mit umgehängten Session-IDs), damit sich alles zurückverfolgen lässt
  const log = await mergeLog();
  for (const e of entries) {
    // dieselbe Strecke schon einmal hierher zusammengelegt (Backup mehrfach importiert): kein zweiter Eintrag
    const old = e.tookImg ? null : log.find(x => x && !x.undone && x.track && x.track.id === e.track.id && x.into === e.into && recKey(x.track) === recKey(e.track));
    if (old) old.sessions = Array.from(new Set((old.sessions || []).concat(e.sessions))); else log.push(e);
  }
  await DB.put('meta', { k: 'tracks_merged', v: log });
  // 3. bleibende Strecken, Sessions, Entwurf – erst danach löschen
  for (const t of keeps) await DB.put('tracks', t);
  await moveTrackRefs(moved);
  // Löschmarke mit Ziel: ein anderes Gerät hängt beim Abgleich seine Verweise genauso um (cloud.js)
  for (const id of Object.keys(moved)) await DB.del('tracks', id, { into: moved[id] });
  TRACKS = await DB.all('tracks');
  if (typeof fillTrackFilter === 'function') fillTrackFilter();
  const ts = $('#s_track');                                   // Streckenauswahl der offenen Session neu aufbauen
  if (CUR && ts) { fillTrackSelect(ts, CUR.trackId); ts.value = CUR.trackId; }
  return report;
}
/* Kurzmeldung mit "Ansehen": welche Strecke in welche aufgegangen ist */
function toastMerged(rep) {
  if (!rep || !rep.length) return;
  const n = rep.filter(r => !r.rename).length;
  const line = r => '• ' + (normTrackName(r.from) === normTrackName(r.into) ? r.into + ' (doppelt)' : r.from + ' → ' + r.into);
  toast((n === 1 ? 'Eine doppelte Strecke' : n + ' doppelte Strecken') + ' zusammengeführt – Sessions bleiben erhalten', {
    label: 'Ansehen',
    fn: () => infoSheet('Zusammengeführt', rep.map(line),
      'Alle Sessions hängen jetzt an der bleibenden Strecke. Der alte Name steht in deren Notiz.')
  });
}

/* ---------- Zusammengelegte Strecken wieder trennen (2.16.x) ----------
   2.16.0 hat eigene Strecken ohne Schutz (named) über die Koordinate mit einer
   Standardstrecke zusammengelegt (z. B. Halle neben der Freiluftbahn). Der entfernte
   Datensatz steht vollständig in meta 'tracks_merged' (dedupeTracks). Zwei Fälle:
   - 'own': die eigene Strecke wurde entfernt, die Standardstrecke blieb.
   - 'rename': die eigene Strecke blieb (mehr Sessions/Kurven), bekam aber den Namen der
     Standardstrecke; die Standardstrecke wurde entfernt und ihre Sessions hängen jetzt an
     der eigenen Strecke. Der alte eigene Name steht in keepName (seit 2.16.x) bzw. als
     einziges „auch: …“ in der Notiz.
   Trennen stellt die entfernte Strecke wieder her, hängt ihre damaligen Sessions zurück,
   gibt der eigenen Strecke ihren Namen und Schutz (named) zurück und nimmt der bleibenden
   Strecke nur das wieder ab, was beim Zusammenlegen unverändert von der anderen kam.
   Echte Doppelte (gleicher Name) werden nicht angeboten: sie würden sofort wieder
   zusammengelegt. */
const mergeLog = async () => { const m = await DB.get('meta', 'tracks_merged'); return m && Array.isArray(m.v) ? m.v : []; };
// Wo eine entfernte Strecke heute steckt: Kette späterer Zusammenführungen verfolgen
function resolveMerged(log, id) {
  for (let i = 0; i < 50; i++) {
    if (TRACKS.some(t => t.id === id)) break;               // Strecke gibt es (wieder): hier endet die Kette
    const nx = log.find(x => x && !x.undone && x.track && x.track.id === id && x.into !== id);
    if (!nx) break;
    id = nx.into;
  }
  return id;
}
const ownName = n => typeof n === 'string' && n.trim() && !DEFAULT_KEYS.has(trackKey(n));
// alter eigener Name der bleibenden Strecke: keepName, sonst genau ein eigenes „auch: …“ in der Notiz
function keepOldName(e, keep) {
  // seit 2.16.x steht der Name im Protokoll: dann nur ihm glauben (Standardname = war keine eigene Strecke)
  if (typeof e.keepName === 'string') return ownName(e.keepName) && trackKey(e.keepName) !== trackKey(keep.name) ? e.keepName.trim() : '';
  const alts = String(keep.note || '').split(' · ').filter(x => x.indexOf('auch: ') === 0).map(x => x.slice(6).trim())
    .filter(x => ownName(x) && trackKey(x) !== trackKey(keep.name));
  const uniq = Array.from(new Set(alts.map(trackKey)));
  return uniq.length === 1 ? alts[0] : '';
}
function splitCandidates(log, id) {
  const keep = TRACKS.find(t => t.id === id);
  if (!keep) return [];
  const out = [];
  for (const e of log) {
    if (!e || e.undone || e.kept || !e.track || typeof e.track.id !== 'string' || typeof e.track.name !== 'string' || !e.track.name.trim()) continue;
    if (TRACKS.some(t => t.id === e.track.id) || resolveMerged(log, e.into) !== id) continue;
    // gibt es die eigene Strecke unter diesem Namen schon wieder (getrennt, Backup), nichts anbieten
    if (ownName(e.track.name) && trackKey(e.track.name) !== trackKey(keep.name)
      && !TRACKS.some(t => trackKey(t.name) === trackKey(e.track.name))) out.push({ e, mode: 'own', label: e.track.name.trim() });
    else if (!ownName(e.track.name) && trackKey(e.track.name) === trackKey(keep.name)) {
      const old = keepOldName(e, keep);
      if (old) out.push({ e, mode: 'rename', label: old, old });
    }
  }
  // Mehrfach zusammengelegt (z. B. Backup auf neuem Gerät): je eigene Strecke nur ein Angebot,
  // das mit den meisten Sessions
  const best = {};
  out.forEach(c => { const k = c.mode + '|' + trackKey(c.label); if (!best[k] || (c.e.sessions || []).length > (best[k].e.sessions || []).length) best[k] = c; });
  // eine eigene Strecke, die selbst im Protokoll steht, geht vor: dann war die bleibende nie umbenannt
  return out.filter(c => best[c.mode + '|' + trackKey(c.label)] === c && !(c.mode === 'rename' && best['own|' + trackKey(c.label)]));
}
/* ---------- Eigene Bilder aus Zusammenlegungen ----------
   Protokolleinträge (meta 'tracks_merged') halten neben der entfernten Strecke:
   - tookImg: true = die bleibende Strecke hat deren Bild bekommen, false = nicht;
     fehlt bei Einträgen aus 2.16.0 (unbekannt)
   - keepImg: Bild der bleibenden Strecke davor (null = keins)
   - tookAt: gesetzt, wenn das Bild erst später per Tausch zu dieser Strecke kam (Kette)
   Einträge ohne track, nur mit imgs, bewahren ein eigenes Bild auf, das sonst durch Tausch
   oder Import verloren ginge (setAsideImg). */
function mergedImgs(log, id, cur) {
  let any = false;
  const out = [], add = (img, e) => { if (isUserImg(img) && img !== cur && !out.some(x => x.img === img)) out.push({ img, e }); };
  for (const e of log) {
    if (!e || typeof e.into !== 'string' || resolveMerged(log, e.into) !== id) continue;
    if (e.track && !e.undone) add(e.track.img, e);      // getrennt: das Bild ist wieder bei seiner Strecke
    add(e.keepImg, e);
    (Array.isArray(e.imgs) ? e.imgs : []).forEach(i => add(i, e));
    any = true;
  }
  // zurück zum Layout der App (nur anbieten, wo es überhaupt etwas zu tauschen gab)
  const t = TRACKS.find(x => x.id === id), std = t && LAYOUTS[t.name];
  if (any && std && cur && cur !== std) out.push({ img: std, e: {}, std: true });
  return out;
}
function setAsideImg(log, id, img) {
  id = resolveMerged(log, id);
  if (isUserImg(img) && !mergedImgs(log, id, null).some(x => x.img === img)) log.push({ ts: Date.now(), into: id, imgs: [img] });
}
// Kurven/Sektoren aufheben, die ein Import nicht übernimmt, weil sie zu einem anderen Bild gehören
function setAsideMarks(log, id, m) {
  const marks = { corners: Array.isArray(m.corners) ? m.corners : [], sectors: Array.isArray(m.sectors) ? m.sectors : [] };
  if (!marks.corners.length && !marks.sectors.length) return;
  const js = JSON.stringify(marks); id = resolveMerged(log, id);
  if (!log.some(e => e && e.marks && e.into === id && JSON.stringify(e.marks) === js)) log.push({ ts: Date.now(), into: id, imgs: [], marks });
}
// aufgehobene Kurven-/Sektorpunkte dieser Strecke, die gerade nicht gelten (cur = jetzige)
function mergedMarks(log, id, cur) {
  const key = m => JSON.stringify([m.corners || [], m.sectors || []]), seen = new Set([key(cur || {}), '[[],[]]']), out = [];
  for (const e of log) {
    if (!e || typeof e.into !== 'string' || resolveMerged(log, e.into) !== id) continue;
    for (const m of [e.marks, e.undone ? null : e.track]) if (m && Array.isArray(m.corners || []) && Array.isArray(m.sectors || []) && !seen.has(key(m))) {
      seen.add(key(m)); out.push({ corners: m.corners || [], sectors: m.sectors || [] });
    }
  }
  return out;
}
async function useMergedMarks(id, m) {
  await withTrackLock(async () => {
    const log = await mergeLog(), t = await DB.get('tracks', id); if (!t) return;
    const open = CURTRACK && CURTRACK.id === id ? CURTRACK : null, c = JSON.parse(JSON.stringify(m));
    setAsideMarks(log, id, t); if (open) setAsideMarks(log, id, open);
    await DB.put('meta', { k: 'tracks_merged', v: log });        // erst aufbewahren, dann tauschen
    t.corners = c.corners; t.sectors = c.sectors; await DB.put('tracks', t);
    TRACKS = await DB.all('tracks');
    if (open && CURTRACK === open) { open.corners = JSON.parse(JSON.stringify(c.corners)); open.sectors = JSON.parse(JSON.stringify(c.sectors)); }
  });
  if (CURTRACK && CURTRACK.id === id) { renderTrackLayout(); await renderSplit(id); }
  toast('Punkte übernommen – die bisherigen bleiben auswählbar');
}
/* Bild einer Zusammenlegung zur Strecke nehmen. Wirkt sofort und nur auf das Bild (andere offene
   Eingaben im Editor bleiben); das bisherige eigene Bild bleibt auswählbar. */
async function useMergedImg(id, img) {
  if (!(await withTrackLock(() => useMergedImgNow(id, img)))) return;
  if (CURTRACK && CURTRACK.id === id) { renderTrackLayout(); await renderSplit(id); }
  renderTracks();
  toast('Bild übernommen – das bisherige eigene Bild bleibt auswählbar');
}
async function useMergedImgNow(id, img) {
  const log = await mergeLog(), t = await DB.get('tracks', id);
  const hit = t && mergedImgs(log, id, t.img || '-').find(x => x.img === img);
  if (!hit) return false;
  const open = CURTRACK && CURTRACK.id === id ? CURTRACK : null;
  const e = hit.e;
  if (e.track && e.track.img === img && !(e.tookImg === true && (e.tookAt || e.into) === id)) {
    const old = e.keepImg; delete e.keepImg;
    setAsideImg(log, id, old);
    e.tookImg = true; e.tookAt = id; e.keepImg = t.img || null;       // „Wieder trennen“ gibt das bisherige Bild zurück
  }
  setAsideImg(log, id, t.img);
  if (open) setAsideImg(log, id, open.img);                     // gewähltes, noch nicht gespeichertes Bild
  await DB.put('meta', { k: 'tracks_merged', v: log });         // erst aufbewahren, dann tauschen
  t.img = img; await DB.put('tracks', t);
  TRACKS = await DB.all('tracks');
  if (open && CURTRACK === open) open.img = img;
  return true;
}
/* Bestand aus 2.16.0 reparieren (tracks_v8, außerdem nach jedem Import). Einträge ohne tookImg:
   a) Ein Foto hat das selbst erzeugte Layout der bleibenden Strecke ersetzt: Das Layout entsteht aus
      der noch gespeicherten GPS-Spur neu und wird auswählbar. Das Foto bleibt sichtbar.
   b) Doppelte (gleicher Name) mit eigenem Layout, die bleibende zeigt nur das Standard-Layout:
      eigenes Layout einsetzen, sofern keine eigenen Marker auf dem jetzigen Bild liegen.
   Alles andere bleibt, wie es ist; Bilder im Protokoll sind über „Weitere Bilder“ erreichbar. */
const repairMergedImgs = () => withTrackLock(repairMergedImgsNow);
async function repairMergedImgsNow() {
  TRACKS = await DB.all('tracks');
  const log = await mergeLog();
  const same = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
  const puts = [];
  for (const e of log) {
    if (!e || !e.track || e.undone || typeof e.tookImg === 'boolean' || !isUserImg(e.track.img)) continue;
    const keep = TRACKS.find(t => t.id === resolveMerged(log, e.into));
    if (!keep) continue;
    const gp = keep.gps && Array.isArray(keep.gps.pts) ? keep.gps.pts : [];
    if (keep.img === e.track.img && e.track.img.indexOf('data:image/svg+xml') !== 0) {
      if (gp.length < 10 || !gp.every(p => p && isFinite(p.lat) && isFinite(p.lon)) 
        || log.some(x => x && x.track && x.track.gps && same(x.track.gps.pts, gp))) continue;   // Spur kam von einer entfernten Strecke
      e.keepImg = buildLayoutFromTrack(gp, e.keepName || keep.name).svg; e.tookImg = true;
    } else if (STD_IMGS.has(keep.img) && trackKey(e.track.name) === trackKey(keep.name) && mayTakeImg(keep, e.track)) {
      e.keepImg = keep.img; e.tookImg = true; keep.img = e.track.img;
      if (puts.indexOf(keep) < 0) puts.push(keep);
    } else continue;
    e.fixed = true;
  }
  if (!log.some(e => e && e.fixed)) return 0;
  let n = 0;
  log.forEach(e => { if (e && e.fixed) { delete e.fixed; n++; } });
  await DB.put('meta', { k: 'tracks_merged', v: log });
  for (const t of puts) await DB.put('tracks', t);
  return n;
}
async function renderSplit(id) {
  const box = $('#t_split'); if (!box) return;
  box.hidden = true; box.innerHTML = '';
  if (!id) return;
  const log = await mergeLog();
  if (!CURTRACK || CURTRACK.id !== id) return;
  box.innerHTML = '';                                    // zwei Aufrufe kurz nacheinander: nicht doppelt füllen
  const list = splitCandidates(log, id), imgs = mergedImgs(log, id, CURTRACK.img), mks = mergedMarks(log, id, CURTRACK);
  if (list.length) renderSplitList(box, list, id);
  if (imgs.length) {
    box.appendChild(el('h3', '', 'Weitere Bilder'));
    box.appendChild(el('div', 'hint', 'Bilder dieser Strecke, die gerade nicht angezeigt werden. Beim Tauschen geht keins verloren. Kurven- und Sektorpunkte danach kurz prüfen.'));
    for (const x of imgs) {
      const what = x.std ? 'Standard-Layout nehmen' : 'Dieses Bild nehmen';
      const row = el('div', 'btnrow altimg');
      const im = document.createElement('img'); im.src = x.img; im.alt = x.std ? 'Standard-Layout' : 'Weiteres Streckenbild';
      const b = el('button', 'btn ghost', what);
      b.type = 'button';
      b.onclick = () => useMergedImg(id, x.img);
      row.appendChild(im); row.appendChild(b); box.appendChild(row);
    }
  }
  if (mks.length) {
    box.appendChild(el('h3', '', 'Weitere Kurven- und Sektorpunkte'));
    box.appendChild(el('div', 'hint', 'Punkte, die zu einem anderen Bild dieser Strecke gehören. Beim Tauschen gehen keine verloren.'));
    for (const m of mks) {
      const row = el('div', 'btnrow'), c = m.corners.length, s = m.sectors.length;
      row.appendChild(el('span', '', [c ? c + (c === 1 ? ' Kurve' : ' Kurven') : '', s ? s + (s === 1 ? ' Sektorpunkt' : ' Sektorpunkte') : ''].filter(Boolean).join(', ')));
      const b = el('button', 'btn ghost', 'Diese Punkte nehmen');
      b.type = 'button'; b.onclick = () => useMergedMarks(id, m);
      row.appendChild(b); box.appendChild(row);
    }
  }
  box.hidden = !(list.length || imgs.length || mks.length);
}
function renderSplitList(box, list, id) {
  box.appendChild(el('h3', '', 'Zusammengelegt'));
  box.appendChild(el('div', 'hint', 'Ein Update hat hier eine eigene Strecke mit dieser Strecke zusammengelegt. Wieder trennen holt die eigene Strecke mit Name, Bild, Kurven und Sektoren zurück und hängt die Sessions wieder dort an, wo sie vorher waren.'));
  for (const c of list) {
    const row = el('div', 'btnrow');
    const n = (c.e.sessions || []).length;
    row.appendChild(el('span', '', c.mode === 'rename'
      ? '„' + c.old + '“ · heißt seit dem Update „' + c.e.track.name.trim() + '“'
      : c.label + ' · ' + n + ' Session' + (n === 1 ? '' : 's')));
    const b = el('button', 'btn ghost', 'Wieder trennen');
    b.type = 'button';
    b.onclick = () => splitMerged(c.e.track.id, c.e.ts);
    const k = el('button', 'btn ghost', 'Passt so');
    k.type = 'button';
    k.onclick = () => keepMerged(c.e.track.id, c.e.ts, id);
    row.appendChild(b); row.appendChild(k); box.appendChild(row);
  }
}
// aktueller Stand für das Trennen; null = geht nicht (mehr)
async function splitState(trackId, ts) {
  TRACKS = await DB.all('tracks');
  const log = await mergeLog();
  const e = log.find(x => x && x.track && x.track.id === trackId && x.ts === ts && !x.undone);
  if (!e) return null;
  const into = resolveMerged(log, e.into), c = splitCandidates(log, into).find(x => x.e === e), keep = await DB.get('tracks', into);
  return c && keep ? { log, e, into, c, keep } : null;
}
async function splitMerged(trackId, ts) {
  const st = await splitState(trackId, ts);
  if (!st) return;
  const { e, into, c } = st;
  const ownLabel = c.label;
  const twin = TRACKS.find(t => t.id !== trackId && t.id !== into && trackKey(t.name) === trackKey(ownLabel));
  if (twin) { toast('Es gibt schon eine Strecke „' + twin.name + '“ – bitte die zuerst umbenennen'); return; }
  const text = c.mode === 'rename'
    ? 'Diese Strecke heißt wieder „' + c.old + '“. „' + e.track.name.trim() + '“ kommt als eigene Strecke zurück, ihre damaligen Sessions hängen wieder an ihr. Sessions seit dem Update bleiben hier.'
    : '„' + ownLabel + '“ kommt als eigene Strecke zurück, ihre damaligen Sessions hängen wieder an ihr. Sessions seit dem Update und diese Strecke bleiben, wie sie sind.';
  if (!(await askSheet('„' + ownLabel + '“ wieder trennen?', text, 'Trennen'))) return;
  // Während der Rückfrage kann der Abgleich etwas geändert haben: alles neu lesen, dann ohne Unterbrechung schreiben
  const n = await withTrackLock(() => splitMergedNow(trackId, ts));
  if (n === null) { toast('Die Strecken haben sich gerade geändert – bitte noch einmal versuchen'); renderSplit(into); return; }
  await loadSessions();
  if (typeof fillTrackFilter === 'function') fillTrackFilter();
  const sel = $('#s_track');                                  // Streckenauswahl der offenen Session neu aufbauen
  if (CUR && sel) { fillTrackSelect(sel, CUR.trackId); sel.value = CUR.trackId; }
  renderTracks();
  toast('„' + ownLabel + '“ ist wieder eine eigene Strecke' + (n ? ' · ' + n + ' Session' + (n === 1 ? '' : 's') + ' zurückgehängt' : ''));
  if (CURTRACK && CURTRACK.id === into) openTrack(into); else renderSplit(into);
}
async function splitMergedNow(trackId, ts) {
  const st = await splitState(trackId, ts);
  if (!st) return null;
  const { log, e, into, c, keep } = st, ownLabel = c.label;
  const t = JSON.parse(JSON.stringify(e.track));
  if (c.mode === 'own') t.named = true;                  // getrennt halten: kein Zusammenführen über die Koordinate
  // Was beim Zusammenlegen unverändert von der entfernten Strecke kam, gehört wieder ihr
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (t.img && keep.img === t.img) {
    // Bild der bleibenden Strecke von vor dem Zusammenlegen: steht im letzten Eintrag der Kette (keepImg)
    let last = e;
    for (let i = 0; i < 50 && last.into !== into; i++) {
      const nx = log.find(x => x && !x.undone && x.track && x.track.id === last.into);
      if (!nx) break;
      last = nx;
    }
    if (e.tookImg === true && e.tookAt === into) last = e;            // erst hier per Tausch dazugekommen
    if (last.tookImg === true) keep.img = last.keepImg || null;
    else if (last.tookImg !== false) keep.img = c.mode === 'own' ? (LAYOUTS[keep.name] || null) : null;   // Eintrag aus 2.16.0
    // tookImg false: beide hatten dasselbe Bild, die bleibende behält es
  }
  // Andere Einträge, die das Bild dieser Strecke als „vorher“ kennen, zeigen jetzt auf das davor
  if (t.img && e.tookImg === true) log.forEach(x => { if (x && x !== e && x.keepImg === t.img && resolveMerged(log, x.tookAt || x.into) === into) x.keepImg = e.keepImg || null; });
  // pts bewusst nicht: tracks_v6 hat beiden Strecken dieselben Messpunkte gegeben
  ['corners', 'sectors'].forEach(k => { if ((t[k] || []).length && same(keep[k], t[k])) keep[k] = []; });
  if (t.gps && same(keep.gps, t.gps)) delete keep.gps;
  if (c.mode === 'rename') { keep.name = c.old; keep.named = true; }
  // „auch: <eigener Name>“ aus der Notiz nehmen – die Strecke steht ja wieder für sich
  const fromNote = c.mode === 'own' ? String(t.note || '').trim() : '';
  keep.note = String(keep.note || '').split(' · ').filter(x => !(x.indexOf('auch: ') === 0 && trackKey(x.slice(6)) === trackKey(ownLabel)) && !(fromNote && x.trim() === fromNote)).join(' · ');
  await DB.put('tracks', keep);
  if (!(await DB.get('tracks', t.id))) await DB.put('tracks', t);
  // Kopie derselben Strecke im Cloud-Papierkorb ist damit erledigt (sonst später doppelt wiederherstellbar)
  if (await DB.get('meta', 'papierkorb|tracks|' + t.id)) await DB.del('meta', 'papierkorb|tracks|' + t.id);
  const ids = new Set((e.sessions || []).filter(x => typeof x === 'string'));
  // offene Session zuerst umhängen, damit ein Autosave nichts Altes zurückschreibt
  if (CUR && ids.has(CUR.id) && CUR.trackId === into) {
    CUR.trackId = t.id;
    if (CUR._saved && !DIRTY) LASTSNAP = snapOf(CUR);
  }
  let n = 0;
  for (const sid of ids) {
    const s = await DB.get('sessions', sid);
    if (s && s.trackId === into) { s.trackId = t.id; await DB.put('sessions', s); n++; }
  }
  e.undone = Date.now();                                 // Eintrag bleibt zur Nachverfolgung, gilt aber als erledigt
  await DB.put('meta', { k: 'tracks_merged', v: log });
  TRACKS = await DB.all('tracks');
  return n;
}
// „Passt so“: Zusammenlegung war gewollt – Angebot ausblenden, Eintrag bleibt im Protokoll
async function keepMerged(trackId, ts, id) {
  await withTrackLock(() => keepMergedNow(trackId, ts));
  renderSplit(id);
}
async function keepMergedNow(trackId, ts) {
  const log = await mergeLog();
  const e = log.find(x => x && x.track && x.track.id === trackId && x.ts === ts);
  if (!e) return;
  // auch gleichnamige Einträge derselben Strecke (z. B. aus einem Backup), sonst rückt das Angebot nach
  const to = resolveMerged(log, e.into), now = Date.now();
  log.forEach(x => { if (x && x.track && !x.kept && trackKey(x.track.name || '') === trackKey(e.track.name) && resolveMerged(log, x.into) === to) x.kept = now; });
  await DB.put('meta', { k: 'tracks_merged', v: log });
}
// Protokoll aus einem Backup anhängen (ohne Doppelte, nur gültige Einträge)
const importMergeLog = list => withTrackLock(() => importMergeLogNow(list));
async function importMergeLogNow(list) {
  if (!Array.isArray(list) || !list.length) return 0;
  TRACKS = await DB.all('tracks');
  const log = await mergeLog();
  const aside = (id, i) => { const l = log.length; setAsideImg(log, id, i); if (log.length > l) n++; };
  const seen = new Set(log.map(x => x && x.track ? x.track.id + '|' + x.ts : ''));
  let n = 0;
  for (const x of list) {
    if (x && typeof x === 'object' && !x.track && typeof x.into === 'string' && Array.isArray(x.imgs)) {   // nur aufbewahrte Bilder
      x.imgs.forEach(i => aside(x.into, i));
      // Marker aus einer Sicherung, die nicht zum hiesigen Bild passten (setAsideMarks)
      if (x.marks && typeof x.marks === 'object') { const l = log.length; setAsideMarks(log, x.into, x.marks); if (log.length > l) n++; }
      continue;
    }
    if (!x || typeof x !== 'object' || !x.track || typeof x.track !== 'object' || Array.isArray(x.track)) continue;
    if (typeof x.track.id !== 'string' || typeof x.track.name !== 'string' || typeof x.into !== 'string') continue;
    const ts = typeof x.ts === 'number' ? x.ts : 0, k = x.track.id + '|' + ts;
    if (seen.has(k)) {
      // Eintrag schon da: Bilder, die nur die Datei kennt (z. B. nach einem Tausch), trotzdem aufheben
      const here = log.find(e => e && e.track && e.track.id === x.track.id && e.ts === ts);
      aside(x.into, x.keepImg);
      if (!x.undone && !here.undone) aside(x.into, x.track.img);
      continue;
    }
    seen.add(k);
    log.push({ ts, into: x.into, track: x.track,
      keepName: typeof x.keepName === 'string' ? x.keepName : undefined,
      tookAt: typeof x.tookAt === 'string' ? x.tookAt : undefined,
      tookImg: typeof x.tookImg === 'boolean' ? x.tookImg : undefined,
      keepImg: typeof x.keepImg === 'string' && x.keepImg.indexOf('data:image/') === 0 ? x.keepImg : (x.keepImg === null ? null : undefined),
      sessions: Array.isArray(x.sessions) ? x.sessions.filter(s => typeof s === 'string') : [],
      undone: typeof x.undone === 'number' ? x.undone : undefined, kept: typeof x.kept === 'number' ? x.kept : undefined });
    n++;
  }
  if (n) await DB.put('meta', { k: 'tracks_merged', v: log });
  return n;
}

/* ---------- Standardstrecken: anlegen und behutsam ergänzen ---------- */
function newDefaultTrack(d) {
  return { id: uid(), name: d.name, country: d.country || '', lat: d.lat, lon: d.lon, approx: false, pts: d.pts || [], corners: [], img: LAYOUTS[d.name] || null, note: d.note || '' };
}
/* Liegt Strecke t höchstens km von der Standardstrecke d entfernt? Ohne (genaue) Koordinate: ja. */
function nearDefault(t, d, km) {
  if (typeof t.lat !== 'number' || typeof t.lon !== 'number' || t.approx) return true;
  return distKm(t.lat, t.lon, d.lat, d.lon) <= km;
}
/* Fehlendes Land und fehlende Messpunkte aus der Standardstrecke ergänzen. Rückgabe: geändert? */
function fillFromDefault(t, d) {
  let ch = false;
  if (!t.country && d.country) { t.country = d.country; ch = true; }
  if (!(t.pts || []).length && (d.pts || []).length) { t.pts = d.pts; ch = true; }
  return ch;
}
/* Nach einem Import: Strecken aus alten Backups (ohne country) bekommen ihr Land zurück. */
async function restoreDefaultCountries() {
  for (const t of await DB.all('tracks')) {
    if (t.country) continue;
    const d = DEFAULT_TRACKS.find(x => trackKey(x.name) === trackKey(t.name) && nearDefault(t, x, 2));
    if (d && d.country) { t.country = d.country; await DB.put('tracks', t); }
  }
}

/* ---------- Init ---------- */
(async function init() {
  // Erst alle Skripte (cloud.js wird nach app.js geladen): sonst wird Cloud.start() am Ende still übersprungen
  if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
  TRACKS = await DB.all('tracks');
  // Vor jeder noch nicht gelaufenen Migration: vollständige lokale Sicherung (Daten sind heilig).
  // Neuinstallation (keine Strecken) braucht keine. Scheitert die Sicherung, laufen die
  // Migrationen trotzdem – sie überschreiben keine eigenen Fotos und Notizen.
  const hasData = TRACKS.length || (await DB.all('sessions')).length || (await DB.all('baselines')).length || (await DB.all('wiki')).length;
  if (hasData) {
    const todo = [];
    for (const f of MIGRATION_FLAGS) if (!(await DB.get('meta', f))) todo.push(f);
    if (todo.length) {
      // Schutz vor einer Absturzschleife: ist genau dieser Versuch schon einmal abgebrochen
      // (z. B. Speichermangel), nicht noch einmal versuchen, sondern Hinweis geben.
      const tryKey = 'kl_autobackup_try', tag = todo.join('-');
      let ok = false;
      if (localStorage.getItem(tryKey) !== tag) {
        try { localStorage.setItem(tryKey, tag); } catch (e) {}
        ok = await autoBackup('vor-migration-' + tag);
        try { localStorage.removeItem(tryKey); } catch (e) {}
      }
      if (!ok) setTimeout(() => toast('Sicherung vor dem Update nicht möglich – bitte in den Einstellungen „Backup exportieren“'), 1500);
    }
  }
  if (!TRACKS.length) {
    for (const t of DEFAULT_TRACKS) {
      await DB.put('tracks', newDefaultTrack(t));
    }
    TRACKS = await DB.all('tracks');
  }
  const d = await DB.get('meta', 'driver'); DRIVER = d ? d.v : '';
  const ks = await DB.get('meta', 'sketch'); SKETCH = ks ? ks.v : null;
  const bs0 = await DB.get('meta', 'basics'); BASICS = (bs0 && cleanBasics(bs0.v)) || {};
  // Ohne eigene Auswahl gelten die Vermessungsfelder als markiert (Steffens Auswahl, v2.13).
  // Wer selbst Sterne setzt oder alle entfernt, hat einen gespeicherten Eintrag – der gilt dann.
  const rel = await DB.get('meta', 'relevant'); RELEVANT = new Set(rel ? rel.v : REL_DEFAULT);
  RELSAVED = !!rel;
  const ras = await DB.get('meta', 'raster'); RASTER = ras ? ras.v : null;
  const gr = await DB.get('meta', 'grid2'); if (gr) GRID = Object.assign({}, SNIPER_GRID_DEFAULT, gr.v);
  // Exakte Koordinaten aus den .otrack-Dateien übernehmen, fehlende Strecken ergänzen
  const tv = await DB.get('meta', 'tracks_v3');
  if (!tv) {
    const alt = TRACKS.find(t => t.name === 'Kerpen (Erftlandring)');
    if (alt) { alt.name = 'Kerpen'; await DB.put('tracks', alt); }
    TRACKS = await DB.all('tracks');
    // nur die ursprünglichen .otrack-Strecken: die Datenbank-Strecken (src) legt tracks_v6 behutsam an
    for (const d of DEFAULT_TRACKS.filter(x => x.src !== 'ltdb')) {
      const ex = TRACKS.find(t => t.name === d.name);
      if (ex) {
        ex.lat = d.lat; ex.lon = d.lon; ex.approx = false; ex.pts = d.pts || [];
        await DB.put('tracks', ex);
      } else {
        await DB.put('tracks', newDefaultTrack(d));
      }
    }
    await DB.put('meta', { k: 'tracks_v3', v: 1 });
    TRACKS = await DB.all('tracks');
  }

  // v4: Betreiber-Notizen (z.B. Streckenlaenge) nachtragen. Eine vom Nutzer
  // selbst geschriebene Notiz wird nicht ueberschrieben.
  // v5 wiederholt v4, weil mit Oschersleben eine weitere Betreiber-Notiz
  // dazugekommen ist. Geraete, auf denen v4 schon gelaufen ist, holen sie so nach.
  const tv4 = await DB.get('meta', 'tracks_v5');
  if (!tv4) {
    for (const d of DEFAULT_TRACKS) {
      if (!d.note) continue;
      const ex = TRACKS.find(t => t.name === d.name);
      if (ex && !ex.note) { ex.note = d.note; await DB.put('tracks', ex); }
    }
    await DB.put('meta', { k: 'tracks_v5', v: 1 });
    TRACKS = await DB.all('tracks');
  }

  // v6 (v2.16): 44 weitere Strecken aus einer Laptimer-Streckendatenbank (DE/IT/BE) und
  // das Land (country) für den Länderfilter. Nur ergänzen, nie überschreiben:
  // country nur, wenn leer; pts nur, wenn leer; eigene Fotos, Notizen, Kurven,
  // Sektoren und selbst angelegte Strecken bleiben, wie sie sind. Liegt schon eine
  // eigene Strecke an derselben Stelle (< 1 km), wird keine zweite angelegt. Alte
  // Standardstrecken, die der Nutzer gelöscht hat, werden nicht wieder angelegt.
  const tv6 = await DB.get('meta', 'tracks_v6');
  if (!tv6) {
    TRACKS = await DB.all('tracks');
    for (const d of DEFAULT_TRACKS) {
      // eigene Strecke an derselben Bahn: GPS oft im Fahrerlager gesetzt, daher 1 km
      // (die nächsten zwei Standardstrecken liegen > 3 km auseinander)
      const same = TRACKS.find(t => trackKey(t.name) === trackKey(d.name) && nearDefault(t, d, 2))
        || TRACKS.find(t => nearDefault(t, d, 1) && typeof t.lat === 'number' && !t.approx);
      if (same) {
        if (fillFromDefault(same, d)) await DB.put('tracks', same);
      } else if (d.src === 'ltdb') {
        // nur die neuen Strecken anlegen – eine früher selbst gelöschte alte Standardstrecke kommt nicht zurück
        const t = newDefaultTrack(d); await DB.put('tracks', t); TRACKS.push(t);
      }
    }
    await DB.put('meta', { k: 'tracks_v6', v: 1 });
    TRACKS = await DB.all('tracks');
  }
  { const cc = await DB.get('meta', 'trackCountry'); TRACK_CC = cc ? cc.v : ''; }

  // Layouts einsetzen. v2: aus GPS-Aufzeichnungen erzeugte, maßstabsgetreue
  // Layouts ersetzen die alten nachgezeichneten. Eigene Fotos (JPEG/PNG)
  // bleiben unangetastet – ersetzt wird nur, was leer oder ein erzeugtes SVG ist.
  const lv = await DB.get('meta', 'layouts_v3');   // v3: Oschersleben dazu
  if (!lv) {
    for (const t of TRACKS) {
      if (!LAYOUTS[t.name]) continue;
      if (isOwnMade(t.img)) continue;                                // Foto oder selbst erzeugtes Layout
      if (isUserImg(t.img)) await withTrackLock(async () => {         // Herkunft unklar: vor dem Ersetzen aufheben
        const log = await mergeLog(); setAsideImg(log, t.id, t.img); await DB.put('meta', { k: 'tracks_merged', v: log });
      });
      t.img = LAYOUTS[t.name];
      await DB.put('tracks', t);
    }
    await DB.put('meta', { k: 'layouts_v3', v: 1 });
    TRACKS = await DB.all('tracks');
  }
  // v4 (v2.16): 48 Layouts aus OpenStreetMap (tools/osm_layouts.py) für Strecken, die
  // bisher keins hatten. Strenger als v3: gesetzt wird NUR, wenn die Strecke gar kein
  // Bild und keine Bildmarker hat – eigene Fotos und selbst aus Laptimer-Dateien erzeugte Layouts (ebenfalls
  // SVG) bleiben unangetastet. Zuordnung über Name + Lage (≤ 2 km), damit eine gleich
  // benannte Strecke woanders kein fremdes Layout bekommt. Neuinstallationen bekommen
  // die Layouts schon über newDefaultTrack/layouts_v3.
  const lv4 = await DB.get('meta', 'layouts_v4');
  if (!lv4) {
    for (const t of TRACKS) {
      if (t.img) continue;
      // Kurven/Sektorpunkte mit Bildposition gehören zu einem früheren (gelöschten) Bild –
      // auf dem OSM-Layout lägen sie an falschen Stellen. Solche Strecken nicht anfassen.
      if ((t.corners || []).some(c => c.x !== undefined) || (t.sectors || []).length) continue;
      const d = DEFAULT_TRACKS.find(x => LAYOUTS[x.name] && trackKey(x.name) === trackKey(t.name) && nearDefault(t, x, 2));
      if (!d) continue;
      t.img = LAYOUTS[d.name];
      await DB.put('tracks', t);
    }
    await DB.put('meta', { k: 'layouts_v4', v: 1 });
    TRACKS = await DB.all('tracks');
  }
  // v7 (v2.16): vor dem ersten Zusammenführen über die Koordinate eigene Strecken schützen
  if (!(await DB.get('meta', 'tracks_v7'))) {
    for (const t of await DB.all('tracks')) if (protectOwnTracks([t])) await DB.put('tracks', t);
    await DB.put('meta', { k: 'tracks_v7', v: 1 });
    TRACKS = await DB.all('tracks');
  }
  // Doppelte Strecken bei jedem Start zusammenführen (kostet nichts, wenn keine da sind)
  if (window.Cloud && Cloud.loadState) await Cloud.loadState().catch(() => {});   // „schon in der Cloud“ zählt beim Zusammenführen
  // v8: eigene Bilder retten, die 2.16.0 beim Zusammenlegen verdrängt hat (vor neuem Zusammenlegen)
  if (!(await DB.get('meta', 'tracks_v8'))) {
    await repairMergedImgs();
    await DB.put('meta', { k: 'tracks_v8', v: 1 });
    TRACKS = await DB.all('tracks');
  }
  const mergedTracks = await dedupeTracks();
  // v5 (v2.16): nach dem Zusammenführen noch einmal Layouts setzen. Erfasst zusätzlich
  // eigene Strecken, die nur über die Koordinate zu einer Standardstrecke gehören, und
  // Strecken mit leerem/kaputtem Bildfeld (kein data:-Bild). Eigene Fotos, eigene SVGs
  // und Strecken mit Markern eines früheren Bildes bleiben – wie bei v4.
  if (!(await DB.get('meta', 'layouts_v5'))) {
    await fillLayouts();
    await DB.put('meta', { k: 'layouts_v5', v: 1 });
  }
  // sync_v1 (Cloud-Sicherung): jeder Datensatz der gesicherten Stores braucht updatedAt für den
  // Abgleich zwischen Geräten. Nur fehlende Werte nachtragen (createdAt/created, sonst 1 = „alt“),
  // sonst nichts anfassen – Inhalte, Fotos und Notizen bleiben unverändert. Löschmarken entstehen
  // erst ab jetzt beim Löschen (db.js).
  if (!(await DB.get('meta', 'sync_v1'))) {
    for (const st of DB.SYNC_STORES) for (const r of await DB.rawAll(st)) {
      if (r && r.id && !(typeof r.updatedAt === 'number' && r.updatedAt > 0)) {
        r.updatedAt = (typeof r.createdAt === 'number' && r.createdAt) || (typeof r.created === 'number' && r.created) || 1;
        await DB.rawPut(st, r);
      }
    }
    // auch die abgeglichenen Einstellungen (Fahrer, Checkliste, Sterne, Raster, Skizze)
    for (const k of DB.SYNC_META) {
      const m = await DB.rawGet('meta', k);
      if (m && !(typeof m.updatedAt === 'number' && m.updatedAt > 0)) { m.updatedAt = 1; await DB.rawPut('meta', m); }
    }
    await DB.put('meta', { k: 'sync_v1', v: 1 });
  }
  $('#x_driver').value = DRIVER;
  renderBasics(); foldBasics();
  await loadWiki();
  buildSetupForm();
  buildWeatherForm();
  await loadSessions();
  fillTrackFilter();
  // Sternfilter automatisch an, wenn Felder markiert sind (E)
  // nur bei eigener Auswahl – die Standard-Sterne sollen beim ersten Start nicht alles andere ausblenden
  if (RELSAVED && RELEVANT.size > 0) { RELONLY = true; applyRelFilter(); }
  const dr = await DB.get('meta', 'draft'); DRAFT = dr ? dr.v : null;
  CLOUD_HINT_OFF = !!(await DB.get('meta', 'cloudhint_off'));
  const rescued = await migrateDraft();             // v2.7.2: Entwürfe gibt es nicht mehr
  if (rescued) await loadSessions();
  renderSessions();
  renderStart();
  show('start', false);
  toastMerged(mergedTracks);
  if (rescued) toast('Ungespeicherter Entwurf ' + rescued + ' als Session gesichert');
  startAutosave();
  if (window.Cloud) Cloud.start();       // Cloud-Sicherung/Bestenliste: nur wenn eingeschaltet (cloud.js)
})();

/* ---------- Automatische Sicherung (seit 2.17-dev) ----------
   Vor jeder neuen Migration und vor dem ersten Cloud-Abgleich eine vollständige Sicherung im
   Format von „Backup exportieren“. In der App als Datei im App-Ordner
   (Android/data/com.kartlab.app[.dev]/files/Sicherungen, die neuesten 10), im Browser im
   localStorage (nur die letzte). Wiederherstellen: Einstellungen → Daten → „Automatische Sicherungen“.
   Rückgabe: true, wenn geschrieben. */
const MIGRATION_FLAGS = ['tracks_v3', 'tracks_v5', 'tracks_v6', 'layouts_v3', 'layouts_v4', 'layouts_v5', 'tracks_v7', 'tracks_v8', 'sync_v1', 'wiki_text_v4', 'wiki_reg_v2', 'wiki_regen_v2'];
async function backupFromDb() {
  // wie fullBackup, liest aber alles aus der Datenbank (beim Start sind die Variablen noch leer)
  const mv = async k => { const m = await DB.get('meta', k); return m ? m.v : undefined; };
  return JSON.stringify({
    app: 'kartlab', version: 1, exported: new Date().toISOString(), auto: true,
    tracks: await DB.all('tracks'), sessions: await DB.all('sessions'), baselines: await DB.all('baselines'), wiki: await DB.all('wiki'),
    driver: (await mv('driver')) || '', checklist: await mv('checklist'), relevant: await mv('relevant'), basics: await mv('basics'),
    spiel: window.Spiel ? await Spiel.exportRecords() : undefined,
    ...(await rescueExport())
  });
}
async function autoBackup(reason) {
  try {
    const txt = await backupFromDb();
    const d = new Date();
    const name = 'kartlab-auto-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds())
      + '-' + String(reason || 'sicherung').replace(/[^a-z0-9-]/gi, '').slice(0, 60) + '.json';
    if (window.Android && window.Android.appendAutoBackup) {
      // in Stücken von ~1 Mio. Zeichen schreiben (nie ein Ersatzzeichen-Paar trennen)
      const STEP = 1000000;
      for (let i = 0, first = true; i < txt.length; first = false) {
        let j = Math.min(txt.length, i + STEP);
        const c = txt.charCodeAt(j - 1); if (j < txt.length && c >= 0xD800 && c <= 0xDBFF) j--;
        if (!window.Android.appendAutoBackup(name, txt.slice(i, j), first)) return false;
        i = j;
      }
      return !!window.Android.finishAutoBackup(name);
    }
    try { localStorage.setItem('kl_autobackup', JSON.stringify({ name, txt })); return true; } catch (e) { return false; }
  } catch (e) { console.warn('Automatische Sicherung', e); return false; }
}
async function restoreAutoBackup() {
  let list = [];
  if (window.Android && window.Android.listAutoBackups) { try { list = JSON.parse(window.Android.listAutoBackups()) || []; } catch (e) { list = []; } }
  else { try { const x = JSON.parse(localStorage.getItem('kl_autobackup') || 'null'); if (x) list = [{ name: x.name, size: x.txt.length }]; } catch (e) {} }
  if (!list.length) { infoSheet('Automatische Sicherungen', [], 'Noch keine vorhanden. Sie entstehen vor jedem App-Update mit Datenänderung' + (window.Cloud && Cloud.allowed() ? ' und vor dem ersten Cloud-Abgleich.' : '.')); return; }
  const i = await pickSheet('Automatische Sicherung importieren', 'Nichts wird gelöscht: vorhandene Einträge bekommen den Stand der Sicherung, neue kommen dazu.',
    list.slice(0, 10).map(x => ({ label: String(x.name).replace(/^kartlab-auto-/, '').replace(/\.json$/, ''), sub: Math.round((x.size || 0) / 1024) + ' kB' })));
  if (i === null || i === undefined) return;
  let txt = null;
  if (window.Android && window.Android.readAutoBackupChunk) {
    // stückweise lesen, Bytes sammeln, einmal als UTF-8 dekodieren
    const parts = []; let off = 0, total = 0;
    for (;;) {
      const b = window.Android.readAutoBackupChunk(list[i].name, off);
      if (b === null || b === undefined) { parts.length = 0; break; }
      if (b === '') break;
      const bin = atob(b), u = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
      parts.push(u); off += u.length; total += u.length;
    }
    if (parts.length) {
      const all = new Uint8Array(total); let p = 0;
      for (const u of parts) { all.set(u, p); p += u.length; }
      txt = new TextDecoder().decode(all);
    }
  }
  else { try { txt = JSON.parse(localStorage.getItem('kl_autobackup')).txt; } catch (e) {} }
  if (!txt) { $('#x_status').textContent = 'Sicherung konnte nicht gelesen werden.'; return; }
  await doImport(txt).catch(importFailed);
}

/* Nach einem Abgleich aus der Cloud: neue Standardstrecken/Wiki-Einträge eines anderen Geräts
   mit der vorhandenen Dubletten-Zusammenführung behandeln und die Anzeige auffrischen.
   Rückgabe: Liste der zusammengeführten Strecken (für die Meldung). */
async function afterCloudPull() {
  await restoreDefaultCountries();
  const merged = await dedupeTracks();
  await fillLayouts();
  TRACKS = await DB.all('tracks');
  await loadWiki();
  // abgeglichene Einstellungen (db.js SYNC_META) neu einlesen
  const d = await DB.get('meta', 'driver');
  const ownDrv = basicsEdits().some(x => x[0].id === 'x_driver');   // Eingetipptes, noch nicht Gespeichertes bleibt stehen
  DRIVER = d ? d.v : DRIVER; if (!ownDrv) $('#x_driver').value = DRIVER; basicsHead();
  const ks = await DB.get('meta', 'sketch'); if (ks) SKETCH = ks.v;
  const bs1 = await DB.get('meta', 'basics'); const nb = bs1 && cleanBasics(bs1.v);
  // nur bei neuen Werten neu zeichnen; was gerade im Formular eingetippt wird, danach wieder einsetzen
  if (nb && BASIC_KEYS.some(k => nb[k] !== BASICS[k])) {
    const mine = basicsEdits().filter(x => x[0].dataset.basic).map(x => [x[0].dataset.basic, x[1]]);
    BASICS = nb; renderBasics();
    mine.forEach(([k, v]) => { $('#x_basics [data-basic="' + k + '"]').value = v; }); basicsHead();
  }
  const rel = await DB.get('meta', 'relevant'); if (rel) { RELEVANT = new Set(rel.v); RELSAVED = true; }
  const gr = await DB.get('meta', 'grid2'); if (gr) GRID = Object.assign({}, SNIPER_GRID_DEFAULT, gr.v);
  const ck = await DB.get('meta', 'checklist'); const cl = ck ? cleanChecklist(ck.v) : null; if (cl) CHECK_ITEMS = cl;
  await loadSessions();
  // offene, gespeicherte Session nur nachziehen, wenn hier nichts ungespeichert ist
  if (CUR && CUR._saved && !DIRTY) {
    const fresh = await DB.get('sessions', CUR.id);
    if (fresh && fresh.updatedAt !== CUR.updatedAt) {
      fresh._saved = true; CUR = fresh; LASTSNAP = snapOf(CUR);
      fillForm(); renderDrivers(); renderLaps(); renderCornerFeedback();
    }
  }
  if (CUR) renderTurnBar();                    // Turn auf einem anderen Gerät angelegt oder gelöscht
  fillTrackFilter(); renderSessions(); renderStart();
  return merged;
}

/* ---------- Startbildschirm ---------- */
let DRAFT = null;   // nicht gespeicherter Session-Entwurf

function draftLabel(d) {
  if (!d) return '';
  const t = TRACKS.find(x => x.id === d.trackId);
  return (t ? t.name : 'Session') + ' \u00b7 ' + deDate(d.date);
}
/* Hinweis „Du bist noch nicht angemeldet“ (Wunsch Steffen, 24.12.2026): Die Cloud war nur in den Einstellungen zu
   finden. Der Knopf führt nur dorthin, eingeschaltet wird nichts. × blendet dauerhaft aus; das merkt sich nur dieses
   Gerät (meta 'cloudhint_off': kein Abgleich, kein Backup). null = noch nicht gelesen, dann nichts zeigen. */
let CLOUD_HINT_OFF = null;
function renderCloudHint() {
  $('#st_cloud').hidden = !(CLOUD_HINT_OFF === false && window.Cloud && Cloud.unused && Cloud.unused());
}
async function setCloudHintOff(off) {
  CLOUD_HINT_OFF = off; renderCloudHint();
  try { if (off) await DB.put('meta', { k: 'cloudhint_off', v: 1 }); else await DB.del('meta', 'cloudhint_off'); } catch (e) {}   // Speicher voll: gilt dann nur bis zum Neustart
}
$('#st_cloud_x').onclick = () => {
  // Doppeltipp: was unter den Finger nachrutscht („Weiter mit letzter Session“), kurz nicht auslösen
  const w = $('.startwrap'); w.style.pointerEvents = 'none'; setTimeout(() => { w.style.pointerEvents = ''; }, 400);
  setCloudHintOff(true); $('#st_new').focus({ preventScroll: true });
  toast('Ausgeblendet. Anmelden geht jederzeit in den Einstellungen', { label: 'Rückgängig', fn: () => setCloudHintOff(false) });
};
$('#st_cloud_go').onclick = async () => {
  show('settings'); refreshView('settings');
  await renderBases();                                  // Liste über der Karte erst füllen, sonst verrutscht das Ziel
  if ($('#view-settings').classList.contains('hidden')) return;
  $('#cl_card').scrollIntoView({ block: 'start' });
  $('#cl_head').focus({ preventScroll: true });         // Screenreader beginnt bei der Überschrift, nicht beim Einschalten
};
function renderStart() {
  renderCloudHint();
  const n = SESSIONS.length;
  const last = SESSIONS[0] || null;
  $('#st_last').textContent = last
    ? 'Letzte Session: ' + trackName(last.trackId) + ' \u00b7 ' + deDate(last.date)
    : 'Noch keine Session aufgezeichnet.';
  $('#st_open_sub').textContent = n ? (n + (n === 1 ? ' Session' : ' Sessions') + ' gespeichert') : 'noch keine vorhanden';

  const rb = $('#st_resume');
  if (last) {
    rb.classList.remove('hidden');
    rb.innerHTML = '';
    // gleiche Linien-Icon-Familie wie auf der Startseite
    rb.insertAdjacentHTML('beforeend', '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>');
    rb.appendChild(el('b', null, 'Weiter mit letzter Session'));
    rb.appendChild(el('small', null, trackName(last.trackId) + ' \u00b7 ' + deDate(last.date)));
    rb.onclick = () => openSession(last.id);
  } else {
    rb.classList.add('hidden');
    rb.onclick = null;
  }

  // Drei Kennzahlen
  const st = $('#st_stats'); st.innerHTML = '';
  const tracksUsed = new Set(SESSIONS.map(s => s.trackId).filter(Boolean)).size;
  const tile = (val, lab) => {
    const d = el('div', 'stile');
    d.appendChild(el('b', null, val));
    d.appendChild(el('small', null, lab));
    return d;
  };
  st.appendChild(tile(String(n), n === 1 ? 'Session' : 'Sessions'));
  st.appendChild(tile(String(tracksUsed), tracksUsed === 1 ? 'Strecke' : 'Strecken'));
  // Bestzeit über alle Strecken wäre ohne Aussage: Bestzeit an der Strecke der letzten Session (nur plausible Runden)
  const lt = last ? last.trackId : null; let bl = null;
  SESSIONS.forEach(s => { if (s.trackId === lt) { const b = bestOkOf(s); if (b !== null && (bl === null || b < bl)) bl = b; } });
  st.appendChild(tile(bl !== null ? fmtLap(bl) : '\u2013', bl !== null ? 'Beste · ' + trackName(lt).slice(0, 14) : 'Bestzeit'));
}
function goView(v) { stack = [v]; show(v, false); refreshView(v); }
$('#st_open').onclick = () => goView('sessions');
$('#st_new').onclick = () => newSessionAuto();
$('#st_cmp').onclick = () => goView('compare');
$('#st_wiki').onclick = () => { goView('tune'); switchTune('c'); };

/* ---------- Autosave: ein Speichermodell (seit v2.7.2) ----------
   Jede Session speichert sich selbst, sobald sich etwas ändert – auch eine neue.
   Es gibt keinen Entwurf und keinen Speichern-Knopf mehr. Bis v2.7.1 landete eine
   neue Session nur im einen Entwurf (meta 'draft'); "Neue Session" überschrieb ihn
   ohne Nachfrage, und Runden aus der Stoppuhr setzten kein DIRTY.
   Geändert ist, was sich im Inhalt unterscheidet (Schnappschuss-Vergleich):
   Aufklappen, Stoppuhr-Screen öffnen o. ä. legt deshalb keine leere Session an. */
let LASTSNAP = '';           // Inhalt beim letzten Speichern bzw. beim Öffnen
let SAVE_T = 0;              // Entprellung: kurz nach der letzten Änderung speichern
const SAVING = new Set();     // laufende Schreibvorgänge (Löschen wartet auf alle)
let TOUCHED = false;         // neue Session: hat der Nutzer schon etwas getan? Sonst nie anlegen
let SAVE_ERR_SHOWN = false;  // Fehlermeldung nur einmal je Fehlerserie
const SAVE_DELAY_MS = 800;
const snapOf = s => JSON.stringify(s, (k, v) => (k === '_saved' || k === 'updatedAt') ? undefined : v);
const inSessionUi = t => !!(t && t.closest && t.closest('#view-session, #view-watch'));

function markDirty(e, quiet) {
  // Eingaben in Einstellungen (Rechner-Zieldruck, Darstellung, Lautstärketasten) ändern die Session nicht
  if (e && e.target && e.target.closest && e.target.closest('[data-nodirty]')) return;
  // Eingaben in anderen Ansichten (Suche, Wiki, Strecke) gehören nicht zur offenen Session
  if (e && e.target && !inSessionUi(e.target)) return;
  if (!CUR) return;
  if (!quiet) saveState('busy');   // Antippen ohne Eingabe: Status nicht flackern lassen
  scheduleSave();
}
// Änderung ohne Ereignis (Lautstärketaste, Sektorzahl …): kurz danach sichern
function scheduleSave() {
  if (!CUR) return;
  DIRTY = true; TOUCHED = true;
  clearTimeout(SAVE_T);
  SAVE_T = setTimeout(() => autosave(false), SAVE_DELAY_MS);
}
document.addEventListener('input', markDirty, true);
document.addEventListener('change', markDirty, true);
// Antippen (Rundentaste, Kurvenbewertung, Fahrer, Sniper …) kann CUR ändern, ohne ein
// input-Ereignis auszulösen. Nach dem Klick (Bubble-Phase, Handler sind gelaufen) prüfen.
document.addEventListener('click', e => {
  if (!CUR) return;
  // Weg zum Zeitpunkt des Klicks: gilt auch, wenn der Handler den Knopf schon neu gezeichnet hat
  const path = e.composedPath ? e.composedPath() : [];
  const has = f => path.some(n => n && n.nodeType === 1 && f(n));
  const inside = has(n => n.id === 'view-session' || n.id === 'view-watch') || inSessionUi(e.target);
  if (!inside || has(n => n.tagName === 'SUMMARY' || (n.dataset && n.dataset.nodirty))) return;
  if (!CUR) return;
  DIRTY = true; TOUCHED = true;
  clearTimeout(SAVE_T);
  SAVE_T = setTimeout(() => autosave(false), SAVE_DELAY_MS);
});

// force = auch ohne DIRTY den Inhalt vergleichen (Ansichtswechsel, App im Hintergrund)
// für cloud.js: ID der gerade geöffneten Session (sonst null)
function openSessionId() { return CUR && CUR.id ? CUR.id : null; }
async function autosave(force) {
  if (!CUR || (!DIRTY && !force)) return;
  DIRTY = false;
  clearTimeout(SAVE_T);
  const snap = snapOf(CUR);
  if (snap === LASTSNAP) { saveState(); return; }
  // nur automatisch Befülltes (GPS-Strecke, Wetter) bei Verlassen während der Suche: nicht anlegen
  if (!CUR._saved && !TOUCHED) { saveState(); return; }
  const cur = CUR;
  const c = JSON.parse(snap); c.updatedAt = Date.now();
  try {
    const w = DB.put('sessions', c);
    SAVING.add(w);
    try { await w; } finally { SAVING.delete(w); }
  } catch (err) {
    // nichts still verlieren: Änderung bleibt offen, der Takt (3 s) versucht es erneut
    DIRTY = true;
    saveState('err');
    if (!SAVE_ERR_SHOWN) {
      SAVE_ERR_SHOWN = true;
      toast('Nicht gespeichert – Speicher voll? Fotos löschen oder Backup exportieren. Ich versuche es weiter.');
    }
    return false;
  }
  SAVE_ERR_SHOWN = false;
  LASTSNAP = snap;                       // erst nach erfolgreichem Schreiben
  if (CUR !== cur) return;               // inzwischen gelöscht oder andere Session offen
  CUR.updatedAt = c.updatedAt;
  const first = !CUR._saved;
  CUR._saved = true;
  // Liste im Speicher nachziehen statt alles neu zu lesen (Fotos machen das teuer)
  const i = SESSIONS.findIndex(s => s.id === c.id);
  if (i >= 0) SESSIONS[i] = c; else SESSIONS.push(c);
  SESSIONS.sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
  if (first) $('#s_del').classList.remove('hidden');
  // Zurück zur Liste/zum Start: Ansicht zeigt sonst noch den alten Stand
  if (!$('#view-start').classList.contains('hidden')) renderStart();
  if (!$('#view-sessions').classList.contains('hidden')) renderSessions();
  saveState();
}
/* Status oben rechts: "Neu" (noch nichts eingetragen), "Speichert …", "Gespeichert ✓".
   Nur in Session und Stoppuhr sichtbar. */
function saveState(mode) {
  const s = $('#saveState'); if (!s) return;
  const on = !!CUR && (!$('#view-session').classList.contains('hidden') || !$('#view-watch').classList.contains('hidden'));
  s.classList.toggle('hidden', !on);
  if (!on) return;
  if (mode === 'busy') { s.textContent = 'Speichert …'; s.className = 'savest busy'; return; }
  if (mode === 'err') { s.textContent = 'Nicht gespeichert!'; s.className = 'savest err'; return; }
  if (DIRTY && s.classList.contains('err')) return;   // Fehlerhinweis stehen lassen, bis es klappt
  if (CUR._saved) { s.textContent = 'Gespeichert ✓'; s.className = 'savest ok'; }
  else { s.textContent = 'Neu'; s.className = 'savest'; }
}
// Baseline für eine neue Session nach dem automatischen Befüllen (Strecke, Wetter):
// Das zählt noch nicht als Eingabe, sonst entstünde bei jedem Antippen eine Session.
function resetBaseline() {
  if (CUR && !CUR._saved && !DIRTY) { LASTSNAP = snapOf(CUR); saveState(); }
}
async function clearDraft() {
  DRAFT = null;
  await DB.put('meta', { k: 'draft', v: null });
}
/* Migration v2.7.2: Ein Entwurf aus älteren Versionen wird einmalig als normale Session
   gesichert, damit nichts verloren geht. Gibt das Label zurück (für die Meldung). */
async function migrateDraft() {
  try {
    if (!DRAFT || !DRAFT.id) { if (DRAFT) await clearDraft(); return ''; }
    const d = JSON.parse(JSON.stringify(DRAFT)); delete d._saved;
    const label = draftLabel(d);
    if (!(await DB.get('sessions', d.id))) { d.updatedAt = Date.now(); await DB.put('sessions', d); }
    await clearDraft();                  // erst nach erfolgreichem Sichern leeren
    return label;
  } catch (e) {
    DRAFT = null;                        // Entwurf bleibt in meta.draft liegen, Start läuft weiter
    return '';
  }
}
function startAutosave() {
  setInterval(() => { autosave(false); }, AUTOSAVE_MS);
  window.addEventListener('pagehide', () => { autosave(true); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) autosave(true); });
}

/* ---------- Streckenfilter der Sessionliste (D) ---------- */
/* Mit 64 Standardstrecken listet der Filter nur Strecken, zu denen es Sessions gibt
   (plus die gerade gewählte). Sind Sessions aus mehreren Ländern da, kommt je Land
   ein Eintrag „Alle in …“ dazu (Wert 'cc:XX'). */
function fillTrackFilter() {
  const sel = $('#sessTrack');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '';
  sel.appendChild(new Option('Alle Strecken', ''));
  const used = new Set(SESSIONS.map(s => s.trackId));
  const tr = TRACKS.filter(t => used.has(t.id) || t.id === cur);
  const ccs = [...new Set(tr.map(t => t.country || ''))];
  if (ccs.length > 1) ccs.sort(ccOrder).forEach(c => {
    const n = SESSIONS.filter(s => (trackById(s.trackId).country || '') === c).length;
    sel.appendChild(new Option(ccLabel(c) + ' – alle (' + n + ')', 'cc:' + c));
  });
  appendTrackOptions(sel, tr);
  sel.value = cur || '';
  if (sel.value !== (cur || '')) sel.value = '';
}

/* ---------- Länder (Streckenfilter) ---------- */
let TRACK_CC = '';        // gewählter Länderfilter der Streckenliste ('' = alle, '-' = ohne Land), in meta 'trackCountry'
const ccOrder = (a, b) => {
  const k = Object.keys(COUNTRIES), ia = k.indexOf(a), ib = k.indexOf(b);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
};
// unbekannter Code (z.B. aus dem Backup einer späteren Version): Code selbst zeigen
const ccLabel = c => COUNTRIES[c] ? COUNTRIES[c].flag + ' ' + COUNTRIES[c].name : (c && c !== '-' ? c : 'Ohne Land');
const trackById = id => TRACKS.find(t => t.id === id) || {};
/* Strecken alphabetisch einhängen; aus mehreren Ländern: je Land eine Gruppe,
   das Land first (z.B. das der aktuellen Strecke) zuerst */
function appendTrackOptions(sel, tracks, first) {
  const sorted = tracks.slice().sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const order = (a, b) => (first !== undefined ? (b === first) - (a === first) : 0) || ccOrder(a, b);
  const ccs = [...new Set(sorted.map(t => t.country || ''))].sort(order);
  if (ccs.length < 2) { sorted.forEach(t => sel.appendChild(new Option(t.name, t.id))); return; }
  ccs.forEach(c => {
    const g = document.createElement('optgroup'); g.label = ccLabel(c);
    sorted.filter(t => (t.country || '') === c).forEach(t => g.appendChild(new Option(t.name, t.id)));
    sel.appendChild(g);
  });
}
/* Streckenauswahl der Session: alle Strecken, nach Land gruppiert, Land der aktuellen Strecke zuerst */
function fillTrackSelect(sel, curId) {
  sel.innerHTML = '';
  appendTrackOptions(sel, TRACKS, trackById(curId).country || '');
}

/* ---------- Lazy Thumbnails (C) ---------- */
const THUMB_OBS = ('IntersectionObserver' in window) ? new IntersectionObserver(es => {
  es.forEach(e => {
    if (!e.isIntersecting) return;
    const d = e.target;
    THUMB_OBS.unobserve(d);
    const src = d.dataset.src;
    if (!src) return;
    const img = new Image();
    img.src = src; img.alt = '';
    d.innerHTML = ''; d.appendChild(img);
  });
}, { rootMargin: '200px' }) : null;

function lazyThumb(src) {
  const d = el('div', 'thumb');
  if (!src) { d.classList.add('nolayout'); return d; }
  d.dataset.src = src;
  if (THUMB_OBS) THUMB_OBS.observe(d);
  else { const i = new Image(); i.src = src; d.appendChild(i); }
  return d;
}

async function loadSessions() {
  SESSIONS = await DB.all('sessions');
  SESSIONS.sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
}
const trackName = id => { const t = TRACKS.find(t => t.id === id); return t ? t.name : '–'; };

/* ---------- Testtag und Turns (seit 2.17) ----------
   Ein Testtag hat mehrere Turns (Ausfahrten), jeder Turn ist eine Session.
   Neue Felder je Session, beide optional: tStart / tEnd – Uhrzeit Start und Ende des Turns
   (HH:MM, im Hintergrund gesetzt). Der Testtag wird aus Datum, Strecke und Fahrer abgeleitet:
   korrigiert man eines davon, wandert der Turn mit (QS 22.12.2026).
   Neues optionales Feld day (seit Steffens DEV-Test 22.12.2026): „Neue Session“ legt eine
   eigene Kennung an, damit sie Turn 1 eines neuen Testtags ist und nicht Turn 5 der Turns,
   die am selben Tag auf derselben Strecke schon da sind. „Turn beenden“ und „+“ übernehmen
   die Kennung. Datum, Strecke und Fahrer gehören weiter zum Schlüssel (Korrektur wandert mit).
   Migration ohne Schreiben: Sessions von vor 2.17 bleiben unverändert in der Datenbank
   (kein neuer Zeitstempel, kein Cloud-Abgleich aller Sessions). Ohne day gelten Sessions
   mit gleichem Datum, gleicher Strecke und gleichem Fahrer als ein Testtag; eine einzelne
   alte Session ist damit Turn 1. Die Turn-Nummer wird aus der Reihenfolge (Datum, Uhrzeit,
   Anlage) berechnet und nicht gespeichert, damit Löschen keine Lücken hinterlässt.
   Die Felder bleiben in der eigenen Sicherung; pooldata.js teilt sie nicht (feste Feldliste). */
function dayKey(s) {
  if (!s) return '';
  const base = (s.date || '') + '|' + (s.trackId || '') + '|' + String(s.driver || '').trim().toLowerCase();
  return (s.day ? 'day|' + String(s.day) + '|' : 'auto|') + base;
}
function turnOrder(a, b) {
  return ((a.date || '') + (a.time || '')).localeCompare((b.date || '') + (b.time || '')) || ((a.createdAt || 0) - (b.createdAt || 0));
}
// alle Turns des Testtags von s, s selbst im aktuellen Stand (offene Session)
function dayTurns(s) {
  if (!s) return [];
  const k = dayKey(s);
  // Konfliktkopien der Cloud sind keine eigenen Turns
  const list = SESSIONS.filter(x => x && x.id !== s.id && !x.conflictCopy && dayKey(x) === k);
  list.push(s);
  return list.sort(turnOrder);
}
function turnNo(s) { return dayTurns(s).findIndex(x => x.id === s.id) + 1; }
// Turn-Nummern aller Sessions auf einmal (CSV: sonst für jede Zeile neu gerechnet)
function turnMap() {
  const by = {}, out = {};
  SESSIONS.forEach(s => { if (s.conflictCopy) return; const k = dayKey(s); (by[k] = by[k] || []).push(s); });
  Object.keys(by).forEach(k => by[k].sort(turnOrder).forEach((s, i) => { out[s.id] = i + 1; }));
  return out;
}
// Sichern vor Turnwechsel/-anlage. false = Speichern ist gescheitert, dann bleibt alles, wie es ist
async function saveOrStay() {
  // Nur ein echter Schreibfehler zählt. DIRTY taugt dafür nicht: derselbe Klick setzt es über den Klick-Lauscher
  // am Dokument, während hier noch geschrieben wird (QS 22.12.2026: „Turn beenden“ meldete „Speicher voll“).
  // Kommt während des Schreibens etwas dazu (Runde über die Lautstärketaste), wird noch einmal gesichert.
  for (let i = 0; i < 3; i++) {
    if (await autosave(true) === false) break;
    if (!CUR || !(CUR._saved || TOUCHED) || snapOf(CUR) === LASTSNAP) return true;
  }
  toast('Nicht gespeichert – Speicher voll? Fotos löschen oder Backup exportieren, dann noch einmal tippen.');
  return false;
}
// Gemessen, nicht eingestellt: gehört zum gefahrenen Turn und wandert nicht in den nächsten (auch nicht in Kopien)
const MEASURED = ['p_hot', 't_tyre', 'water_temp', 'egt', 'rpm_max'];
// Reifenrunden des Satzes; „neu“ = 0, auch wenn im ausgeblendeten Feld noch der Wert des alten Satzes steht
const tyreLaps = set => (set.tyre_new === 'neu' ? 0 : num(set.tyre_laps) || 0);
function dropMeasured(c, src) {
  c.setup = c.setup || {};
  MEASURED.forEach(k => { delete c.setup[k]; });
  delete c._photoStubs;                                // Fotos des Vorturns auf einem anderen Gerät
  if (src.date !== c.date) c.weather = {};             // anderer Tag, anderes Wetter
}
// Wetter für einen Turn, der ohne Wetter startet: wie bei „Neue Session“, ohne darauf zu warten
function weatherForTurn(src) {
  const me = CUR; if (!me || src.date === me.date) return;
  // nur leere Felder füllen: inzwischen selbst eingetragene Werte bleiben (QS 22.12.2026)
  fetchWeather(null, true).then(ok => { if (ok && CUR === me) scheduleSave(); }, () => {});
}
let TURN_BUSY = false;                                 // zweiter schneller Tipp legt keinen zweiten Turn an
function prevTurn(s) { const L = dayTurns(s), i = L.findIndex(x => x.id === s.id); return i > 0 ? L[i - 1] : null; }
// kurze, gleichbleibende Kennung für die CSV (statt des langen Schlüssels)
function dayId(s) {
  const k = dayKey(s); let h = 5381;
  for (let i = 0; i < k.length; i++) h = ((h * 33) ^ k.charCodeAt(i)) >>> 0;
  return 'T' + h.toString(36).toUpperCase();
}
const lapOk = v => typeof v === 'number' && isFinite(v) && v > 0;
/* Plausible Runden (Steffen, 22.12.2026: „Rundenzeiten unter 30 Sekunden sind unrealistisch“).
   Kürzere Zeiten sind Fehltipps an der Stoppuhr: Sie bleiben gespeichert und sichtbar, zählen aber nicht für
   Bestzeiten, Auswertung, Vergleich, Export-Bestwerte und geteilte Setups. Ausnahme sehr kurze Strecken: Liegt die
   Referenzzeit (cloud.js, REF_TIMES) unter 33 s, gilt 70 % davon (z. B. Niederkrüchten 20,3 s → 14,2 s).
   Eigene Strecken ohne Referenz (z. B. Halle): Liegen die meisten Runden (Median, ab 3 Runden) unter 30 s, ist die
   Strecke wirklich so kurz – dann gilt 70 % des Medians. Ein Fehltipp ist ein Ausreißer, nie die Mehrheit. */
const LAP_MIN = 30;
function lapMinFor(trackId, laps) {
  const t = trackId ? TRACKS.find(x => x.id === trackId) : null;
  const r = (t && window.Cloud && typeof Cloud.refFor === 'function') ? Cloud.refFor(t.name) : null;
  if (r && r > 0) return r < LAP_MIN * 1.1 ? r * 0.7 : LAP_MIN;
  let L = (laps || []).filter(lapOk);
  // wenige eigene Runden: andere Sessions derselben Strecke dazunehmen (erste Ausfahrt auf der Hallenbahn)
  if (L.length < 3 && trackId && L.some(v => v < LAP_MIN)) SESSIONS.forEach(x => { if (x && x.trackId === trackId) L = L.concat((x.laps || []).filter(lapOk)); });
  L.sort((a, b) => a - b);
  if (L.length >= 3) {
    const med = L.length % 2 ? L[(L.length - 1) / 2] : (L[L.length / 2 - 1] + L[L.length / 2]) / 2;
    if (med < LAP_MIN) return Math.max(med * 0.7, 5);
  }
  return LAP_MIN;
}
function okLapsOf(s, laps) {
  const L = Array.isArray(laps) ? laps : (s && Array.isArray(s.laps) ? s.laps : []);   // auch als map()-Rückruf sicher
  const m = lapMinFor(s && s.trackId, L);
  return L.filter(v => lapOk(v) && v >= m);
}
function bestOkOf(s, laps) { const L = okLapsOf(s, laps); return L.length ? Math.min.apply(null, L) : null; }
// Idealrunde aus den eigenen besten Sektoren (häufigste Sektorzahl, Ausreißer unter halbem Median raus)
function idealOf(s) {
  const sl = (Array.isArray(s.secLaps) ? s.secLaps : []).filter(a => Array.isArray(a) && a.length > 1 && a.every(v => Number.isFinite(v) && v > 0));
  if (sl.length < 2) return null;
  const cnt = {}; sl.forEach(a => { cnt[a.length] = (cnt[a.length] || 0) + 1; });
  const ns = +Object.keys(cnt).sort((x, y) => cnt[y] - cnt[x])[0];
  const same = sl.filter(a => a.length === ns);
  const med = k => { const v = same.map(a => a[k]).sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
  const meds = same[0].map((_, k) => med(k));
  const okl = same.filter(a => a.every((v, k) => v >= meds[k] * 0.5));
  if (okl.length < 2) return null;
  const bs = []; okl.forEach(a => a.forEach((v, k) => { if (bs[k] === undefined || v < bs[k]) bs[k] = v; }));
  return bs.reduce((a, b) => a + b, 0);
}
// Setup-Felder, die sich zum Vorturn geändert haben: [{ k, label }]
function setupDiff(a, b) {
  const out = [], va = (o, k) => String(getVal(o, k)).trim();
  SETUP_GROUPS.forEach(g => g.fields.forEach(f => {
    if (f.type === 'area' || f.k === 'rules') return;    // Notizen und Reglement sind keine Änderung am Kart
    const keys = f.type === 'quad' ? ['fl', 'fr', 'rl', 'rr'].map(c => f.k + '.' + c) : [f.k];
    if (f.k === 'tyre_laps' || MEASURED.includes(f.k)) return;   // zählt von selbst hoch bzw. Messwert
    if (f.k === 'tyre_new' && va(b, f.k) === 'neu' && va(a, f.k) === 'angefahren') return;   // automatisch nach Turn 1
    if (keys.some(k => va(a, k) !== va(b, k))) out.push({ k: f.k, label: f.label, grp: g.id });
  }));
  return out;
}
function renderChanges() {
  if (!CUR) return;
  const p = prevTurn(CUR);
  const diff = p ? setupDiff(CUR.setup || {}, p.setup || {}) : [];
  const keys = new Set(diff.map(d => d.k)), grps = new Set(diff.map(d => d.grp));
  $$('#setupGroups .fw').forEach(w => w.classList.toggle('chg', keys.has(w.dataset.fkey)));
  SETUP_GROUPS.forEach(g => { const d = $('#grp_' + g.id); if (d) d.classList.toggle('chg', grps.has(g.id)); });
  const n = p ? turnNo(p) : 0;
  $('#blick_sum').textContent = diff.length ? '● ' + diff.length + ' geändert zu T' + n : '';
  const info = $('#blick_info'); info.innerHTML = '';
  if (SKETCH === false) info.appendChild(el('div', 'hint', 'Die Skizze ist ausgeschaltet. Einschalten unter Einstellungen (Zahnrad) → Darstellung.'));
  if (diff.length) {
    const d = el('div', 'chglist');
    d.appendChild(el('b', null, 'Geändert zu Turn ' + n + ': '));
    d.appendChild(document.createTextNode(diff.map(x => x.label.replace(/\s*\(.*\)$/, '')).join(', ')));
    info.appendChild(d);
  }
}
function renderTurnBar() {
  const bar = $('#turnBar'); if (!bar || !CUR) return;
  bar.innerHTML = '';
  const L = dayTurns(CUR), me = L.findIndex(x => x.id === CUR.id);
  // Bestzeit je Turn (Steffen, 22.12.2026), bester Turn des Tages lila; offener Turn mit seinen aktuellen Runden
  const bt = L.map(s => bestOkOf(s.id === CUR.id ? CUR : s)), okB = bt.filter(v => v !== null);
  const dayBest = okB.length ? Math.min.apply(null, okB) : null;
  L.forEach((s, i) => {
    // bis 3 Turns ausgeschrieben, darüber kurz – aber alle Chips gleich (vorher „Turn 1“ neben „T2“)
    const top = L.length > 1 && bt[i] !== null && bt[i] === dayBest;
    const b = el('button', 'tchip' + (i === me ? ' on' : '') + (top ? ' top' : ''), (L.length <= 3 ? 'Turn ' : 'T') + (i + 1));
    if (bt[i] !== null) b.appendChild(el('small', null, fmtLap(bt[i])));
    b.type = 'button';
    if (i === me) b.setAttribute('aria-current', 'true');
    else b.onclick = async () => { if (await saveOrStay()) openSession(s.id); };
    b.setAttribute('aria-label', 'Turn ' + (i + 1) + (s.tStart || s.time ? ', ' + (s.tStart || s.time) : '') + (bt[i] !== null ? ', Bestzeit ' + fmtLap(bt[i]) : '') + (top ? ', bester Turn' : ''));
    bar.appendChild(b);
  });
  const sum = $('#meta_sum');
  if (sum) sum.textContent = [trackName(CUR.trackId), deDate(CUR.date), CUR.driver || ''].filter(Boolean).join(' · ');
  const last = me === L.length - 1, today = CUR.date === todayISO();
  // „+“ nur an einem heutigen Testtag: In einer alten Session legte es sonst ohne Rückfrage einen neuen Testtag an.
  // Dort übernimmt die Leiste unten („Heute neuen Testtag starten“) mit klarer Beschriftung.
  if (today) {
    const add = el('button', 'tchip add', '+'); add.type = 'button';
    add.setAttribute('aria-label', last ? 'Turn ' + (me + 1) + ' beenden und Turn ' + (L.length + 1) + ' anlegen' : 'Neuen Turn mit dem Setup von Turn ' + (me + 1) + ' anlegen');
    add.onclick = endTurn;
    bar.appendChild(add);
  }
  $('#turnEnd b').textContent = !today ? 'Heute neuen Testtag starten' : (last ? 'Turn ' + (me + 1) + ' beenden' : 'Neuen Turn anlegen');
  $('#turnEnd small').textContent = !today ? 'mit dem Setup dieser Session' : (last ? 'Runden sichern, nächster Turn mit gleichem Setup' : 'mit dem Setup von Turn ' + (me + 1));
}
// Hauptaktion: Turn sichern (Ende-Zeit), dann nächsten Turn anbieten.
// Sessions vergangener Tage werden dabei nicht verändert (kein tEnd, kein Cloud-Upload).
async function endTurn() {
  if (!CUR || TURN_BUSY) return;
  const s = CUR;
  const L0 = dayTurns(s), last = L0[L0.length - 1] && L0[L0.length - 1].id === s.id, today = s.date === todayISO();
  if (today && last) {
    if (!s.tStart) s.tStart = s.time || '';
    s.tEnd = nowHM();                                  // erneuter Tipp korrigiert ein zu frühes Ende
    TOUCHED = true; DIRTY = true;
  }
  TURN_BUSY = true;
  let saved; try { saved = await saveOrStay(); } finally { TURN_BUSY = false; }
  if (!saved || CUR !== s) return;
  if (!today) { await startNextTurn(s); return; }
  const n = turnNo(s);
  const laps = okLapsOf(s);
  const best = laps.length ? Math.min.apply(null, laps) : null;
  const ideal = idealOf(s);
  const bits = [];
  if (s.tStart || s.tEnd) bits.push((s.tStart || '?') + '–' + (s.tEnd || '?'));
  bits.push(laps.length + (laps.length === 1 ? ' Runde' : ' Runden'));
  if (best) bits.push('Beste ' + fmtLap(best));
  if (ideal && best && best - ideal > 0.0005) bits.push('Ideal ' + fmtLap(ideal));
  const old = tyreLaps(s.setup || {}), tyreTxt = laps.length ? ', Reifen ' + old + ' → ' + (old + laps.length) + ' Runden' : '';
  const i = await pickSheet('Turn ' + n + ' gesichert', bits.join(' · '), [
    { label: last ? 'Turn ' + (dayTurns(s).length + 1) + ' starten' : 'Neuen Turn anlegen', sub: 'gleiches Setup' + tyreTxt, primary: true },
    { label: 'Testtag beenden', sub: 'zurück zur Liste, alles ist gespeichert' }
  ], 'Weiter in Turn ' + n);
  if (i === 0 && CUR === s) await startNextTurn(s);
  else if (i === 1) { stack = ['sessions']; show('sessions', false); refreshView('sessions'); }
}
// neuer Turn: Setup übernehmen, Reifenrunden hochzählen, Runden und Notizen leer
async function startNextTurn(src) {
  if (TURN_BUSY) return;
  const view = $('#view-session');
  TURN_BUSY = true; view.inert = true;                 // bis der neue Turn offen ist: keine Eingabe in den alten
  try { await makeNextTurn(src); } finally { TURN_BUSY = false; view.inert = false; }
}
async function makeNextTurn(src) {
  const c = JSON.parse(JSON.stringify(src));
  const today = todayISO(), sameDay = src.date === today;
  c.id = uid(); c.date = today; c.time = nowHM(); c.tStart = c.time; delete c.tEnd;
  if (!sameDay) c.day = 'D' + c.id;                    // anderer Tag: eigener neuer Testtag
  c.laps = []; delete c.secLaps; delete c.perf; c.feedback = ''; c.next = ''; c.check = [];
  (c.rivals || []).forEach(r => { r.laps = []; delete r.secLaps; });
  (c.corners || []).forEach(x => { x.rate = 0; x.note = ''; });
  // Fotos nicht vervielfachen (Speicher): sie bleiben im Turn, in dem sie gemacht wurden
  c.photos = [];
  if (c.sniper) { c.sniper.img = null; if (c.sniper.mode === 'photo') c.sniper.mode = 'schema'; }
  delete c.importInfo; delete c.source; delete c.deleted; delete c.conflictCopy;
  const done = sameDay ? okLapsOf(src).length : 0;   // alte Session: Reifenstand nicht hochrechnen; Fehltipps sind keine Reifenrunden
  dropMeasured(c, src);
  if (done) {
    c.setup.tyre_laps = String(tyreLaps(c.setup) + done);
    if (c.setup.tyre_new === 'neu') c.setup.tyre_new = 'angefahren';
  }
  delete c._saved; c.createdAt = Date.now(); c.updatedAt = Date.now();
  try { await DB.put('sessions', c); }
  catch (e) { toast('Neuer Turn nicht angelegt – Speicher voll? Fotos löschen oder Backup exportieren.'); return; }
  // Stoppuhr anhalten: sonst enthielte die erste Runde des neuen Turns die ganze Pause
  const ran = sw.run;
  if (ran) swToggle();
  sw.buf = {}; sw.last = {}; sw.stopAt = sw.t0;
  if (CUR === src && !(await saveOrStay())) return;    // Runde, die seit dem Sichern noch dazukam
  await loadSessions();
  await openSession(c.id);
  weatherForTurn(src);
  const tn = turnNo(CUR);
  toast((tn > 1 ? 'Turn ' + tn : 'Neuer Testtag') + ' läuft – Setup übernommen' + (ran ? ', Stoppuhr angehalten' : ''));
}
$('#turnEnd').onclick = endTurn;

/* ---------- Sessionliste ---------- */
function bestOf(s) {
  return bestOkOf(s);
}
/* Streckenbestzeit (Steffen, 22.12.2026): je Strecke die Session mit der schnellsten gültigen Runde. Zeiten
   verschiedener Strecken sind nicht vergleichbar, deshalb je Strecke. Konfliktkopien zählen nicht. */
let TRACK_BEST = new Set();
function trackBestIds() {
  const m = {};
  SESSIONS.forEach(s => {
    if (!s || !s.trackId || s.conflictCopy) return;
    const b = bestOkOf(s); if (b === null) return;
    // Gleichstand: wer die Zeit zuerst gefahren ist, behält den Stern (wie in der Formel 1)
    const k = (s.date || '') + ' ' + (s.tStart || s.time || ''), o = m[s.trackId];
    if (!o || b < o.b || (b === o.b && k < o.k)) m[s.trackId] = { b, id: s.id, k };
  });
  return new Set(Object.values(m).map(x => x.id));
}
// Stern der Streckenbestzeit: gefüllt und lila (F1-Farbe für Bestzeit), nicht der Stern von „Meine Felder“
function tbStar() { const x = el('span', 'tbstar', '★'); x.setAttribute('aria-hidden', 'true'); return x; }
function renderSessions() {
  TRACK_BEST = trackBestIds();
  const q = ($('#sessSearch').value || '').toLowerCase();
  fillTrackFilter();                                 // neue Strecken mit erster Session gleich mit anbieten
  const ft = $('#sessTrack') ? $('#sessTrack').value : '';
  const so = $('#sessSort') ? $('#sessSort').value : 'date';
  // Quelle: nur anbieten, wenn es importierte Daten gibt (Laptimer-Import, ltimport.js)
  const isImp = s => !!(s.source === 'import' || s.importInfo);
  const srcSel = $('#sessSrc'), anyImp = SESSIONS.some(isImp);
  if (srcSel) { srcSel.hidden = !anyImp; if (!anyImp) srcSel.value = ''; }
  const fs = srcSel ? srcSel.value : '';
  const list = $('#sessList'); list.innerHTML = '';
  let items = SESSIONS.filter(s => {
    if (ft && ft.indexOf('cc:') === 0) { if ((trackById(s.trackId).country || '') !== ft.slice(3)) return false; }
    else if (ft && s.trackId !== ft) return false;
    if (fs && (fs === 'import') !== isImp(s)) return false;
    if (!q) return true;
    return (trackName(s.trackId) + ' ' + s.date + ' ' + (s.type || '') + ' ' + (s.feedback || '') + ' ' + (s.driver || '')).toLowerCase().includes(q);
  });
  if (so === 'best') {
    items = items.slice().sort((a, b) => {
      const x = bestOf(a), y = bestOf(b);
      if (x === null && y === null) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return x - y;
    });
  } else if (so === 'track') {
    items = items.slice().sort((a, b) =>
      trackName(a.trackId).localeCompare(trackName(b.trackId)) ||
      (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
  }
  if (!items.length) {
    list.appendChild(el('div', 'empty', (q || ft) ? 'Kein Treffer.' : 'Noch keine Session. Unten rechts auf + tippen.'));
    return;
  }
  // seit 2.17: nach Datum sortiert stehen die Turns eines Testtags zusammen in einer Karte
  if (so === 'date') {
    const groups = [], at = {};
    // Konfliktkopien stehen einzeln (sie zählen nicht als Turn)
    items.forEach(s => { const k = s.conflictCopy ? 'copy|' + s.id : dayKey(s); if (at[k] === undefined) { at[k] = groups.length; groups.push([]); } groups[at[k]].push(s); });
    groups.forEach(g => list.appendChild(g.length > 1 ? dayCard(g) : sessItem(g[0], isImp)));
  } else items.forEach(s => list.appendChild(sessItem(s, isImp)));
}
// Testtag mit mehreren Turns: eine Zeile mit Tagesbester; die Turns zeigt erst die Testtag-Übersicht
function dayCard(g) {
  const L = g.slice().sort(turnOrder), f = L[0];
  const all = dayTurns(f);                         // Nummern wie in der Session, auch wenn gefiltert
  const card = el('div', 'daycard');
  const hd = el('div', 'dayhd');
  const tr = TRACKS.find(t => t.id === f.trackId);
  hd.appendChild(lazyThumb(tr ? tr.img : null));      // Streckenbild wie bei einzelnen Sessions
  const m = el('div', 'm');
  m.appendChild(el('div', 't', trackName(f.trackId) + ' · ' + deDate(f.date)));
  const part = L.length < all.length;               // Suche/Filter trifft nur einen Teil der Turns
  m.appendChild(el('div', 's', ['Testtag', f.driver || '', (part ? L.length + ' von ' : '') + all.length + ' Turns', (f.weather || {}).condition || ''].filter(Boolean).join(' · ')));
  hd.appendChild(m);
  // Tagesbeste über alle Turns des Tages – wie in der Übersicht, auch bei aktivem Filter
  const bests = all.map(s => bestOf(s)).filter(v => v !== null), dbest = bests.length ? Math.min.apply(null, bests) : null;
  const tb = all.some(s => TRACK_BEST.has(s.id));
  if (dbest !== null) {
    const b = el('div', 'b'), bb = el('b', null, fmtLap(dbest));
    if (tb) bb.prepend(tbStar());
    b.appendChild(bb); b.appendChild(el('small', null, tb ? 'Streckenbestzeit' : 'Tagesbeste')); hd.appendChild(b);
  }
  // Kopf antippen: Übersicht des Testtags (Ergonomie-Audit 22.12.2026, vorher ohne Funktion)
  hd.setAttribute('role', 'button'); hd.tabIndex = 0;
  hd.setAttribute('aria-label', 'Übersicht ' + trackName(f.trackId) + ' ' + deDate(f.date) + ', ' + (part ? L.length + ' von ' : '') + all.length + ' Turns' + (dbest !== null ? (tb ? ', Streckenbestzeit ' : ', Tagesbeste ') + fmtLap(dbest) : ''));
  const hits = part ? new Set(L.map(s => s.id)) : null;
  hd.onclick = () => daySheet(all, hits);
  hd.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); daySheet(all, hits); } };
  hd.appendChild(el('div', 'chev', '›'));
  card.appendChild(hd);
  // Turns stehen nicht mehr einzeln in der Liste (Steffen, 22.12.2026): ein Testtag = eine Zeile,
  // die Turns kommen erst nach dem Antippen in der Testtag-Übersicht.
  return card;
}
/* Übersicht eines Testtags: je Turn Zeit, Runden, Beste, Abstand zur Tagesbesten und was am Setup
   zum Turn davor geändert wurde. Darunter: die beiden letzten Turns direkt vergleichen. */
function daySheet(L, hits) {   // hits: bei Suche/Filter die getroffenen Turns, sonst null
  const f = L[0], bests = L.map(s => bestOkOf(s)), vals = bests.filter(v => v !== null);
  const dbest = vals.length ? Math.min.apply(null, vals) : null;
  const box = el('div', 'shpicks');
  L.forEach((s, i) => {
    const best = bests[i], top = best !== null && best === dbest && L.length > 1;
    const b = el('button', 'shpick dayturn' + (hits && hits.has(s.id) ? ' hit' : '') + (top ? ' top' : '')); b.type = 'button';
    const head = el('div', 'dth');
    head.appendChild(el('b', null, 'Turn ' + (i + 1) + (s.tStart || s.time ? ' · ' + (s.tStart || s.time) : '')));
    const tt = el('span', 'dtb' + (top ? ' top' : ''), best === null ? 'keine gültige Runde' : fmtLap(best) + (best !== dbest ? '  +' + (best - dbest).toFixed(3) : ''));
    const tbHere = best !== null && TRACK_BEST.has(s.id);
    if (tbHere) tt.prepend(tbStar());
    head.appendChild(tt);
    b.appendChild(head);
    const n = okLapsOf(s).length;
    const ch = i ? setupDiff(s.setup || {}, L[i - 1].setup || {}) : [];
    const sub = [top ? 'Bester Turn' : '', tbHere ? 'Streckenbestzeit' : '', n + (n === 1 ? ' Runde' : ' Runden'), s.type || '',
      hits && hits.has(s.id) ? 'Suchtreffer' : '',
      i ? (ch.length ? 'geändert: ' + ch.map(x => x.label.replace(/\s*\(.*\)$/, '')).join(', ') : 'Setup unverändert') : 'Ausgangs-Setup'];
    b.appendChild(el('small', null, sub.filter(Boolean).join(' · ')));
    b.onclick = () => { closeSheet(); openSession(s.id); };
    box.appendChild(b);
  });
  const foot = [];
  if (L.length > 1) foot.push(sheetBtn('Turn ' + (L.length - 1) + ' mit Turn ' + L.length + ' vergleichen', 'ghost', () => {
    closeSheet(); goView('compare');
    $('#c_a').value = L[L.length - 2].id; fillCompareB(); $('#c_b').value = L[L.length - 1].id; $('#c_go').click();
  }));
  foot.push(sheetBtn('Fertig', 'primary', closeSheet));
  openSheet(trackName(f.trackId) + ' · ' + deDate(f.date), 'Testtag · ' + L.length + ' Turns' + (dbest !== null ? ' · Tagesbeste ' + fmtLap(dbest) : ''), [], foot, box);
}
function sessItem(s, isImp) {
  {
    const best = bestOkOf(s);
    const it = el('div', 'item');
    const tr = TRACKS.find(t => t.id === s.trackId);
    it.appendChild(lazyThumb(tr ? tr.img : null));
    const m = el('div', 'm');
    m.appendChild(el('div', 't', trackName(s.trackId) + ' · ' + (s.type || '')));
    const w = s.weather || {};
    const bits = [deDate(s.date) + (s.time ? ' ' + s.time : '')];
    if (w.air_temp !== undefined && w.air_temp !== null && w.air_temp !== '') bits.push(w.air_temp + '°C Luft');
    if (w.track_temp) bits.push(w.track_temp + '°C Bahn');
    if (w.condition) bits.push(w.condition);
    if (okLapsOf(s).length) bits.push(okLapsOf(s).length + ' Rd');
    if (isImp(s)) bits.push('⤓ ' + ((s.importInfo || {}).device || 'importiert'));
    m.appendChild(el('div', 's', bits.join(' · ')));
    it.appendChild(m);
    const bx = el('div', 'b', best ? fmtLap(best) : '');
    // wie im Testtag-Kopf: lila Zeit mit Stern und sichtbarer Beschriftung
    if (best && TRACK_BEST.has(s.id)) { bx.classList.add('tb'); bx.prepend(tbStar()); bx.appendChild(el('small', null, 'Streckenbestzeit')); }
    it.appendChild(bx);
    it.onclick = () => openSession(s.id);
    return it;
  }
}
$('#sessSearch').oninput = renderSessions;
if ($('#sessTrack')) $('#sessTrack').onchange = renderSessions;
if ($('#sessSort')) $('#sessSort').onchange = renderSessions;
if ($('#sessSrc')) $('#sessSrc').onchange = renderSessions;
$('#newSess').onclick = () => newSessionAuto();

/* ---------- Setup-Formular ---------- */
function starBtn(key) {
  const b = el('button', 'star' + (RELEVANT.has(key) ? ' on' : ''), RELEVANT.has(key) ? '\u2605' : '\u2606');
  b.type = 'button'; b.title = 'zu „Meine Felder“ hinzufügen'; b.dataset.star = key;
  b.onclick = async ev => {
    ev.preventDefault(); ev.stopPropagation();
    if (RELEVANT.has(key)) RELEVANT.delete(key); else RELEVANT.add(key);
    b.className = 'star' + (RELEVANT.has(key) ? ' on' : '');
    b.textContent = RELEVANT.has(key) ? '\u2605' : '\u2606';
    RELSAVED = true; await DB.put('meta', { k: 'relevant', v: Array.from(RELEVANT) });
    applyRelFilter(); updateGroupSummaries();
  };
  return b;
}
function wrapStar(node, key) {
  const w = el('div', 'fw'); w.dataset.fkey = key;
  w.appendChild(node); w.appendChild(starBtn(key));
  return w;
}

// Zeile mit Klasse und Eckwerten unter der Auswahl „Reglement“ (rulesInfo), gefüllt von updateLimits bzw. basicsHead
function rulesLine(sel, id, cap) {
  const h = el('small', 'lim'); h.id = id; h.hidden = true;
  sel.setAttribute('aria-label', cap); sel.setAttribute('aria-describedby', id);
  return h;
}
function paintRules(id, rules) { const h = document.getElementById(id); if (h) { h.textContent = rulesInfo(rules); h.hidden = !h.textContent; } }
function fieldNode(f, path) {
  if (f.type === 'quad') {
    const w = el('div', 'quad');
    w.appendChild(el('div', 'qt', f.label + (f.unit ? ' [' + f.unit + ']' : '')));
    const g = el('div', 'qg');
    [['fl', 'VL'], ['fr', 'VR'], ['rl', 'HL'], ['rr', 'HR']].forEach(([k, lab]) => {
      const c = el('div', 'qc'); c.appendChild(el('b', null, lab));
      const i = document.createElement('input');
      i.type = 'number'; i.step = f.step || '0.01'; i.inputMode = 'decimal';
      i.dataset.path = path; i.dataset.key = f.k + '.' + k;
      c.appendChild(i); g.appendChild(c);
    });
    w.appendChild(g); return depMark(wrapStar(w, f.k), f);
  }
  const cap = f.label + (f.unit ? ' [' + f.unit + ']' : ''), lim = path === 'setup' && LIMIT_KEYS.includes(f.k);
  const l = el('label', null, lim ? undefined : cap);
  let i;
  if (lim) {                                            // Beschriftung mit Zeile für den Grenzwert (updateLimits)
    const c = el('span', 'fcap'), t = el('span', null, cap), h = el('small', 'lim');
    t.id = 'cap_' + f.k; h.id = 'lim_' + f.k; h.hidden = true;
    c.appendChild(t); c.appendChild(h); l.appendChild(c);
  }
  if (f.type === 'select') {
    i = document.createElement('select');
    i.appendChild(new Option('', ''));
    f.opts.forEach(o => i.appendChild(new Option(o, o)));
  } else if (f.type === 'area') {
    i = document.createElement('textarea'); i.rows = 2;
  } else {
    i = document.createElement('input');
    if (f.type === 'num') { i.type = 'number'; i.step = f.step || 'any'; i.inputMode = 'decimal'; }
    else i.type = 'text';
  }
  if (f.ph) i.placeholder = f.ph;
  i.dataset.path = path; i.dataset.key = f.k;
  // Name ohne Grenzwert, der Grenzwert als Beschreibung: sonst liest die Sprachausgabe ihn doppelt
  if (lim) { i.setAttribute('aria-labelledby', 'cap_' + f.k); i.setAttribute('aria-describedby', 'lim_' + f.k); }
  l.appendChild(i);
  if (f.k === 'rules') l.appendChild(rulesLine(i, 'lim_rules', cap));
  if (f.list) l.appendChild(dataList(i, f));
  return depMark(wrapStar(l, f.k), f);
}
/* Feld nur zeigen, wenn ein anderes Feld einen passenden Wert hat.
   Gesteuert ueber f.dep = { k: 'anderesFeld', not: [...] } oder { k, in: [...] } */
function depMark(w, f) {
  if (f.dep) w.dataset.dep = JSON.stringify(f.dep);
  return w;
}
function applyDeps() {
  $$('#setupGroups .fw[data-dep]').forEach(w => {
    let d; try { d = JSON.parse(w.dataset.dep); } catch (e) { return; }
    const v = String(getVal(CUR.setup, d.k) || '');
    let on = true;
    if (d.not) on = d.not.indexOf(v) < 0;
    if (d.in) on = d.in.indexOf(v) >= 0;
    w.classList.toggle('depoff', !on);
  });
}

function buildSetupForm() {
  const host = $('#setupGroups'); host.innerHTML = '';
  SETUP_GROUPS.forEach(g => {
    const d = el('details', 'grp'); d.id = 'grp_' + g.id;
    const s = el('summary'); s.appendChild(el('span', null, g.icon));
    s.appendChild(document.createTextNode(' ' + g.title));
    s.appendChild(el('em', null, ''));
    d.appendChild(s);
    const b = el('div', 'grpbody');
    const prow = el('div', 'btnrow');
    const plab = el('label', 'btn ghost filelbl'); plab.textContent = '+ Foto zu „' + g.title.split(' ')[0] + '"';
    const pinp = document.createElement('input'); pinp.type = 'file'; pinp.accept = 'image/*'; pinp.hidden = true;
    pinp.onchange = e => loadImage(e, d => {
      CUR.photos = CUR.photos || [];
      CUR.photos.push({ id: uid(), grp: g.id, img: d, note: '' });
      renderPhotos(); toast('Foto hinzugefügt');
      scheduleSave();        // Bild ist erst nach dem Dekodieren da
    });
    plab.appendChild(pinp); prow.appendChild(plab);
    b.appendChild(prow);
    const strip = el('div', 'phstrip'); strip.dataset.grp = g.id; b.appendChild(strip);
    // Kart-Skizze seit 2.17 nur noch einmal, als eigener Punkt „Auf einen Blick“ (index.html)
    if (g.id === 'reifen') { const pc = el('div', 'pcalc'); pc.dataset.nodirty = '1'; b.appendChild(pc); }
    g.fields.forEach(f => b.appendChild(fieldNode(f, 'setup')));
    if (g.id === 'motor') { const r = el('div', 'density'); r.id = 'ratioOut'; b.appendChild(r); }
    if (g.sniper) {
      const box = el('div');
      const row = el('div', 'btnrow');
      const sw = el('button', 'btn ghost', 'Schema'); sw.id = 'sn_src';
      sw.onclick = () => {
        CUR.sniper = CUR.sniper || {};
        const order = ['schema', 'photo', 'template'];
        let k = order.indexOf(CUR.sniper.mode || 'schema');
        for (let n = 0; n < 3; n++) {
          k = (k + 1) % 3;
          const m = order[k];
          if (m === 'photo' && !CUR.sniper.img) continue;
          if (m === 'template' && !RASTER) continue;
          CUR.sniper.mode = m; break;
        }
        renderSniper();
      };
      const lab = el('label', 'btn ghost filelbl'); lab.textContent = 'Rasterfoto';
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.hidden = true;
      inp.onchange = e => loadImage(e, d => { CUR.sniper = CUR.sniper || {}; CUR.sniper.img = d; CUR.sniper.mode = 'photo'; renderSniper(); scheduleSave(); });
      lab.appendChild(inp);
      const cb = el('button', 'btn ghost', 'Punkt löschen');
      cb.onclick = () => { if (CUR.sniper) { CUR.sniper.point = null; renderSniper(); } };
      row.appendChild(sw); row.appendChild(lab); row.appendChild(cb);
      box.appendChild(row);
      const row3 = el('div', 'btnrow'); row3.id = 'sn_photorow';
      const kal = el('button', 'btn ghost', 'Ecken kalibrieren'); kal.id = 'sn_kal';
      kal.onclick = () => {
        CUR.sniper.corners = []; CUR.sniper.calib = true; renderSniper();
      };
      const det = el('button', 'btn', 'Laserpunkt suchen'); det.id = 'sn_det';
      det.onclick = () => detectSpot();
      row3.appendChild(kal); row3.appendChild(det);
      box.appendChild(row3);
      box.appendChild(el('div', 'hint', 'Auf das Raster tippen \u2013 der Punkt rastet auf die n\u00e4chste Linie, Ecke oder den Mittelpunkt. Eine ganze Linie = 2 mm pro Seite, ein Mittelpunkt = 1 mm pro Seite.'));
      const wrap = el('div', 'snipwrap'); wrap.id = 'sn_wrap'; box.appendChild(wrap);
      const out = el('div', 'density'); out.id = 'sn_out'; box.appendChild(out);
      b.appendChild(box);
    }
    d.appendChild(b); host.appendChild(d);
  });
  host.addEventListener('input', onFieldInput);
}
/* ---------- Kart-Skizze (Draufsicht) ----------
   Schlichte Linienzeichnung, Front oben. Zeigt ALLE Skizzenwerte auf einmal:
   Druck kalt/warm und Temperatur je Rad, Distanzscheiben innen, Torsionsstab,
   Sniper-Vermessung, Kette, Spur hinten, Übersetzung, Reifenzustand,
   Achse und 3. Lager - gleich, ob sie im Bereich Reifen, Fahrwerk oder in der
   Abstimmung erscheint. Optional: der Nutzer entscheidet einmal (SKETCH null =
   noch nicht gefragt), umstellbar unter Einstellungen (Zahnrad) -> Darstellung.
   Tippen auf Rad, Mass, Übersetzung oder Achse oeffnet das Eingabeblatt (extras.js);
   readOnly (Abstimmung) zeigt nur an. */
let SKETCH = null;
const SVGNS = 'http://www.w3.org/2000/svg';
function sv(tag, attrs, parent, text) {
  const e = document.createElementNS(SVGNS, tag);
  Object.keys(attrs || {}).forEach(k => e.setAttribute(k, attrs[k]));
  if (text !== undefined) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
function fmtV(v, dec) {
  if (v === '' || v === null || v === undefined) return '–';
  const n = parseFloat(v);
  return isNaN(n) ? String(v) : n.toFixed(dec).replace('.', ',');
}
/* v6 (Dez. 2026, Entwurf mit Steffen abgestimmt): Distanzscheiben innen statt Spur vorne,
   Torsionsstab und Kette als Felder in der Kart-Mitte, Seitenschweller schräg, Ritzel/Kette/
   Kettenrad an der Hinterachse, 3. Lager rechts von der Mitte, Sniper-Werte (Sturz, Spur,
   Nachlauf) blau unter den Vorderrädern, Reifenzustand als Ampel. Alle Tippflächen sind bei
   360 px Bildschirmbreite (Skizze 296 px) mindestens 44 px groß und überschneiden sich nicht (Handschuhe). */
const TYRE_ST = ['abgefahren', 'gebraucht', 'eingefahren', 'angefahren', 'neu'];   // links alt, rechts neu
function kartSvg(set, readOnly, date) {
  const svg = sv('svg', { viewBox: '-24 -16 508 676', class: 'kartsvg k6', role: 'img',
    'aria-label': 'Kart von oben mit Reifendruck je Rad, Distanzscheiben, Torsionsstab, Vermessung, Düse und Nadel, Übersetzung, Kette, Reifenzustand und Achse' });
  const g = sv('g', { class: 'kl' }, svg);
  const C = 230, HITS = [];
  const T = (x, y, txt, cls, anchor, parent) => sv('text', { x, y, class: cls || 'kv', 'text-anchor': anchor || 'middle' }, parent || svg, txt);
  // Tippfläche: unsichtbares Rechteck, wird am Ende über alles gelegt
  const H = (x, y, w, h, fn, label) => { if (!readOnly) HITS.push([x, y, w, h, fn, label]); };
  const tx = v => (v === '' || v === null || v === undefined) ? '–' : String(v);
  // Wert außerhalb des gewählten Reglements: nur dieser Wert rot, der Klartext steht im Eingabeblatt und im Formular
  const bad = k => { const r = fieldLimit(set, k, date); return !!r && r.out; };
  const V = (k, txt, parent) => sv('tspan', bad(k) ? { class: 'kout' } : {}, parent, txt);
  const outLbl = (...ks) => ks.some(bad) ? ', außerhalb des Reglements' : '';
  // --- Rahmen ---
  sv('path', { d: 'M178 60 Q230 38 282 60 L276 86 Q230 74 184 86 Z' }, g);                         // Frontverkleidung
  sv('path', { d: 'M196 98 L184 392 M264 98 L276 392 M196 98 L264 98 M184 392 L276 392' }, g);     // Rahmenrohre
  sv('path', { d: 'M150 476 L310 476' }, g);                                                        // Heckschutz
  sv('path', { d: 'M158 240 L168 240 L140 334 L128 334 Z', class: 'kpod' }, svg);                  // Seitenschweller schräg
  sv('path', { d: 'M292 240 L302 240 L332 334 L320 334 Z', class: 'kpod' }, svg);
  sv('rect', { x: 284, y: 282, width: 26, height: 40, rx: 6 }, g);                                  // Motor
  // --- Distanzscheiben innen (ein Wert, beide Seiten gleich) ---
  // nur ein eindeutiger Einzelwert ("5", "5 mm", "2,5mm") gilt als Zahl; "2x5 mm" o. ä. bleibt Text
  const spM = /^\s*(\d+(?:[.,]\d+)?)\s*(?:mm)?\s*$/i.exec(String(set.spacer_f_in || ''));
  const mm = spM ? parseFloat(spM[1].replace(',', '.')) : null;
  const sw = Math.max(3, Math.min(14, (mm || 0) * 0.6));
  sv('rect', { x: 156, y: 120, width: sw, height: 16, rx: 2, class: 'kacc' }, svg);
  sv('rect', { x: 304 - sw, y: 120, width: sw, height: 16, rx: 2, class: 'kacc' }, svg);
  sv('line', { x1: 156 + sw, y1: 128, x2: 196, y2: 128 }, g); sv('line', { x1: 304 - sw, y1: 128, x2: 264, y2: 128 }, g); // Achsschenkel
  const d = sv('g', { class: 'kd' }, svg);
  sv('line', { x1: 160, y1: 40, x2: 300, y2: 40 }, d); sv('line', { x1: 160, y1: 34, x2: 160, y2: 46 }, d); sv('line', { x1: 300, y1: 34, x2: 300, y2: 46 }, d);
  sv('path', { d: 'M160 46 L160 116 M300 46 L300 116', class: 'klead' }, svg);
  const spTxt = mm !== null ? String(mm).replace('.', ',') + ' mm' : (set.spacer_f_in ? String(set.spacer_f_in).replace(/^(.{13}).{2,}$/, '$1…') : '–');
  T(C, 26, 'Distanzscheiben innen ' + spTxt);
  H(100, -16, 260, 76, openSpacerSheet, 'Distanzscheiben innen eintragen');
  // --- Mittelspalte: drei Felder untereinander ---
  const chip = (y, top, val, cls, fn, label) => {
    sv('rect', { x: C - 56, y, width: 112, height: 46, rx: 12, class: 'kchip' }, svg);
    T(C, y + 18, top, 'kl3');
    T(C, y + 39, String(val).slice(0, 12), (cls || 'kv') + ' kv16');
    H(C - 56, y - 15, 112, 76, fn, label);
  };
  chip(108, 'Spur gesamt', tx(set.sn_toe_sum).replace(/\s*gesamt.*$/i, ''), 'ksn', openSniperSheet, 'Vermessung eintragen');
  const tor = set.tor_front || '', tw = { 'rein / hart': 6, 'mittel': 4, 'raus / weich': 2 }[tor];
  sv('line', { x1: 198, y1: 180, x2: 262, y2: 180, class: tw ? 'kaccl' : 'kghost', 'stroke-width': tw || 1.5 }, svg);
  chip(192, 'Torsionsstab', tor && tor !== '-' ? tor : '–', 'kv', openTorsionSheet, 'Torsionsstab vorne eintragen');
  chip(276, 'Kette ' + (set.chain && set.chain !== '-' ? set.chain : '–'), set.chain_len ? set.chain_len + ' Glieder' : '– Glieder', 'kv', openChainSheet, 'Kette eintragen');
  // --- Räder: Werte neben jedem Rad, vorne zusätzlich die Vermessung ---
  const pc = set.p_cold || {}, ph = set.p_hot || {}, tt = set.t_tyre || {};
  [['fl', 130, 100, 26, 56], ['fr', 304, 100, 26, 56], ['rl', 96, 344, 34, 62], ['rr', 330, 344, 34, 62]].forEach(([k, x, y, w, h]) => {
    const left = x < C, cx = x + w / 2, cy = y + h / 2, front = k[0] === 'f';
    const grp = sv('g', { class: 'kwg' }, svg);
    let ang = 0;
    if (front) {   // Rad nach gemessener Spur leicht verdreht (übertrieben), gestrichelt = geradeaus
      const toe = snMm(left ? set.sn_toe_l : set.sn_toe_r, 'IN', 'OUT');
      if (toe !== null) ang = Math.max(-8, Math.min(8, toe * 4)) * (left ? 1 : -1);
      sv('line', { x1: cx, y1: y - 10, x2: cx, y2: y + h + 10, class: 'kref' }, grp);
    }
    const wg = sv('g', { transform: 'rotate(' + ang + ' ' + cx + ' ' + cy + ')' }, grp);
    sv('rect', { x, y, width: w, height: h, rx: 6, class: 'kw' }, wg);
    if (front && ang) sv('line', { x1: cx, y1: y - 10, x2: cx, y2: y + h + 10, class: 'ktoe' }, wg);
    const ax = left ? x - 10 : x + w + 10, an = left ? 'end' : 'start';
    T(ax, cy - 34, WHEEL_SHORT[k], 'kl2', an, grp);
    T(ax, cy - 10, fmtV(pc[k], 2) + ' kalt', 'kv', an, grp);
    T(ax, cy + 15, fmtV(ph[k], 2) + ' warm', 'kv', an, grp);
    T(ax, cy + 37, fmtV(tt[k], 0) + ' °C', 'kl2', an, grp);
    const hx = left ? -24 : x - 6, hw = left ? x + w + 30 : Math.min(w + 160, 484 - hx);   // nicht über den Rand
    const cut = !front && !left ? 8.4 : 0;   // hinten rechts Platz für Düse/Nadel (Tippflächen bei 360 px mind. 44 px)
    H(hx, cy - 52 + cut, hw, 94 - cut, () => openWheel(k), 'Reifen ' + WHEEL_NAME[k] + ' eintragen');
    if (front) {
      const s = left ? 'l' : 'r';
      T(ax, cy + 76, 'Sturz ' + tx(set['sn_camber_' + s]).slice(0, 14), 'ksn', an, grp);
      T(ax, cy + 98, 'Spur ' + tx(set['sn_toe_' + s]).slice(0, 14), 'ksn', an, grp);
      T(ax, cy + 120, 'Nachlauf ' + tx(set['sn_caster_' + s]).slice(0, 10), 'ksn', an, grp);
      H(hx, cy + 52, hw, left ? 82 : 75.6, openSniperSheet, 'Vermessung ' + (left ? 'links' : 'rechts') + ' eintragen');
    }
  });
  // --- Hinterachse mit Lagern, 3. Lager rechts von der Mitte ---
  sv('line', { x1: 130, y1: 375, x2: 330, y2: 375 }, g);
  sv('rect', { x: 179, y: 366, width: 11, height: 18, rx: 2, class: 'kbr' }, svg);
  sv('rect', { x: 270, y: 366, width: 11, height: 18, rx: 2, class: 'kbr' }, svg);
  const b3 = set.bearing3 || '';
  sv('rect', { x: 248, y: 366, width: 11, height: 18, rx: 2, class: b3 === 'fest' ? 'kacc' : b3 === 'gelöst' ? 'kaccl kb2' : 'kghost' }, svg);
  T(253.5, 398, '3.', 'kl3');
  // --- Ritzel, Kette, Kettenrad ---
  sv('ellipse', { cx: 304, cy: 328, rx: 3, ry: 8, class: 'kaccl kb2' }, svg);
  sv('path', { d: 'M304 320 L304 353 M304 336 L304 397', class: 'kaccl kchain' }, svg);
  sv('ellipse', { cx: 304, cy: 375, rx: 5, ry: 22, class: 'kaccl kb3' }, svg);
  // --- Motordaten rechts neben dem Motor: Hauptdüse und Nadelposition (Steffen 22.12.2026) ---
  sv('path', { d: 'M310 302 L338 302', class: 'klead' }, svg);
  T(344, 290, 'Düse ' + tx(set.main_jet).slice(0, 8), 'kv', 'start');
  T(344, 316, 'Nadel ' + tx(set.needle_clip), 'kv', 'start');
  H(334, 255.6, 150, 75.8, openMotorSheet, 'Hauptdüse und Nadelposition eintragen');
  const f = num(set.sprocket_f), r = num(set.sprocket_r);
  T(C - 14, 432, 'Übersetzung', 'kl2');
  const gt = T(C - 14, 456, (f || r) ? '' : '–');
  if (f || r) { V('sprocket_f', f || '–', gt); V('', '/', gt); V('sprocket_r', r || '–', gt); if (f && r) V('', ' · ' + (r / f).toFixed(2).replace('.', ','), gt); }
  H(150, 404, 132, 76, openGearSheet, 'Übersetzung eintragen' + outLbl('sprocket_f', 'sprocket_r'));
  // --- Spur hinten ---
  sv('line', { x1: 96, y1: 508, x2: 364, y2: 508 }, d); sv('line', { x1: 96, y1: 502, x2: 96, y2: 514 }, d); sv('line', { x1: 364, y1: 502, x2: 364, y2: 514 }, d);
  const tr = T(C, 536, 'Spur hinten ', 'kv', 'middle', d);
  // Nachkommastelle zeigen, wenn es eine gibt: sonst stünde bei 1339,6 ein rotes „1340 mm“ da
  const trv = fmtV(set.track_rear, num(set.track_rear) % 1 ? 1 : 0);
  V('track_rear', trv === '–' ? '–' : trv + ' mm', tr);
  H(96, 488, 268, 76, () => openTrackSheet('rear'), 'Spurweite hinten eintragen' + outLbl('track_rear'));
  // --- Reifenzustand (Ampel, 5 Stufen) und Achse/3. Lager nebeneinander auf einer Höhe
  //     (Steffen 22.12.2026: Skizze kompakter). Je Feld Beschriftung oben, Wert darunter.
  const lvl = TYRE_ST.indexOf(set.tyre_new) + 1;
  sv('rect', { x: C - 240, y: 584, width: 230, height: 64, rx: 16, class: 'kdbg' }, svg);
  T(C - 224, 607, 'Reifen', 'kl2', 'start');
  T(C - 224, 634, set.tyre_new || '–', 'kv', 'start');
  for (let i = 0; i < 5; i++) sv('rect', { x: C - 86 + i * 12, y: 618, width: 9, height: 18, rx: 2,
    class: 'kamp' + (i < lvl ? (lvl >= 4 ? ' a3' : lvl === 3 ? ' a2' : ' a1') : '') }, svg);
  H(C - 244, 578, 238, 76, openTyreStateSheet, 'Reifenzustand einstellen');
  const axv = (set.axle_type ? String(set.axle_type).replace(/^(.{9}).{2,}$/, '$1…') : '–') + ' · ' + (b3 && b3 !== '-' ? b3 : '–');
  sv('rect', { x: C + 10, y: 584, width: 230, height: 64, rx: 16, class: 'kdbg' }, svg);
  T(C + 125, 607, 'Achse · 3. Lager', 'kl2');
  T(C + 125, 634, axv);
  H(C + 6, 578, 238, 76, openAxleSheet, 'Achse und 3. Lager eintragen');
  // nur Ansicht (Abstimmung): ohne Tippflächen steht der Hinweis im Namen des Bildes
  if (readOnly) svg.setAttribute('aria-label', svg.getAttribute('aria-label') + [['track_rear', 'Spurweite hinten'], ['sprocket_f', 'Ritzel'], ['sprocket_r', 'Kettenrad']].filter(x => bad(x[0])).map(x => '. ' + x[1] + ' außerhalb des Reglements').join(''));
  HITS.forEach(([x, y, w, h, fn, label]) => {
    const rr = sv('rect', { x, y, width: w, height: h, rx: 8, class: 'khit', tabindex: 0, role: 'button', 'aria-label': label }, svg);
    rr.addEventListener('click', fn);
    rr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } });
  });
  return svg;
}
function renderSketches() {
  $$('#view-session .ksk').forEach(h => {
    h.innerHTML = '';
    if (!CUR || SKETCH === false) return;
    if (SKETCH === null) {
      if (h.dataset.mode !== 'reifen') return;            // nur einmal fragen, im Reifen-Bereich
      const c = el('div', 'kask');
      c.appendChild(el('b', null, 'Kart-Skizze anzeigen?'));
      c.appendChild(el('div', 'hint', 'Zeigt Luftdruck je Rad, Distanzscheiben, Torsionsstab, Vermessung, Übersetzung, Kette, Reifenzustand und Achse als schlichte Zeichnung direkt am Kart. Du kannst das jederzeit unter Einstellungen (Zahnrad oben) → Darstellung ändern.'));
      const r = el('div', 'btnrow');
      const yes = el('button', 'btn primary', 'Anzeigen'), no = el('button', 'btn', 'Nein danke');
      yes.onclick = () => setSketch(true); no.onclick = () => setSketch(false);
      r.appendChild(yes); r.appendChild(no); c.appendChild(r);
      h.appendChild(c);
      return;
    }
    h.appendChild(kartSvg(CUR.setup || {}, false, CUR.date));
    h.appendChild(el('div', 'hint ksktip', 'Jeden Wert direkt antippen, um ihn einzutragen.'));
  });
  renderTuneSketch();
}
/* Abstimmung: dieselbe Skizze nur zur Ansicht, mit dem Setup der offenen
   bzw. der letzten Session - damit man beim Abstimmen alle Werte vor Augen hat. */
function renderTuneSketch() {
  const h = $('#tune_sketch'); if (!h) return;
  h.innerHTML = '';
  const s = CUR || SESSIONS[0];
  if (SKETCH !== true || !s) { h.classList.add('hidden'); return; }
  h.classList.remove('hidden');
  h.appendChild(el('h3', null, 'Setup ' + trackName(s.trackId) + ' · ' + deDate(s.date) + (CUR ? '' : ' (letzte Session)')));
  h.appendChild(kartSvg(s.setup || {}, true, s.date));
  const r = el('div', 'btnrow');
  const b = el('button', 'btn ghost', 'Werte in der Session ändern');
  b.onclick = () => { if (CUR && CUR.id === s.id) show('session'); else openSession(s.id); };
  r.appendChild(b); h.appendChild(r);
}
async function setSketch(on) {
  SKETCH = on;
  await DB.put('meta', { k: 'sketch', v: on });
  const cb = $('#x_sketch'); if (cb) cb.checked = !!on;
  renderSketches();
  toast(on ? 'Skizze ist an – abschalten unter Einstellungen (Zahnrad oben) → Darstellung' : 'Keine Skizze – einschalten unter Einstellungen (Zahnrad oben) → Darstellung');
}
function buildWeatherForm() {
  const host = $('#w_fields'); host.innerHTML = '';
  WEATHER_FIELDS.forEach(f => host.appendChild(fieldNode(f, 'weather')));
  host.addEventListener('input', onFieldInput);
}

function setVal(obj, key, v) {
  if (key.includes('.')) { const [a, b] = key.split('.'); obj[a] = obj[a] || {}; obj[a][b] = v; }
  else obj[key] = v;
}
function getVal(obj, key) {
  if (!obj) return '';
  if (key.includes('.')) { const [a, b] = key.split('.'); return (obj[a] && obj[a][b] !== undefined && obj[a][b] !== null) ? obj[a][b] : ''; }
  return (obj[key] !== undefined && obj[key] !== null) ? obj[key] : '';
}
function onFieldInput(e) {
  const t = e.target; if (!t.dataset || !t.dataset.key || !CUR) return;
  const box = t.dataset.path === 'weather' ? (CUR.weather = CUR.weather || {}) : (CUR.setup = CUR.setup || {});
  setVal(box, t.dataset.key, t.value);
  if (t.dataset.path === 'weather') { updateDensity(); updateGroupSummaries(); }
  else { updateRatio(); updateGroupSummaries(); applyDeps(); renderSketches(); }
}

function fillForm() {
  $$('#setupGroups [data-key]').forEach(i => { i.value = getVal(CUR.setup, i.dataset.key); });
  $$('#w_fields [data-key]').forEach(i => { i.value = getVal(CUR.weather, i.dataset.key); });
  updateDensity(); updateRatio(); updateGroupSummaries();
  renderSniper(); renderPhotos(); applyRelFilter(); applyDeps(); renderSketches();
  if (typeof renderExtras === 'function') renderExtras();
}
function updateRatio() {
  const f = num(getVal(CUR.setup, 'sprocket_f')), r = num(getVal(CUR.setup, 'sprocket_r'));
  const o = $('#ratioOut'); if (!o) return;
  o.innerHTML = (f && r) ? ('Übersetzung <b>' + (r / f).toFixed(2) + '</b> : 1 &nbsp;(' + f + '/' + r + ')') : 'Übersetzung: Ritzel und Kettenrad eintragen';
}
function updateDensity() {
  const w = CUR.weather || {};
  const d = airDensity(num(w.air_temp), num(w.humidity), num(w.pressure));
  const o = $('#w_density');
  if (!d) { o.textContent = 'Luftdichte: Temperatur und Luftdruck eintragen (oder Wetter abrufen).'; return; }
  o.innerHTML = 'Luftdichte <b>' + d.rho.toFixed(4) + ' kg/m³</b> · ' + d.rel.toFixed(1) + ' % von Normal · Dichtehöhe ' + Math.round(d.da) + ' m'
    + '<br><span style="color:var(--dim)">Höhere Dichte = mehr Sauerstoff (tendenziell fetter bedüsen), niedrigere Dichte = umgekehrt. Referenz: eigene Erfahrungswerte je Strecke.</span>';
}
/* v2.15: Lange feste Beschreibungen aus index.html starten zugeklappt auf zwei Zeilen; Antippen klappt auf/zu.
   Bewusst nur die festen Erklärtexte beim Start: dynamisch erzeugte Texte sind Status-, Warn- oder
   Leerzustandsmeldungen (z. B. „bitte Zeiten kurz gegenlesen“) und bleiben immer ganz sichtbar.
   Ausgenommen auch Texte mit id (Status) und mit Knöpfen, Links oder Eingaben. */
const HINT_MIN = 140;            // ab etwa drei Zeilen auf dem Handy lohnt das Zuklappen
function clampHints(root) {
  (root || document).querySelectorAll('.hint:not([data-hc])').forEach(h => {
    h.dataset.hc = '1';
    if (h.id || h.dataset.noclamp !== undefined || h.querySelector('a,button,input,select,textarea')) return;
    if ((h.textContent || '').trim().length < HINT_MIN) return;
    h.classList.add('clamp');
    h.tabIndex = 0; h.setAttribute('role', 'button'); h.setAttribute('aria-expanded', 'false');
    h.title = 'Antippen: ganzen Text zeigen';
  });
}
function toggleHint(h) {
  const open = h.classList.toggle('open');
  h.setAttribute('aria-expanded', open ? 'true' : 'false');
  h.title = open ? 'Antippen: wieder zuklappen' : 'Antippen: ganzen Text zeigen';
}
document.addEventListener('click', e => {
  const h = e.target.closest && e.target.closest('.hint.clamp');
  // Text markieren (Maus) soll nicht zuklappen
  if (h && (!window.getSelection || getSelection().isCollapsed)) toggleHint(h);
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('clamp')) { e.preventDefault(); toggleHint(e.target); }
});
clampHints();                     // einmal beim Start, kein Beobachter (spart Akku während der Stoppuhr)

/* Grenzwerte des gewählten Reglements unter den Feldern (24.12.2026), Tabelle und Texte in reglement.js.
   Nur Hinweis: Eingaben werden nie gesperrt oder geändert. Rückgabe: Felder außerhalb der Grenzen. */
// Grenze zu einem Feld (Formular, Eingabeblatt und Skizze nutzen dieselbe Prüfung); value: gerade Eingetipptes statt des gespeicherten Werts
function fieldLimit(setup, k, date, value) {
  if (!LIMIT_KEYS.includes(k)) return null;
  return limitInfo(getVal(setup, 'rules'), k, value === undefined ? getVal(setup, k) : value, basicDef(k).unit, date);
}
function updateLimits() {
  const out = new Set();
  paintRules('lim_rules', getVal(CUR.setup, 'rules'));
  LIMIT_KEYS.forEach(k => {
    const h = $('#lim_' + k), i = $('#setupGroups [data-key="' + k + '"]'); if (!h || !i) return;
    const r = fieldLimit(CUR.setup, k, CUR.date), bad = !!r && r.out, w = i.closest('.fw');
    h.hidden = !r; h.textContent = r ? r.text : '';
    h.classList.toggle('out', bad); i.classList.toggle('out', bad); w.classList.toggle('lout', bad);
    if (!bad) return;
    out.add(k);
    // auch bei „Meine Felder“ zeigen, sonst stünde „1 außerhalb“ da und das Feld fehlte
    w.classList.remove('hidden'); w.closest('.grp').classList.remove('hidden');
  });
  // dann auch das Reglement selbst: sonst wäre nicht zu sehen, welche Grenze gilt
  const rw = $('#setupGroups .fw[data-fkey="rules"]');
  if (rw) { rw.classList.toggle('lout', out.size > 0); if (out.size) { rw.classList.remove('hidden'); rw.closest('.grp').classList.remove('hidden'); } }
  return out;
}
function updateGroupSummaries() {
  if (!CUR) return;                       // z. B. Backup-Import direkt nach dem Start
  const out = updateLimits();
  const w = CUR.weather || {};
  const wb = [];
  if (w.air_temp) wb.push(w.air_temp + '°C');
  if (w.track_temp) wb.push('Bahn ' + w.track_temp + '°');
  if (w.condition) wb.push(w.condition);
  $('#w_sum').textContent = wb.join(' · ');
  SETUP_GROUPS.forEach(g => {
    const d = $('#grp_' + g.id); if (!d) return;
    let n = 0;
    g.fields.forEach(f => {
      if (f.type === 'quad') { ['fl', 'fr', 'rl', 'rr'].forEach(k => { if (getVal(CUR.setup, f.k + '.' + k) !== '') n++; }); }
      else if (getVal(CUR.setup, f.k) !== '') n++;
    });
    const em = d.querySelector('summary em'), no = g.fields.filter(f => out.has(f.k)).length;
    em.textContent = no ? no + ' außerhalb' : n ? n + (n === 1 ? ' Wert' : ' Werte') : '';
    em.classList.toggle('out', no > 0);
  });
  const laps = CUR.laps || [];
  const nr = (CUR.rivals || []).filter(r => (r.laps || []).length).length;
  $('#lap_sum').textContent = laps.length
    ? (okLapsOf(CUR).length + ' gültige Rd' + (bestOkOf(CUR) !== null ? ' · best ' + fmtLap(bestOkOf(CUR)) : '') + (nr ? ' · +' + nr + ' Fahrer' : ''))
    : ((CUR.rivals || []).length ? (CUR.rivals.length + 1) + ' Fahrer' : '');
  const cf = (CUR.corners || []).filter(c => c.rate !== 0 && c.rate !== undefined || c.note);
  $('#cf_sum').textContent = cf.length ? cf.length + ' Kurven' : '';
  renderChanges();
}

/* ---------- Session öffnen / speichern ---------- */
function emptySession() {
  return {
    id: uid(), date: todayISO(), time: nowHM(), trackId: (TRACKS[0] || {}).id, type: 'Training',
    driver: DRIVER, num: '', weather: {}, setup: basicsSetup(), laps: [], rivals: [], corners: [], photos: [], sniper: { img: null, mode: 'schema', point: null }, feedback: '', next: '', createdAt: Date.now()
  };
}
async function openSession(id) {
  let obj;
  if (id) obj = JSON.parse(JSON.stringify(await DB.get('sessions', id)));
  else { obj = emptySession(); obj.day = 'D' + obj.id; }   // „Neue Session“: immer Turn 1 eines neuen Testtags
  return openSessionObj(obj, !!id);
}
function openSessionObj(obj, saved) {
  CUR = obj;
  CUR._saved = !!saved;
  DIRTY = false;
  const id = saved ? CUR.id : null;
  $('#s_date').value = CUR.date; $('#s_time').value = CUR.time || '';
  const ts = $('#s_track');
  fillTrackSelect(ts, CUR.trackId);
  ts.value = CUR.trackId || (TRACKS[0] || {}).id;
  const tp = $('#s_type'); tp.innerHTML = '';
  SESSION_TYPES.forEach(t => tp.appendChild(new Option(t, t)));
  tp.value = CUR.type || 'Training';
  $('#s_driver').value = CUR.driver || DRIVER;
  $('#s_feedback').value = CUR.feedback || '';
  $('#s_next').value = CUR.next || '';
  $('#w_status').textContent = CUR.weather && CUR.weather._src ? CUR.weather._src : '';
  fillForm(); renderDrivers(); renderLaps(); renderCornerFeedback();
  renderTurnBar();
  $('#grp_meta').open = !saved;          // neue Session: Strecke und Fahrer gleich sichtbar
  $('#s_del').classList.toggle('hidden', !id);
  LASTSNAP = snapOf(CUR);
  TOUCHED = false;
  show('session');
}
// Turn Start/Ende (tStart/tEnd) bleiben gespeichert, aber ohne eigene Felder (Steffen 22.12.2026: braucht man nicht)
['s_date', 's_time', 's_track', 's_type', 's_driver', 's_feedback', 's_next'].forEach(id => {
  $('#' + id).addEventListener('input', e => {
    if (!CUR) return;
    const k = id.slice(2);
    CUR[k === 'track' ? 'trackId' : k] = e.target.value;
    if (k === 'track') renderCornerFeedback();
    if (k === 'track' || k === 'date' || k === 'time' || k === 'driver') { renderTurnBar(); renderChanges(); }
    if (k === 'date') { updateGroupSummaries(); renderSketches(); }   // Grenzwerte gelten je Saison
    if (k === 'driver') { renderDrivers(); renderLaps(); }
  });
});
/* ⋯-Menü der Session (Punkt 3 des UX-Audits): die Knöpfe bleiben verborgen im Formular,
   das Menü löst sie aus – so bleiben alle bisherigen Abläufe gleich. */
async function openSessionMenu() {
  if (!CUR) return;
  const acts = [
    { label: 'Als neue Session kopieren', sub: 'gleiches Setup, ohne Runden und Notizen', id: 's_copy' },
    { label: 'Setup als Basis speichern', sub: 'zum Laden in späteren Sessions', id: 's_base' },
    { label: 'Setup laden', sub: 'eine gespeicherte Basis übernehmen', id: 's_load' },
    { label: 'Als Erfahrung ins Wiki', sub: 'Ergebnis und Setup als Wiki-Eintrag', id: 's_wiki' }
  ];
  if (CUR._saved) acts.push({ label: 'Session löschen', sub: 'lässt sich 8 Sekunden lang rückgängig machen', id: 's_del', danger: true });
  const i = await pickSheet('Session', trackName(CUR.trackId) + ' · ' + deDate(CUR.date), acts);
  if (i !== null && CUR) $('#' + acts[i].id).click();
}
$('#s_copy').onclick = async () => {
  const src = CUR;
  if (!(await saveOrStay()) || CUR !== src) return;          // Stand der Vorlage sichern, sonst nicht wechseln
  const c = JSON.parse(JSON.stringify(CUR));
  c.id = uid(); c.date = todayISO(); c.time = nowHM(); c.laps = []; c.feedback = ''; c.next = ''; c.check = [];
  delete c._saved; c.updatedAt = Date.now(); c.createdAt = Date.now(); delete c.secLaps;
  delete c.tStart; delete c.tEnd;             // Turn-Zeiten gehören zur Vorlage
  dropMeasured(c, src);
  delete c.perf;                              // Messwerte (Drehzahl, km/h) gehören zur Vorlage, nicht zur Kopie
  (c.rivals || []).forEach(r => { r.laps = []; delete r.secLaps; });
  (c.corners || []).forEach(x => { x.rate = 0; x.note = ''; });
  try { await DB.put('sessions', c); }
  catch (e) { toast('Kopie nicht angelegt – Speicher voll? Fotos löschen oder Backup exportieren.'); return; }
  // Stoppuhr anhalten wie beim neuen Turn: sonst enthielte die erste Runde der Kopie die Zeit davor
  const ran = sw.run;
  if (ran) swToggle();
  sw.buf = {}; sw.last = {}; sw.stopAt = sw.t0;
  if (CUR === src && !(await saveOrStay())) return;
  await loadSessions();
  await openSession(c.id); toast('Kopie angelegt' + (ran ? ', Stoppuhr angehalten' : '')); weatherForTurn(src);
};
$('#s_del').onclick = async () => {
  // keine Rückfrage, dafür 8 s "Rückgängig" (wie "Alle Fahrer auf 0")
  // erst loslassen, dann löschen: sonst schreibt ein Autosave die Session zurück
  clearTimeout(SAVE_T);
  const gone = JSON.parse(snapOf(CUR));
  const id = CUR.id; CUR = null; DIRTY = false; LASTSNAP = '';
  if (SAVING.size) await Promise.allSettled(Array.from(SAVING));
  await DB.del('sessions', id); await loadSessions();
  const undo = { label: 'Rückgängig', fn: async () => {
    gone.updatedAt = Date.now();
    await DB.put('sessions', gone); await loadSessions(); renderSessions(); renderStart();
    toast('Session wiederhergestellt', { label: 'Öffnen', fn: () => openSession(gone.id) });
  } };
  renderSessions(); renderStart(); goBack(); toast('Session gelöscht', undo);
};
$('#s_base').onclick = async () => {
  const n = await textSheet('Setup als Basis speichern', 'Name', trackName(CUR.trackId) + ' ' + deDate(CUR.date), 'Speichern');
  if (!n || !CUR) return;
  await DB.put('baselines', { id: uid(), name: n, setup: JSON.parse(JSON.stringify(CUR.setup || {})), created: Date.now() });
  toast('Basis gespeichert');
};
$('#s_load').onclick = async () => {
  const bs = await DB.all('baselines');
  if (!bs.length) { toast('Keine Basis gespeichert'); return; }
  bs.sort((a, b) => (b.created || 0) - (a.created || 0));
  const i = await pickSheet('Setup laden', 'ersetzt die Setup-Werte dieser Session', bs.map(b => ({
    label: b.name, sub: b.created ? 'gespeichert am ' + new Date(b.created).toLocaleDateString('de-DE') : '' })));
  if (i === null || !bs[i] || !CUR) return;
  const old = JSON.parse(JSON.stringify(CUR.setup || {}));
  CUR.setup = JSON.parse(JSON.stringify(bs[i].setup || {}));
  const n = fillBasics(CUR.setup);   // leere Felder aus der Grundeinstellung, Werte der Basis haben Vorrang
  fillForm(); scheduleSave();
  toast('Setup „' + bs[i].name + '“ geladen' + (n ? ' – ' + n + (n === 1 ? ' leeres Feld' : ' leere Felder') + ' aus der Grundeinstellung ergänzt' : ''), { label: 'Rückgängig',
    fn: sameSession(() => { CUR.setup = old; fillForm(); scheduleSave(); toast('Vorheriges Setup zurück'); }) });
};

/* ---------- Neue Session: Strecke über GPS, Wetter automatisch ---------- */
const GPS_TRACK_KM = 8;   // bis zu dieser Entfernung gilt eine Strecke als erkannt

// Entfernung zweier Koordinaten in km (Haversine, Erdradius 6371 km)
function distKm(lat1, lon1, lat2, lon2) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
function nearestTrack(lat, lon) {
  let best = null;
  TRACKS.forEach(t => {
    if (typeof t.lat !== 'number' || typeof t.lon !== 'number') return;
    const km = distKm(lat, lon, t.lat, t.lon);
    if (!best || km < best.km) best = { t: t, km: km };
  });
  return best;
}
// reine GPS-Position, ohne Rückfall auf die Streckenkoordinate
function gpsPos() {
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(
      p => res({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => res(null),
      { timeout: 8000, maximumAge: 60000, enableHighAccuracy: false }
    );
  });
}
async function newSessionAuto() {
  await openSession(null);
  const me = CUR;                       // GPS/Wetter dauern bis 8 s – nur in diese Session schreiben
  const st = $('#w_status');
  st.textContent = 'Position wird bestimmt…';
  let note = '';
  const pos = await gpsPos();
  if (CUR !== me) return;
  if (pos) {
    const n = nearestTrack(pos.lat, pos.lon);
    if (n && n.km <= GPS_TRACK_KM) {
      CUR.trackId = n.t.id;
      $('#s_track').value = n.t.id;
      renderCornerFeedback();
      if (typeof renderPCalc === 'function') renderPCalc();   // Rechner nimmt den Anstieg der erkannten Strecke
      note = 'Strecke über GPS erkannt: ' + n.t.name + ' (' + n.km.toFixed(1) + ' km)';
      st.textContent = note + ' · Wetter wird geladen…';
      toast('Strecke: ' + n.t.name);
    } else {
      st.textContent = n
        ? 'Keine Strecke in der Nähe (nächste: ' + n.t.name + ', ' + n.km.toFixed(0) + ' km) – bitte selbst wählen.'
        : 'Keine Streckenkoordinate vorhanden – bitte Strecke selbst wählen.';
    }
    await fetchWeather({ lat: pos.lat, lon: pos.lon, src: 'GPS' });
    if (CUR !== me) return;
    if (note) st.textContent = note + ' · ' + st.textContent;
  } else {
    st.textContent = 'Kein GPS – Strecke bitte wählen, Wetter über die Streckenkoordinate…';
    await fetchWeather(null);
    if (CUR !== me) return;
  }
  resetBaseline();
}

/* ---------- Wetter ---------- */
function getCoords() {
  return new Promise(res => {
    const t = TRACKS.find(t => t.id === CUR.trackId);
    if (!navigator.geolocation) return res(t ? { lat: t.lat, lon: t.lon, src: 'Streckenkoordinate' } : null);
    navigator.geolocation.getCurrentPosition(
      p => res({ lat: p.coords.latitude, lon: p.coords.longitude, src: 'GPS' }),
      () => res(t ? { lat: t.lat, lon: t.lon, src: 'Streckenkoordinate' } : null),
      { timeout: 8000, maximumAge: 60000, enableHighAccuracy: false }
    );
  });
}
// von Hand abgerufen = Eingabe (anders als der automatische Abruf bei "Neue Session")
$('#w_fetch').onclick = async () => { const me = CUR; if (await fetchWeather(null) && CUR === me) scheduleSave(); };

/* Wetterabruf. coords = null -> Position selbst bestimmen (GPS, sonst Streckenkoordinate). */
// onlyEmpty: automatischer Abruf im Hintergrund, überschreibt keine eingetragenen Werte
async function fetchWeather(coords, onlyEmpty) {
  const st = $('#w_status');
  const me = CUR;                       // Antwort nur in die Session, für die abgerufen wurde
  let c = coords;
  if (!c) { st.textContent = 'Position wird bestimmt…'; c = await getCoords(); }
  if (CUR !== me || !CUR) return false;
  if (!c) { st.textContent = 'Keine Position verfügbar.'; return false; }
  st.textContent = 'Wetter wird geladen (' + c.src + ')…';
  try {
    const u = 'https://api.open-meteo.com/v1/forecast?latitude=' + c.lat.toFixed(4) + '&longitude=' + c.lon.toFixed(4) +
      '&current=temperature_2m,relative_humidity_2m,surface_pressure,pressure_msl,wind_speed_10m,wind_direction_10m,cloud_cover,precipitation&timezone=auto';
    const r = await fetch(u);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const w = j.current || j.current_weather;
    if (!w) throw new Error('unerwartete Antwort');
    if (CUR !== me || !CUR) return false;   // inzwischen andere Session offen
    CUR.weather = CUR.weather || {};
    const map = {
      air_temp: ['temperature_2m', 'temperature'], humidity: ['relative_humidity_2m'],
      pressure: ['surface_pressure', 'pressure_msl'], wind_speed: ['wind_speed_10m', 'windspeed'],
      wind_dir: ['wind_direction_10m', 'winddirection'], clouds: ['cloud_cover'], rain: ['precipitation']
    };
    let got = 0;
    Object.keys(map).forEach(k => {
      for (const src of map[k]) {
        if (w[src] !== undefined && w[src] !== null) {
          const have = CUR.weather[k] !== undefined && CUR.weather[k] !== null && CUR.weather[k] !== '';
          if (!(onlyEmpty && have)) CUR.weather[k] = w[src];
          got++; break;
        }
      }
    });
    if (!got) throw new Error('keine Messwerte in der Antwort');
    if (!CUR.weather.condition) CUR.weather.condition = (w.precipitation > 0 ? 'nass' : 'trocken');
    CUR.weather._src = 'Open-Meteo · ' + c.src + ' · ' + (w.time || '').replace('T', ' ');
    fillForm();
    st.textContent = CUR.weather._src + ' – Bahntemperatur bitte manuell messen.';
    toast('Wetter übernommen');
    return true;
  } catch (e) {
    st.textContent = 'Abruf fehlgeschlagen (offline?): ' + e.message + ' – Werte manuell eintragen.';
    return false;
  }
}
$('#w_gps').onclick = async () => {
  const t = TRACKS.find(t => t.id === CUR.trackId); if (!t) return;
  $('#w_status').textContent = 'GPS…';
  navigator.geolocation.getCurrentPosition(async p => {
    t.lat = +p.coords.latitude.toFixed(5); t.lon = +p.coords.longitude.toFixed(5); t.approx = false;
    await DB.put('tracks', t); TRACKS = await DB.all('tracks');
    $('#w_status').textContent = 'Koordinaten für ' + t.name + ' gespeichert: ' + t.lat + ', ' + t.lon;
    toast('Streckenkoordinate gesetzt');
  }, e => { $('#w_status').textContent = 'GPS nicht verfügbar: ' + e.message; }, { enableHighAccuracy: true, timeout: 10000 });
};

/* ---------- Rundenzeiten: bis zu drei Fahrer ----------
   Fahrer 1 ist immer der eigene Fahrer (CUR.laps).
   Fahrer 2 und 3 liegen in CUR.rivals, ihre Zeiten werden je Runde
   gegen Fahrer 1 verrechnet. Neueste Runde steht oben. */
const DCOL = ['', 'var(--acc)', '#5aa9e6', '#e6b45a'];

function drivers() {
  CUR.rivals = CUR.rivals || [];
  const d = [{ i: 1, name: (CUR.driver || DRIVER || 'Fahrer 1'), num: CUR.num || '', laps: (CUR.laps = CUR.laps || []) }];
  CUR.rivals.forEach((r, k) => {
    r.laps = r.laps || [];
    d.push({ i: k + 2, name: r.name || ('Fahrer ' + (k + 2)), num: r.num || '', laps: r.laps, ref: r });
  });
  return d;
}

function renderDrivers() {
  const h = $('#drvCfg'); if (!h) return;
  h.innerHTML = '';
  CUR.rivals = CUR.rivals || [];

  const r1 = el('div', 'drv');
  r1.appendChild(el('div', 'bn', '1'));
  // Der Name steht nur einmal, in der Sessionkarte (vorher zwei Felder, die nicht immer gleich waren).
  // Hier ein Knopf, der dorthin springt.
  const nm = CUR.driver || DRIVER || '';
  const n1 = el('button', 'drvname' + (nm ? '' : ' empty'), nm || 'Fahrer eintragen');
  n1.type = 'button'; n1.setAttribute('aria-label', 'Fahrer 1: ' + (nm || 'noch kein Name') + ' – in der Sessionkarte ändern');
  n1.onclick = () => { $('#grp_meta').open = true; const f = $('#s_driver'); f.scrollIntoView({ block: 'center' }); f.focus(); };
  const s1 = document.createElement('input');
  s1.type = 'text'; s1.className = 'nr'; s1.inputMode = 'numeric'; s1.placeholder = 'Nr.'; s1.value = CUR.num || '';
  s1.oninput = e => { CUR.num = e.target.value; renderLaps(); };
  r1.appendChild(n1); r1.appendChild(s1);
  h.appendChild(r1);

  CUR.rivals.forEach((r, k) => {
    const row = el('div', 'drv d' + (k + 2));
    row.appendChild(el('div', 'bn', String(k + 2)));
    const nm = document.createElement('input');
    nm.type = 'text'; nm.value = r.name || ''; nm.placeholder = 'Name Fahrer ' + (k + 2);
    nm.oninput = e => { r.name = e.target.value; renderLaps(); };
    const nr = document.createElement('input');
    nr.type = 'text'; nr.className = 'nr'; nr.inputMode = 'numeric'; nr.placeholder = 'Nr.'; nr.value = r.num || '';
    nr.oninput = e => { r.num = e.target.value; renderLaps(); };
    const x = el('button', 'x', '×');
    x.onclick = () => {
      const gone = CUR.rivals.splice(k, 1)[0]; renderDrivers(); renderLaps(); updateGroupSummaries(); scheduleSave();
      if ((gone.laps || []).length) toast('Fahrer ' + (k + 2) + ' mit ' + gone.laps.length + ' Runden entfernt', { label: 'Rückgängig',
        fn: sameSession(() => { CUR.rivals.splice(k, 0, gone); renderDrivers(); renderLaps(); updateGroupSummaries(); scheduleSave(); }) });
    };
    row.appendChild(nm); row.appendChild(nr); row.appendChild(x);
    h.appendChild(row);
  });

  if (CUR.rivals.length < 2) {
    const add = el('button', 'btn ghost', '+ Fahrer ' + (CUR.rivals.length + 2) + ' zum Mitmessen');
    add.onclick = () => {
      CUR.rivals.push({ name: '', num: '', laps: [] });
      renderDrivers(); renderLapButtons(); renderLaps();
    };
    h.appendChild(add);
  }
  renderLapButtons();
  const who = $('#lapWho');
  if (who) {
    const cur = who.value;
    who.innerHTML = '';
    drivers().forEach(d => who.appendChild(new Option(d.i + ' · ' + d.name + (d.num ? ' (#' + d.num + ')' : ''), String(d.i))));
    who.value = cur && cur <= drivers().length ? cur : '1';
  }
}

function renderLapButtons() {
  const h = $('#swLapBtns'); if (!h) return;
  h.innerHTML = '';
  drivers().forEach(d => {
    const b = el('button', 'd' + d.i);
    b.appendChild(el('div', 'bn', String(d.i)));
    b.appendChild(el('span', null, 'Runde ' + (d.num ? '#' + d.num : d.name)));
    const rt = el('span', 'rt', '–'); rt.id = 'rt' + d.i;
    b.appendChild(rt);
    b.disabled = !sw.run;
    b.onclick = () => lapFor(d.i);
    h.appendChild(b);
  });
  swPaint();
}

function lapsOf(i) {
  return i === 1 ? (CUR.laps = CUR.laps || []) : ((CUR.rivals[i - 2] || {}).laps || []);
}

/* Neue Streckenbestzeit (Bonus, Steffen 22.12.2026): Schlägt eine eben erfasste Runde von Fahrer 1 die bisher
   schnellste gültige Runde aller Sessions dieser Strecke, kurze Meldung. Wie beim lila Stern nur Fahrer 1, nur
   gültige Runden (keine Fehltipps); auf einer Strecke ohne frühere Zeit gibt es noch keinen Rekord zu schlagen. */
function checkTrackRecord(i, v) {
  if (i !== 1 || !CUR || !CUR.trackId || CUR.conflictCopy || !(v >= lapMinFor(CUR.trackId, CUR.laps))) return;
  let prev = null;
  SESSIONS.forEach(s => {
    if (!s || s.id === CUR.id || s.trackId !== CUR.trackId || s.conflictCopy) return;
    const b = bestOkOf(s); if (b !== null && (prev === null || b < prev)) prev = b;
  });
  if (prev === null) return;
  // zusätzlich gegen den bisherigen Rekord prüfen: unter 70 % davon ist es ein Fehltipp, auch wenn viele Fehltipps
  // die Mediangrenze der Session drücken
  const sane = x => x >= prev * 0.7;
  if (!sane(v)) return;
  const before = okLapsOf(CUR, (CUR.laps || []).slice(0, -1)).filter(sane), own = before.length ? Math.min.apply(null, before) : null;
  const rec = own !== null && own < prev ? own : prev;
  if (v < rec) toast('★ Deine neue Streckenbestzeit: ' + fmtLap(v) + ' (−' + (rec - v).toFixed(3) + ' s)', null, 4000);
}
function lapFor(i) {
  if (!sw.run) return;
  const now = performance.now();
  const v = +((now - (sw.last[i] || sw.t0)) / 1000).toFixed(3);
  sw.last[i] = now; sw.gen++;
  const n = nsec();
  if (n <= 1) {
    lapsOf(i).push(v); checkTrackRecord(i, v);
  } else {
    sw.buf[i] = sw.buf[i] || [];
    sw.buf[i].push(v);
    if (sw.buf[i].length >= n) {
      const arr = sw.buf[i];
      const lv = +arr.reduce((a, b) => a + b, 0).toFixed(3);
      lapsOf(i).push(lv); checkTrackRecord(i, lv);
      secLapsOf(i).push(arr.slice());
      sw.buf[i] = [];
    }
  }
  keepAlivePing();
  renderLaps(); renderWatch(); updateGroupSummaries();
  scheduleSave();          // auch Runden über die Lautstärketasten sofort sichern
}

function renderLaps() {
  const host = $('#lapTable'); if (!host) return;
  if (typeof ltRenderHint === 'function') ltRenderHint();
  const ds = drivers();
  const rows = Math.max.apply(null, ds.map(d => d.laps.length).concat([0]));
  host.innerHTML = '';
  if (!rows) {
    host.appendChild(el('div', 'hint', 'Noch keine Runden. Stoppuhr starten und je Fahrer die Rundentaste drücken, oder Zeit manuell eintragen.'));
    $('#lapStats').innerHTML = '';
    renderTurnBar();
    return;
  }
  const best = {};
  const lmin = {};   // Grenze je Fahrer aus seinen eigenen Runden – wie seine Bestzeit
  ds.forEach(d => { lmin[d.i] = lapMinFor(CUR.trackId, d.laps); });
  ds.forEach(d => { best[d.i] = bestOkOf(CUR, d.laps); });
  const allBest = Math.min(...Object.values(best).filter(v => v !== null));   // F1: lila

  const t = el('table', 'lt');
  let head = '<tr><th>Rd</th>';
  ds.forEach(d => { head += '<th style="color:' + DCOL[d.i] + '">' + esc((d.num ? '#' + String(d.num).slice(0, 6) + ' ' : '') + (d.name || ('F' + d.i)).slice(0, 9)) + '</th>'; });
  head += '<th></th></tr>';
  let body = '';
  for (let r = rows - 1; r >= 0; r--) {           // neueste Runde oben
    body += '<tr' + (r === rows - 1 ? ' class="newest"' : '') + '><td>' + (r + 1) + '.</td>';
    const v1 = ds[0].laps[r];
    ds.forEach(d => {
      const v = d.laps[r];
      if (v === undefined) { body += '<td style="color:var(--mute)">–</td>'; return; }
      let cell = esc(fmtLap(v));
      if (d.i > 1 && v1 !== undefined) {
        const g = v - v1;
        cell += '<small class="' + (g > 0 ? 'up' : 'dn') + '">' + (g > 0 ? '+' : '') + g.toFixed(3) + '</small>';
      }
      if (!(v >= lmin[d.i])) { body += '<td class="bad" title="unter ' + Math.round(lmin[d.i]) + ' s – zählt nicht"><span class="v">' + cell + '</span><small>zählt nicht</small></td>'; return; }
      body += '<td class="' + (v === best[d.i] ? 'best' + (v === allBest ? ' ob' : '') : '') + '">' + cell + '</td>';
    });
    body += '<td><button class="del" data-r="' + r + '">×</button></td></tr>';
  }
  t.innerHTML = head + body;
  host.appendChild(t);
  t.querySelectorAll('.del').forEach(b => {
    b.onclick = () => {
      const r = +b.dataset.r;
      ds.forEach(d => {
        // Sektoren gehören zur Runde – nur wenn beide Listen deckungsgleich sind (manuelle Runden haben keine)
        const sl = d.i === 1 ? CUR.secLaps : (d.ref || {}).secLaps;
        if (sl && sl.length === d.laps.length && sl.length > r) sl.splice(r, 1);
        if (d.laps.length > r) d.laps.splice(r, 1);
      });
      const ld = CUR.importInfo && CUR.importInfo.lapData;
      if (ld && ld.length === CUR.laps.length + 1 && ld.length > r) ld.splice(r, 1);
      renderLaps(); updateGroupSummaries();
    };
  });

  // Kopfzeile: wer ist absolut am schnellsten und wie weit sind die anderen weg
  const s = $('#lapStats');
  const withBest = ds.filter(d => best[d.i] !== null);
  let out = '';
  if (withBest.length) {
    const top = Math.min.apply(null, withBest.map(d => best[d.i]));
    const worst = Math.max.apply(null, withBest.map(d => best[d.i]));
    const span = Math.max(0.001, worst - top);
    const bar = el('div', 'cmpbar');
    withBest.slice().sort((a, b) => best[a.i] - best[b.i]).forEach(d => {
      const gap = best[d.i] - top;
      const row = el('div', 'cmprow' + (gap < 1e-9 ? ' best' : ''));
      row.appendChild(el('div', 'cn', (d.num ? '#' + d.num + ' ' : '') + (d.name || ('Fahrer ' + d.i))));
      const g = el('div', 'cmpgauge');
      const fill = document.createElement('i');
      fill.style.width = (gap < 1e-9 ? 100 : Math.max(6, 100 - (gap / span) * 70)) + '%';
      g.appendChild(fill); row.appendChild(g);
      const box = el('div');
      box.appendChild(el('div', 'cb', fmtLap(best[d.i])));
      box.appendChild(el('div', 'cd', gap < 1e-9 ? 'Bestzeit' : '+' + gap.toFixed(3)));
      row.appendChild(box);
      bar.appendChild(row);
    });
    s.innerHTML = '';
    s.appendChild(bar);
  } else {
    s.innerHTML = '';
  }
  const ns = nsec();
  ds.forEach(d => {
    const L = okLapsOf(CUR, d.laps);               // Statistik nur aus plausiblen Runden
    if (!L.length) return;
    const avg = L.reduce((a, b) => a + b, 0) / L.length;
    const sd = Math.sqrt(L.reduce((a, b) => a + (b - avg) * (b - avg), 0) / L.length);
    out += '<div>' + d.i + ' Beste<b style="color:' + DCOL[d.i] + '">' + fmtLap(best[d.i]) + '</b></div>';
    out += '<div>' + d.i + ' Ø · σ<b>' + fmtLap(avg) + ' · ' + sd.toFixed(3) + '</b></div>';
    // Ideal aus Sektoren: Summe der eigenen besten Sektoren. Nur Runden mit genau der aktuellen
    // Sektorzahl – nach einem Wechsel der Sektorzahl würden sonst S1 aus 3er- und 2er-Teilung vermischt.
    if (ns > 1) {
      const sl = (d.i === 1 ? (CUR.secLaps || []) : ((CUR.rivals[d.i - 2] || {}).secLaps || []))
        .filter(a => Array.isArray(a) && a.length === ns && a.every(v => Number.isFinite(v) && v > 0));
      // Doppelter Tastendruck (z. B. 0,3-s-Sektor) würde das Ideal unsinnig drücken: Runden mit einem Sektor
      // unter der Hälfte des Medians dieses Sektors zählen nicht.
      const med = k => { const v = sl.map(a => a[k]).sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
      const meds = sl.length ? sl[0].map((_, k) => med(k)) : [];
      const okl = sl.filter(a => a.every((v, k) => v >= meds[k] * 0.5));
      if (okl.length >= 2) {
        const bs = []; okl.forEach(a => a.forEach((v, k) => { if (bs[k] === undefined || v < bs[k]) bs[k] = v; }));
        const id = bs.reduce((a, b) => a + b, 0);
        if (best[d.i] - id > 0.0005) out += '<div>' + d.i + ' Ideal (' + ns + ' Sektoren)<b>' + fmtLap(id) + ' · −' + (best[d.i] - id).toFixed(3) + '</b></div>';
      }
    }
    if (d.i > 1) {
      const oD = new Set(okLapsOf(CUR, d.laps)), o1 = new Set(okLapsOf(CUR, ds[0].laps));   // Fehltipps nicht vergleichen
      const pair = d.laps.map((v, i) => (ds[0].laps[i] !== undefined && oD.has(v) && o1.has(ds[0].laps[i]) ? v - ds[0].laps[i] : null)).filter(x => x !== null);
      if (pair.length) {
        const sum = pair.reduce((a, b) => a + b, 0);
        out += '<div>Δ zu 1 (Ø)<b>' + (sum / pair.length > 0 ? '+' : '') + (sum / pair.length).toFixed(3) + '</b></div>';
        out += '<div>Δ zu 1 (Summe)<b>' + (sum > 0 ? '+' : '') + sum.toFixed(3) + '</b></div>';
      }
      if (best[1] !== null) {
        const bg = best[d.i] - best[1];
        out += '<div>Δ Bestzeit<b>' + (bg > 0 ? '+' : '') + bg.toFixed(3) + '</b></div>';
      }
    } else {
      const top3 = L.slice().sort((a, b) => a - b).slice(0, 3);
      out += '<div>Runden<b>' + L.length + (L.length < d.laps.length ? ' <small>(+' + (d.laps.length - L.length) + ' zu kurz)</small>' : '') + '</b></div>';
      out += '<div>Ø beste 3<b>' + fmtLap(top3.reduce((a, b) => a + b, 0) / top3.length) + '</b></div>';
    }
  });
  const grid = el('div', 'stats');
  grid.innerHTML = out;
  s.appendChild(grid);
  renderTurnBar();   // Bestzeit im Turn-Chip aktuell halten
}

$('#lapAdd').onclick = () => {
  const v = parseLap($('#lapInput').value);
  if (v === null) { toast('Format: 45.123 oder 1:02.345'); return; }
  const who = +($('#lapWho').value || 1);
  lapsOf(who).push(v); checkTrackRecord(who, v);
  $('#lapInput').value = ''; renderLaps(); updateGroupSummaries();
};
$('#lapInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('#lapAdd').click(); });

/* ---------- Sektoren ----------
   nsec = Anzahl Sektoren je Runde (1..4). Bei n > 1 erfasst jeder Tastendruck
   eine Sektorzeit; sind n Sektoren erfasst, ist ihre Summe die Rundenzeit.
   Die Sektorpunkte selbst werden je Strecke im Layout markiert (track.sectors). */
const SEC_MAX = 4;
function nsec() {
  const n = parseInt((CUR && CUR.nsec) || 1, 10);
  return (n >= 1 && n <= SEC_MAX) ? n : 1;
}
function secLapsOf(i) {
  if (i === 1) return (CUR.secLaps = CUR.secLaps || []);
  const r = CUR.rivals[i - 2] || {};
  return (r.secLaps = r.secLaps || []);
}
function curTrackObj() { return TRACKS.find(t => CUR && t.id === CUR.trackId) || null; }

/* ---------- Bildschirm wachhalten ----------
   Android: Bridge-Methode keepAwake (FLAG_KEEP_SCREEN_ON).
   Browser/WebView ohne Bridge: Screen Wake Lock API, falls vorhanden.
   Nach dem Stoppen bleibt der Bildschirm noch KEEP_AFTER_MS an. */
const KEEP_AFTER_MS = 5 * 60 * 1000;
let wakeLock = null, keepTimer = null, keepOn = false;
async function keepAwake(on) {
  keepOn = !!on;
  if (window.Android && typeof Android.keepAwake === 'function') {
    try { Android.keepAwake(!!on); } catch (e) { /* Bridge fehlt */ }
  }
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      await wakeLock.release(); wakeLock = null;
    }
  } catch (e) { /* nicht unterstützt oder verweigert */ }
  const k = $('#wa_keep');
  if (k) k.textContent = on
    ? 'Bildschirm bleibt an (Stoppuhr läuft, danach noch 5 Minuten).'
    : 'Bildschirm-Sperre wieder normal.';
}
// Wachhalten anstoßen bzw. die 5-Minuten-Nachlaufzeit neu starten
function keepAlivePing() {
  if (keepTimer) { clearTimeout(keepTimer); keepTimer = null; }
  keepAwake(true);
  keepTimer = setTimeout(() => { keepTimer = null; if (!sw.run) keepAwake(false); }, KEEP_AFTER_MS);
}

/* Stoppuhr-Zustand. t0 = Start bzw. letztes Nullen, last[i] = letzter Tastendruck
   von Fahrer i, stopAt = Zeitpunkt des Anhaltens (eingefrorene Anzeige),
   buf[i] = bereits erfasste Sektorzeiten der laufenden Runde. */
let sw = { t0: 0, last: {}, run: false, raf: null, buf: {}, stopAt: 0, gen: 0 };   // gen: zaehlt Start, Stopp und Zeitnahmen
// laufende Zeit von Fahrer i in Sekunden; gestoppt bleibt sie auf dem Stand des Anhaltens
function swElapsed(i) {
  const now = sw.run ? performance.now() : (sw.stopAt || sw.t0);
  return Math.max(0, (now - (sw.last[i] || sw.t0)) / 1000);
}
// schreibt die laufenden Zeiten in alle Anzeigen (Session-Ansicht und großer Screen)
function swPaint() {
  drivers().forEach(d => {
    const v = swElapsed(d.i).toFixed(1);
    const e = $('#rt' + d.i); if (e) e.textContent = v;
    const w = $('#wrt' + d.i); if (w) w.textContent = v;
  });
  const c = $('#wa_clock');
  if (c) c.textContent = swElapsed(1).toFixed(1);
}
function swTick() {
  if (!sw.run) return;
  swPaint();
  sw.raf = requestAnimationFrame(swTick);
}
function swToggle() {
  sw.gen++;
  if (!sw.run) {
    sw.run = true; sw.t0 = performance.now(); sw.stopAt = 0;
    sw.last = {}; sw.buf = {};
    drivers().forEach(d => sw.last[d.i] = sw.t0);
    keepAlivePing();
    swTick();
  } else {
    sw.run = false; cancelAnimationFrame(sw.raf);
    sw.stopAt = performance.now();
    keepAlivePing();          // Nachlauf: Bildschirm bleibt noch 5 Minuten an
  }
  $('#swStart').textContent = sw.run ? 'Stoppuhr stoppen' : 'Stoppuhr starten';
  $('#swStart').className = 'btn';     // Hauptaktion bleibt "Stoppuhr-Screen öffnen"
  renderLapButtons(); renderWatch();
}
/* Alle Fahrer auf 0: laufende Runden- und Sektorzeiten aller Fahrer beginnen neu.
   Bereits gespeicherte Runden bleiben erhalten.
   Fehler bis v2.6.4: im gestoppten Zustand wurden nur die internen Werte genullt,
   die große Uhr und die Fahreranzeigen zeigten weiter die alte Zeit an, weil
   nur die laufende Uhr (swTick) sie neu schreibt. */
function swReset() {
  // Stand vor dem Nullen merken: ein versehentlicher Tipp laesst sich 8 s lang zuruecknehmen
  const snap = { t0: sw.t0, last: Object.assign({}, sw.last), buf: JSON.parse(JSON.stringify(sw.buf)),
    stopAt: sw.stopAt, gen: sw.gen };
  const n = performance.now();
  sw.t0 = n; sw.buf = {}; sw.last = {};
  if (!sw.run) sw.stopAt = n;
  drivers().forEach(d => sw.last[d.i] = n);
  renderLapButtons(); renderWatch();
  toast(sw.run ? 'Alle Fahrer auf 0 – Zeit läuft neu' : 'Alle Fahrer auf 0', {
    label: 'Rückgängig',
    fn: () => {
      // nur, solange seitdem weder gestartet/gestoppt noch eine Zeit genommen wurde
      if (sw.gen !== snap.gen) { toast('Nicht mehr möglich – inzwischen wurde gemessen'); return; }
      sw.t0 = snap.t0; sw.last = snap.last; sw.buf = snap.buf; sw.stopAt = snap.stopAt;
      renderLapButtons(); renderWatch();
      toast('Zeiten wiederhergestellt');
    }
  });
}
$('#swStart').onclick = swToggle;
$('#swReset').onclick = swReset;
$('#swScreen').onclick = () => { renderWatch(); show('watch'); };

/* ---------- Stoppuhr als eigener Screen ----------
   Große Tasten, laufende Zeit, Sektoranzeige und Streckenlayout mit Sektorpunkten. */
$('#wa_run').onclick = swToggle;
$('#wa_reset').onclick = swReset;
$('#wa_turn').onclick = () => endTurn();
$('#wa_nsec').onchange = e => {
  if (!CUR) return;
  CUR.nsec = parseInt(e.target.value, 10) || 1;
  sw.buf = {};
  scheduleSave();
  renderWatch(); renderLapButtons();
};

function renderWatch() {
  if (!CUR) return;
  const t = curTrackObj();
  const n = nsec();
  const tl = dayTurns(CUR), tn = tl.findIndex(x => x.id === CUR.id) + 1;
  $('#wa_track').textContent = [(t ? t.name : 'Session'), tl.length ? 'Turn ' + tn : '', CUR.type || ''].filter(Boolean).join(' · ');
  // Turn beenden auch hier – nur bei stehender Uhr, damit ein Handschuh-Fehltipp im Training nichts beendet
  const wt = $('#wa_turn');
  if (wt) {
    const today = CUR.date === todayISO(), lastT = tn === tl.length;
    wt.classList.toggle('hidden', sw.run || !today || !lastT || !(CUR.laps || []).length);
    wt.textContent = 'Turn ' + tn + ' beenden';
  }
  $('#wa_nsec').value = String(n);
  $('#wa_run').textContent = sw.run ? 'STOPP' : 'START';
  $('#wa_run').className = 'wrun' + (sw.run ? ' stop' : '');
  $('#wa_reset').className = 'wreset';
  if (typeof volSync === 'function') volSync();

  // Zustandszeile: welcher Sektor kommt als nächstes
  const done = (sw.buf[1] || []).length;
  $('#wa_state').textContent = n > 1
    ? ('Sektor ' + Math.min(done + 1, n) + ' von ' + n + (done ? ' · erfasst: ' + (sw.buf[1] || []).map(v => v.toFixed(3)).join(' | ') : ''))
    : (sw.run ? 'Rundenzeit läuft' : 'gestoppt');

  // große Tasten je Fahrer, mit Sektor- und Rundentabelle
  const best = bestTimes();
  const h = $('#wa_btns'); h.innerHTML = '';
  drivers().forEach(d => {
    const b = el('button', 'wbtn d' + d.i);
    const top = el('div', 'wtop2');
    top.appendChild(el('div', 'wnm', (d.num ? '#' + d.num + ' ' : '') + (d.name || ('Fahrer ' + d.i))));
    const rt = el('div', 'wnow', '–'); rt.id = 'wrt' + d.i;
    top.appendChild(rt);
    b.appendChild(top);
    b.appendChild(el('div', 'wsub', n > 1
      ? ('Sektor ' + Math.min(((sw.buf[d.i] || []).length) + 1, n) + ' von ' + n)
      : 'Rundenzeit'));
    b.appendChild(secTable(d, n, best));
    b.disabled = !sw.run;
    b.onclick = () => lapFor(d.i);
    h.appendChild(b);
  });

  // letzte Runde inkl. Sektorzeiten
  const laps = CUR.laps || [], secs = CUR.secLaps || [];
  const last = laps.length ? laps[laps.length - 1] : null;
  const lastSec = secs.length ? secs[secs.length - 1] : null;
  let txt = '';
  if (last !== null) {
    txt = 'Letzte Runde ' + fmtLap(last);
    if (lastSec) txt += '  =  ' + lastSec.map(v => v.toFixed(3)).join(' + ');
    if (laps.length) { const b = bestOkOf(CUR, laps), n = okLapsOf(CUR, laps).length; txt += (b !== null ? '  ·  Beste ' + fmtLap(b) : '') + '  ·  ' + n + ' Rd' + (n < laps.length ? ' (+' + (laps.length - n) + ' zu kurz)' : ''); }
  } else {
    txt = 'Noch keine Runde erfasst.';
  }
  $('#wa_last').textContent = txt;

  renderWatchLayout(t, n);
  swPaint();
}
/* Bestzeiten: je Fahrer (persoenlich) und ueber alle Fahrer (absolut),
   getrennt fuer jeden Sektor und fuer die Rundenzeit.
   Rueckgabe: { own: {fahrer: {s:[...], lap}}, all: {s:[...], lap} } */
function bestTimes() {
  const ds = drivers();
  const own = {}, all = { s: [], lap: null };
  ds.forEach(d => {
    const secs = (d.i === 1 ? (CUR.secLaps || []) : ((CUR.rivals[d.i - 2] || {}).secLaps || []));
    const o = { s: [], lap: null };
    secs.forEach(arr => arr.forEach((v, k) => {
      if (o.s[k] === undefined || v < o.s[k]) o.s[k] = v;
      if (all.s[k] === undefined || v < all.s[k]) all.s[k] = v;
    }));
    okLapsOf(CUR, d.laps).forEach(v => {               // Fehltipps (unter der Mindestzeit) sind keine Bestzeit
      if (o.lap === null || v < o.lap) o.lap = v;
      if (all.lap === null || v < all.lap) all.lap = v;
    });
    own[d.i] = o;
  });
  return { own: own, all: all };
}

/* Tabelle im Fahrerknopf: letzte erfasste Sektorzeiten + Rundenzeit.
   Farben wie in der Formel 1: grün = eigene Bestzeit, lila = Bestzeit über alle Fahrer. */
function secTable(d, n, best) {
  const wrap = el('div', 'wsec');
  const secs = (d.i === 1 ? (CUR.secLaps || []) : ((CUR.rivals[d.i - 2] || {}).secLaps || []));
  const lastSec = secs.length ? secs[secs.length - 1] : null;
  const buf = sw.buf[d.i] || [];
  const lastLap = d.laps.length ? d.laps[d.laps.length - 1] : null;
  const o = (best.own[d.i] || { s: [], lap: null }), a = best.all;

  const head = el('div', 'wrow');
  head.appendChild(el('div', 'wh wlab', 'Rd ' + (d.laps.length || '–')));
  for (let k = 0; k < n; k++) head.appendChild(el('div', 'wh', n > 1 ? 'S' + (k + 1) : 'Zeit'));
  for (let k = n; k < 4; k++) head.appendChild(el('div', 'wh', ''));
  head.appendChild(el('div', 'wh', 'Runde'));
  wrap.appendChild(head);

  const row = el('div', 'wrow');
  row.appendChild(el('div', 'wlab', 'letzte'));
  for (let k = 0; k < 4; k++) {
    if (k >= n) { row.appendChild(el('div', '', '')); continue; }
    let v = null;
    if (buf.length > k) v = buf[k];                 // laufende Runde
    else if (lastSec && lastSec.length > k) v = lastSec[k];
    const c = el('b', null, v === null ? '·' : v.toFixed(2));
    if (v !== null) {
      if (a.s[k] !== undefined && v <= a.s[k] + 1e-9) c.classList.add('ob');
      else if (o.s[k] !== undefined && v <= o.s[k] + 1e-9) c.classList.add('pb');
    }
    row.appendChild(c);
  }
  const lc = el('b', 'lap', lastLap === null ? '·' : fmtLap(lastLap));
  if (lastLap !== null) {
    if (a.lap !== null && lastLap <= a.lap + 1e-9) { lc.classList.remove('lap'); lc.classList.add('ob'); }
    else if (o.lap !== null && lastLap <= o.lap + 1e-9) { lc.classList.remove('lap'); lc.classList.add('pb'); }
  }
  row.appendChild(lc);
  wrap.appendChild(row);

  if (o.lap !== null) {
    const r2 = el('div', 'wrow');
    r2.appendChild(el('div', 'wlab', 'beste'));
    for (let k = 0; k < 4; k++) {
      if (k >= n) { r2.appendChild(el('div', '', '')); continue; }
      const v = o.s[k];
      const c = el('b', null, v === undefined ? '·' : v.toFixed(2));
      if (v !== undefined) c.classList.add(a.s[k] !== undefined && v <= a.s[k] + 1e-9 ? 'ob' : 'pb');
      r2.appendChild(c);
    }
    const bc = el('b', 'lap', fmtLap(o.lap));
    bc.classList.remove('lap');
    bc.classList.add(a.lap !== null && o.lap <= a.lap + 1e-9 ? 'ob' : 'pb');
    r2.appendChild(bc);
    wrap.appendChild(r2);
  }
  return wrap;
}

/* ODbL-Namensnennung unter Layouts aus OpenStreetMap (erkennbar am Vermerk im SVG,
   gilt auch für Schaafheim). Steht unter dem Bild, nicht darin: die Marker im Bild
   sind in Prozent der Bildfläche gesetzt und dürfen nicht verrutschen. */
function isOsmImg(src) {
  return !!src && src.indexOf('data:image/svg+xml') === 0 && src.indexOf('OpenStreetMap') > -1;
}
/* Sektorpunkte, die der Generator ins OSM-Layout geschrieben hat (data-sectors: Start/Ziel
   zuerst, dann die Grenzen in Fahrtrichtung, als Anteil von Bildbreite/-höhe – dasselbe
   Format wie beim Antippen). dir = Fahrtrichtung belegt. Ohne Angabe: null. */
function imgSectors(src) {
  if (!isOsmImg(src)) return null;
  let svg; try { svg = decodeURIComponent(src.slice(src.indexOf(',') + 1)); } catch (e) { return null; }
  const m = svg.match(/data-sectors="([^"]+)"(?: data-dir="([01])")?/);
  if (!m) return null;
  const pts = m[1].split(';').map(p => { const v = p.split(',').map(Number); return { x: v[0], y: v[1] }; });
  if (pts.length < 2 || pts.some(p => !(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1))) return null;
  return { pts, dir: m[2] === '1' };
}
function osmCredit(wrap, src) {
  const n = wrap.nextElementSibling;
  if (n && n.classList.contains('osmcredit')) n.remove();
  if (isOsmImg(src)) wrap.insertAdjacentElement('afterend', el('div', 'osmcredit', 'Kartendaten © OpenStreetMap-Mitwirkende (ODbL)'));
}

function renderWatchLayout(t, n) {
  const wrap = $('#wa_layout'); wrap.innerHTML = '';
  osmCredit(wrap, t && t.img);
  if (!t || !t.img) {
    wrap.appendChild(el('div', 'hint', 'Kein Layoutbild für diese Strecke. Sektorpunkte können unter Strecken gesetzt werden.'));
    return;
  }
  const img = document.createElement('img'); img.src = t.img; wrap.appendChild(img);
  const pts = (t.sectors || []).slice(0, n);
  pts.forEach((p, i) => {
    const m = el('div', 'mk sec' + (i === 0 ? ' sf' : ''), i === 0 ? 'S/Z' : String(i + 1));
    m.style.left = p.x * 100 + '%'; m.style.top = p.y * 100 + '%';
    wrap.appendChild(m);
  });
  if (n > 1 && pts.length < n) {
    wrap.appendChild(el('div', 'hint', 'Nur ' + pts.length + ' von ' + n + ' Sektorpunkten markiert (Strecken → Streckenlayout).'));
  }
}

/* ---------- Kurven-Feedback ---------- */
function renderCornerFeedback() {
  const t = TRACKS.find(t => t.id === CUR.trackId);
  const wrap = $('#cf_layout'); wrap.innerHTML = '';
  osmCredit(wrap, t && t.corners && t.corners.length ? t.img : null);
  const list = $('#cf_list'); list.innerHTML = '';
  if (!t || !t.corners || !t.corners.length) {
    list.appendChild(el('div', 'hint', 'Für diese Strecke sind noch keine Kurven angelegt.'));
    return;
  }
  if (t.img) {
    const img = document.createElement('img'); img.src = t.img; wrap.appendChild(img);
    t.corners.forEach(c => {
      const m = el('div', 'mk', String(c.n));
      m.style.left = c.x * 100 + '%'; m.style.top = c.y * 100 + '%';
      m.onclick = () => { const e = document.getElementById('cf_' + c.n); if (e) e.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
      wrap.appendChild(m);
    });
  }
  CUR.corners = CUR.corners || [];
  t.corners.forEach(c => {
    let rec = CUR.corners.find(x => x.n === c.n);
    if (!rec) { rec = { n: c.n, rate: 0, note: '' }; CUR.corners.push(rec); }
    const box = el('div', 'cf'); box.id = 'cf_' + c.n;
    const h = el('div', 'h');
    h.appendChild(el('div', 'num', String(c.n)));
    h.appendChild(el('div', 'nm', c.note || 'Kurve ' + c.n));
    box.appendChild(h);
    const lab = el('div', 'seglab');
    lab.appendChild(el('span', null, 'Untersteuern')); lab.appendChild(el('span', null, 'neutral')); lab.appendChild(el('span', null, 'Übersteuern'));
    box.appendChild(lab);
    const seg = el('div', 'seg');
    [-3, -2, -1, 0, 1, 2, 3].forEach(v => {
      const b = el('button', rec.rate === v ? 'on' : '', v > 0 ? '+' + v : String(v));
      b.onclick = () => { rec.rate = v; renderCornerFeedback(); updateGroupSummaries(); };
      seg.appendChild(b);
    });
    box.appendChild(seg);
    const i = document.createElement('input');
    i.type = 'text'; i.placeholder = 'Notiz (Bremspunkt, Linie, Grip…)'; i.value = rec.note || '';
    i.oninput = e => { rec.note = e.target.value; };
    box.appendChild(i);
    list.appendChild(box);
  });
}

/* ---------- Strecken ---------- */
/* Streckenliste mit Suche und Länder-Chips. Eigene Strecken (mit Sessions) stehen oben,
   damit man unter 64 Standardstrecken nicht suchen muss. */
function renderTracks() {
  const host = $('#trackList'); host.innerHTML = '';
  const q = normTrackName($('#trackSearch').value);
  // Chips: nur zeigen, wenn es mehr als ein Land gibt
  const cnt = {}; TRACKS.forEach(t => { const c = t.country || '-'; cnt[c] = (cnt[c] || 0) + 1; });
  const ccs = Object.keys(cnt).sort((a, b) => ccOrder(a === '-' ? '' : a, b === '-' ? '' : b));
  if (TRACK_CC && !cnt[TRACK_CC]) TRACK_CC = '';
  const chips = $('#trackCountry'); chips.innerHTML = '';
  chips.hidden = ccs.length < 2;
  const chip = (val, label, n) => {
    const b = el('button', 'chip' + (TRACK_CC === val ? ' on' : ''));
    b.type = 'button'; b.setAttribute('aria-pressed', TRACK_CC === val ? 'true' : 'false');
    b.appendChild(el('span', null, label)); b.appendChild(el('small', null, String(n)));
    b.onclick = () => {
      TRACK_CC = val; DB.put('meta', { k: 'trackCountry', v: val });
      renderTracks();
    };
    chips.appendChild(b);
  };
  chip('', 'Alle', TRACKS.length);
  ccs.forEach(c => chip(c, c === '-' ? 'Ohne Land' : ccLabel(c), cnt[c]));
  const onChip = chips.querySelector('.chip.on');                 // gewählten Chip sichtbar halten (schmale Displays)
  if (onChip && !chips.hidden && onChip.scrollIntoView) onChip.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  const showFlag = !TRACK_CC && ccs.length > 1;
  const nSess = {}; SESSIONS.forEach(s => { nSess[s.trackId] = (nSess[s.trackId] || 0) + 1; });
  // Treffer auch über andere Namen derselben Bahn (TRACK_ALIAS, z.B. „Bellof“ -> Oppenrod)
  const match = t => !q || normTrackName(t.name).indexOf(q) >= 0 || normTrackName(t.note).indexOf(q) >= 0
    || Object.keys(TRACK_ALIAS).some(k => TRACK_ALIAS[k] === trackKey(t.name) && k.indexOf(q) >= 0);
  const hits = TRACKS.filter(t => (!TRACK_CC || (t.country || '-') === TRACK_CC) && match(t))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  if (!hits.length) {
    const e = el('div', 'empty');
    // Treffer in anderen Ländern? Dann nur den Länderfilter lösen, die Suche bleibt stehen
    const elsewhere = TRACK_CC ? TRACKS.filter(match).length : 0;
    const qt = $('#trackSearch').value.trim();
    e.appendChild(el('div', null, elsewhere ? '„' + qt + '“ liegt nicht in ' + (TRACK_CC === '-' ? 'dieser Auswahl' : (COUNTRIES[TRACK_CC] || {}).name || TRACK_CC) + ' – ' + elsewhere + ' Treffer in anderen Ländern.'
      : q ? 'Keine Strecke zu „' + qt + '“' : 'Hier gibt es noch keine Strecke.'));
    const row = el('div', 'btnrow'); row.style.marginTop = '16px';
    if (q || TRACK_CC) {
      const r = el('button', 'btn ghost', elsewhere ? 'Alle Länder' : 'Alle zeigen');
      r.onclick = () => { if (!elsewhere) $('#trackSearch').value = ''; TRACK_CC = ''; DB.put('meta', { k: 'trackCountry', v: '' }); renderTracks(); };
      row.appendChild(r);
    }
    const n = el('button', 'btn primary', 'Neue Strecke');
    n.onclick = () => { openTrack(null); if (q) { $('#t_name').value = $('#trackSearch').value.trim(); CURTRACK.name = $('#t_name').value; } };
    row.appendChild(n); e.appendChild(row);
    host.appendChild(e); return;
  }
  const mine = hits.filter(t => nSess[t.id]), rest = hits.filter(t => !nSess[t.id]);
  const block = (title, arr) => {
    if (!arr.length) return;
    if (title) host.appendChild(el('div', 'listhead', title));
    const l = el('div', 'list');
    arr.forEach(t => {
      const it = el('div', 'item'); const m = el('div', 'm');
      m.appendChild(el('div', 't', (showFlag && COUNTRIES[t.country] ? COUNTRIES[t.country].flag + ' ' : '') + t.name));
      const n = nSess[t.id] || 0;
      m.appendChild(el('div', 's', (t.corners || []).length + ' Kurven · ' + (t.img ? 'Layout vorhanden' : 'kein Layout') +
        ' · ' + n + ' Sessions' + ((t.pts && t.pts.length) ? ' · ' + t.pts.length + ' Messpunkte' : '') +
        (t.approx ? ' · Koordinate ungefähr' : '')));
      it.appendChild(m); it.appendChild(el('div', 'b chev', '›'));
      it.onclick = () => openTrack(t.id);
      l.appendChild(it);
    });
    host.appendChild(l);
  };
  // Überschriften nur, wenn es beide Gruppen gibt
  if (mine.length && rest.length) { block('Deine Strecken', mine); block('Weitere Strecken', rest); }
  else block('', hits);
}
$('#trackSearch').addEventListener('input', renderTracks);
$('#newTrack').onclick = () => openTrack(null);

let addMode = false, secMode = false;
/* Stand beim Öffnen des Editors. Hat der Abgleich die Strecke inzwischen geändert, wird beim Speichern
   zusammengeführt: Was der Nutzer hier nicht angefasst hat, kommt vom anderen Gerät; Bild und Punkte bleiben
   als Einheit, die andere Fassung liegt dann unter „Weitere Bilder“. Rückgabe true = etwas übernommen. */
let TRACK_BASE = null;
async function mergeOpenTrack(t, base) {
  const now = base && base.id === t.id ? await DB.get('tracks', t.id) : null;
  const same = (a, b) => recKey(a === undefined || a === '' ? null : a) === recKey(b === undefined || b === '' ? null : b);
  const lay = x => [x.img || null, x.corners || [], x.sectors || [], x.gps || null];
  if (!now) return false;
  let got = false;
  if (!same(lay(now), lay(base)) && !same(lay(now), lay(t))) {
    if (same(lay(t), lay(base))) { ['img', 'corners', 'sectors', 'gps'].forEach(k => { if (now[k] === undefined) delete t[k]; else t[k] = now[k]; }); got = true; }
    else {
      const log = await mergeLog(), l = log.length;
      if (now.img !== t.img) setAsideImg(log, t.id, now.img);
      if (!same(lay(now).slice(1, 3), lay(t).slice(1, 3))) setAsideMarks(log, t.id, now);
      if (log.length > l) await DB.put('meta', { k: 'tracks_merged', v: log });
    }
  }
  for (const k of Object.keys(now)) {
    if (['id', 'updatedAt', 'img', 'corners', 'sectors', 'gps'].indexOf(k) >= 0 || same(now[k], base[k]) || same(now[k], t[k])) continue;
    if (same(t[k], base[k])) { t[k] = now[k]; got = true; }
    else if (k === 'note' && String(t.note).indexOf(now.note) < 0) { t.note = [t.note, now.note].filter(Boolean).join(' · '); got = true; }
  }
  return got;
}
function openTrack(id, stay) {            // stay: Ansicht ist schon offen, nur neu füllen
  CURTRACK = id ? JSON.parse(JSON.stringify(TRACKS.find(t => t.id === id))) : { id: uid(), name: '', lat: null, lon: null, corners: [], img: null, note: '', approx: false };
  $('#t_name').value = CURTRACK.name || '';
  $('#t_lat').value = CURTRACK.lat === null ? '' : CURTRACK.lat;
  $('#t_lon').value = CURTRACK.lon === null ? '' : CURTRACK.lon;
  $('#t_note').value = CURTRACK.note || '';
  const tc = $('#t_country'); tc.innerHTML = '';
  tc.appendChild(new Option('Ohne Land', ''));
  Object.keys(COUNTRIES).forEach(c => tc.appendChild(new Option(ccLabel(c), c)));
  // neue Strecke: Land des aktiven Filters vorschlagen
  if (!id && TRACK_CC && TRACK_CC !== '-') CURTRACK.country = TRACK_CC;
  tc.value = CURTRACK.country || '';
  const np = (CURTRACK.pts || []).length;
  $('#t_approx').textContent = CURTRACK.approx
    ? 'Koordinate ist eine grobe Ortsangabe (nur für den Wetterabruf). An der Strecke einmal GPS übernehmen.'
    : (np ? (DEFAULT_TRACKS.some(d => d.src === 'ltdb' && trackKey(d.name) === trackKey(CURTRACK.name)) ? 'Koordinate aus einer Laptimer-Streckendatenbank · ' : 'Koordinate aus deiner .otrack-Datei · ') + np + ' Messpunkt' + (np > 1 ? 'e' : '') + ' (Start/Ziel + Zwischenzeiten) hinterlegt.' : 'Koordinate exakt.');
  CURTRACK.sectors = CURTRACK.sectors || [];
  TRACK_BASE = id ? JSON.parse(JSON.stringify(CURTRACK)) : null;
  if (rec.on) stopRec();
  $('#t_recStop').classList.add('hidden');
  $('#t_recStart').classList.remove('hidden');
  recInfo('Alternativ eine Runde langsam abfahren – die App zeichnet die GPS-Spur auf und erzeugt daraus ein maßstabsgetreues Layout mit Längenangabe.');
  addMode = false; secMode = false; updateTrackModes();
  $('#t_del').classList.toggle('hidden', !id);
  renderTrackLayout();
  if (window.BestOf) BestOf.render(id);   // Best of trocken/nass, frisch aus den Sessions (bestof.js)
  if (window.Spiel) Spiel.tile(id);       // Kachel „Strecke üben“ (nur gespeicherte Strecken mit Layoutlinie)
  renderSplit(id);                        // „Wieder trennen“ für früher hier hineingelegte eigene Strecken
  if (!stay) show('track');
}
$('#t_country').addEventListener('change', e => { if (CURTRACK) CURTRACK.country = e.target.value; });
['t_name', 't_lat', 't_lon', 't_note'].forEach(id => {
  $('#' + id).addEventListener('input', e => {
    if (!CURTRACK) return;
    const k = id.slice(2);
    CURTRACK[k === 'lat' || k === 'lon' ? k : k] = (k === 'lat' || k === 'lon') ? num(e.target.value) : e.target.value;
  });
});
$('#t_addMode').onclick = () => {
  addMode = !addMode; if (addMode) secMode = false;
  updateTrackModes();
};
$('#t_secMode').onclick = () => {
  secMode = !secMode; if (secMode) addMode = false;
  updateTrackModes();
};
function updateTrackModes() {
  $('#t_addMode').textContent = 'Kurve setzen: ' + (addMode ? 'AN' : 'AUS');
  $('#t_secMode').textContent = 'Sektorpunkt setzen: ' + (secMode ? 'AN' : 'AUS');
  $('#t_addMode').className = 'btn' + (addMode ? ' primary' : '');
  $('#t_secMode').className = 'btn' + (secMode ? ' primary' : '');
  $('#t_layout').classList.toggle('arm', addMode || secMode);
}
$('#t_undo').onclick = () => { CURTRACK.corners.pop(); renderTrackLayout(); };
$('#t_secUndo').onclick = () => {
  CURTRACK.sectors = CURTRACK.sectors || [];
  CURTRACK.sectors.pop(); renderTrackLayout();
};
/* Knopf „Sektoren aus Bild übernehmen“ (Steffens Entscheidung, v2.16): nur auf Tipp,
   nie automatisch. Eigene Punkte werden erst nach Rückfrage ersetzt, Rückgängig per Toast.
   Geändert wird wie beim Antippen nur die offene Strecke – gesichert mit „Speichern“. */
$('#t_secFromImg').onclick = async () => {
  const is = imgSectors(CURTRACK.img);
  if (!is || is.pts.length > SEC_MAX) return;
  const old = (CURTRACK.sectors || []).slice();
  if (JSON.stringify(old) === JSON.stringify(is.pts)) { toast('Die Sektoren aus dem Bild sind schon übernommen'); return; }
  if (old.length && !(await askSheet(old.length > 1 ? 'Deine ' + old.length + ' Sektorpunkte ersetzen?' : 'Deinen Sektorpunkt ersetzen?',
    'Die Punkte aus dem Bild ersetzen die, die du markiert hast. Danach kannst du es rückgängig machen.', 'Ersetzen'))) return;
  CURTRACK.sectors = is.pts.map(p => ({ x: p.x, y: p.y }));
  secMode = false; updateTrackModes(); renderTrackLayout();
  toast(is.pts.length + ' Sektoren übernommen – mit „Speichern“ sichern', {
    label: 'Rückgängig', fn: () => { CURTRACK.sectors = old; renderTrackLayout(); }
  });
};
$('#t_imgDel').onclick = () => { CURTRACK.img = null; renderTrackLayout(); };
$('#t_img').onchange = e => loadImage(e, d => { CURTRACK.img = d; renderTrackLayout(); toast('Bild geladen'); });
/* ---------- Layout per GPS aufzeichnen ----------
   Eine Runde langsam abfahren; die Spur wird als Polylinie in ein SVG gezeichnet.
   Maßstab: gleiche Skalierung in x und y, Maßstabsbalken 100 m im Bild.
   Es wird nichts geglättet außer einer Mindestdistanz zwischen zwei Punkten. */
const REC_MIN_M = 3;          // Punkte dichter als 3 m werden verworfen
let rec = { on: false, id: null, pts: [], len: 0 };

function mPerDeg(lat) {
  return { x: 111320 * Math.cos(lat * Math.PI / 180), y: 110540 };
}
function recInfo(txt) { $('#t_recinfo').textContent = txt; }

$('#t_recStart').onclick = () => {
  if (!navigator.geolocation) { toast('Kein GPS verfügbar'); return; }
  rec = { on: true, id: null, pts: [], len: 0 };
  $('#t_recStart').classList.add('hidden');
  $('#t_recStop').classList.remove('hidden');
  keepAlivePing();          // Bildschirm während der Aufzeichnung an
  recInfo('Aufzeichnung läuft – eine Runde fahren. 0 Punkte.');
  rec.id = navigator.geolocation.watchPosition(p => {
    const c = p.coords;
    const last = rec.pts[rec.pts.length - 1];
    if (last) {
      const d = distKm(last.lat, last.lon, c.latitude, c.longitude) * 1000;
      if (d < REC_MIN_M) return;
      rec.len += d;
    }
    rec.pts.push({ lat: c.latitude, lon: c.longitude, acc: c.accuracy, t: Date.now() });
    recInfo('Aufzeichnung läuft – ' + rec.pts.length + ' Punkte, ' + Math.round(rec.len) + ' m'
      + (c.accuracy ? ' (Genauigkeit ±' + Math.round(c.accuracy) + ' m)' : ''));
  }, e => {
    recInfo('GPS-Fehler: ' + e.message);
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
};

$('#t_recStop').onclick = () => stopRec();

function stopRec() {
  if (rec.id !== null && navigator.geolocation) navigator.geolocation.clearWatch(rec.id);
  rec.on = false; rec.id = null;
  $('#t_recStop').classList.add('hidden');
  $('#t_recStart').classList.remove('hidden');
  if (rec.pts.length < 10) {
    recInfo('Zu wenige Punkte (' + rec.pts.length + ') – Aufzeichnung verworfen. Mindestens 10 Punkte nötig.');
    return;
  }
  const out = buildLayoutFromTrack(rec.pts);
  CURTRACK.img = out.svg;
  CURTRACK.gps = { pts: rec.pts, len: Math.round(out.len), rec: Date.now(), from: 'rec' };   // beginnt dort, wo Start gedrückt wurde
  if (!CURTRACK.lat || !CURTRACK.lon) {
    CURTRACK.lat = +rec.pts[0].lat.toFixed(5);
    CURTRACK.lon = +rec.pts[0].lon.toFixed(5);
    CURTRACK.approx = false;
    $('#t_lat').value = CURTRACK.lat; $('#t_lon').value = CURTRACK.lon;
  }
  renderTrackLayout();
  recInfo('Layout erzeugt: ' + rec.pts.length + ' Punkte, Streckenlänge ' + Math.round(out.len)
    + ' m. Sektorpunkte lassen sich jetzt auf der Linie markieren. Speichern nicht vergessen.');
  toast('Layout aus GPS erzeugt');
}

/* ---------- Layout aus KML/GPX-Datei ----------
   Liest die Spuren aus einer Datei des GPS-Geraets. Enthaelt sie bereits
   einzelne Runden (Placemarks mit "Path"), werden diese verwendet; sonst
   werden Runden ueber die Wiederkehr an einem Referenzpunkt erkannt.
   Anschliessend werden alle sauberen Runden gemittelt - das nimmt das
   GPS-Rauschen raus, ohne die Form zu verfaelschen. */
function parseTrackFile(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) return [];
  const out = [];
  // KML: <Placemark><name>... Path</name>...<coordinates>lon,lat,alt ...
  doc.querySelectorAll('Placemark').forEach(pm => {
    const nm = (pm.querySelector('name') || {}).textContent || '';
    if (!/Path/i.test(nm)) return;
    if (/Out\s*Lap|In\s*Lap/i.test(nm)) return;
    const c = pm.querySelector('coordinates');
    if (!c || !c.textContent) return;
    const pts = [];
    c.textContent.trim().split(/\s+/).forEach(tok => {
      const q = tok.split(',');
      if (q.length >= 2) {
        const lon = parseFloat(q[0]), lat = parseFloat(q[1]);
        if (isFinite(lat) && isFinite(lon)) pts.push({ lat: lat, lon: lon });
      }
    });
    if (pts.length > 50) out.push(pts);
  });
  if (out.length) return out;
  // GPX: <trkpt lat lon> oder KML ohne Rundenaufteilung -> eine lange Spur
  const all = [];
  doc.querySelectorAll('trkpt, rtept').forEach(e => {
    const lat = parseFloat(e.getAttribute('lat')), lon = parseFloat(e.getAttribute('lon'));
    if (isFinite(lat) && isFinite(lon)) all.push({ lat: lat, lon: lon });
  });
  if (!all.length) {
    doc.querySelectorAll('coordinates').forEach(c => {
      (c.textContent || '').trim().split(/\s+/).forEach(tok => {
        const q = tok.split(',');
        if (q.length >= 2) {
          const lon = parseFloat(q[0]), lat = parseFloat(q[1]);
          if (isFinite(lat) && isFinite(lon)) all.push({ lat: lat, lon: lon });
        }
      });
    });
  }
  return all.length > 200 ? splitLaps(all) : (all.length > 50 ? [all] : []);
}

// Runden erkennen: Referenzpunkt 300 m nach Start, Wiederkehr im 12-m-Radius
function splitLaps(pts) {
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + distKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon) * 1000);
  let i0 = 0; while (i0 < pts.length - 10 && d[i0] < 300) i0++;
  const ref = pts[i0], hits = [];
  for (let i = i0; i < pts.length; i++) {
    if (distKm(ref.lat, ref.lon, pts[i].lat, pts[i].lon) * 1000 < 12) {
      if (!hits.length || d[i] - d[hits[hits.length - 1]] > 400) hits.push(i);
    }
  }
  const laps = [];
  for (let k = 0; k < hits.length - 1; k++) laps.push(pts.slice(hits[k], hits[k + 1] + 1));
  return laps.length ? laps : [pts];
}

function lapLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += distKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon) * 1000;
  return L;
}
// Runde auf n gleich verteilte Punkte umrechnen (nach Streckenanteil)
function resampleLap(pts, n) {
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + distKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon) * 1000);
  const total = d[d.length - 1], out = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const t = total * k / n;
    while (j < d.length - 2 && d[j + 1] < t) j++;
    const seg = d[j + 1] - d[j], f = seg <= 0 ? 0 : (t - d[j]) / seg;
    out.push({ lat: pts[j].lat + (pts[j + 1].lat - pts[j].lat) * f,
               lon: pts[j].lon + (pts[j + 1].lon - pts[j].lon) * f });
  }
  return out;
}
// Mittelt saubere Runden (Laenge innerhalb 3 % des Medians)
function meanLap(laps, n) {
  const ls = laps.map(lapLength).slice().sort((a, b) => a - b);
  const med = ls[Math.floor(ls.length / 2)];
  let good = laps.filter(l => Math.abs(lapLength(l) - med) / med < 0.03);
  if (good.length < 2) good = laps;
  const rs = good.map(l => resampleLap(l, n));
  const m = [];
  for (let k = 0; k < n; k++) {
    m.push({ lat: rs.reduce((a, r) => a + r[k].lat, 0) / rs.length,
             lon: rs.reduce((a, r) => a + r[k].lon, 0) / rs.length });
  }
  m.push(m[0]);
  return { pts: m, used: good.length, total: laps.length };
}

$('#t_kml').onchange = ev => {
  const f = ev.target.files && ev.target.files[0];
  if (!f) return;
  recInfo('Datei wird gelesen …');
  const r = new FileReader();
  r.onload = () => {
    let laps;
    try { laps = parseTrackFile(String(r.result)); }
    catch (e) { recInfo('Datei konnte nicht gelesen werden: ' + e.message); return; }
    if (!laps.length) { recInfo('Keine GPS-Spur in der Datei gefunden (KML oder GPX erwartet).'); return; }
    const m = meanLap(laps, 600);
    const out = buildLayoutFromTrack(m.pts);
    CURTRACK.img = out.svg;
    CURTRACK.gps = { pts: m.pts, len: Math.round(out.len), rec: Date.now(), src: f.name, laps: m.used, from: 'file' };   // KML/GPX: Start/Ziel unbekannt
    if (!CURTRACK.lat || !CURTRACK.lon) {
      CURTRACK.lat = +m.pts[0].lat.toFixed(5); CURTRACK.lon = +m.pts[0].lon.toFixed(5);
      CURTRACK.approx = false;
      $('#t_lat').value = CURTRACK.lat; $('#t_lon').value = CURTRACK.lon;
    }
    renderTrackLayout();
    recInfo('Layout aus ' + f.name + ': ' + Math.round(out.len) + ' m, gemittelt aus '
      + m.used + ' von ' + m.total + ' Runden. Speichern nicht vergessen.');
    toast('Layout aus Datei erzeugt');
  };
  r.onerror = () => recInfo('Datei konnte nicht gelesen werden.');
  r.readAsText(f);
  ev.target.value = '';
};

/* Erzeugt aus GPS-Punkten ein maßstabsgetreues SVG-Layout. */
function buildLayoutFromTrack(pts, name) {
  const lat0 = pts[0].lat, lon0 = pts[0].lon, k = mPerDeg(lat0);
  const xy = pts.map(p => ({ x: (p.lon - lon0) * k.x, y: -(p.lat - lat0) * k.y }));
  let len = 0;
  for (let i = 1; i < xy.length; i++) {
    len += Math.sqrt(Math.pow(xy[i].x - xy[i - 1].x, 2) + Math.pow(xy[i].y - xy[i - 1].y, 2));
  }
  const xs = xy.map(p => p.x), ys = xy.map(p => p.y);
  const minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
  const minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
  const W = 1000, H = 700, PAD = 60;
  const spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
  const sc = Math.min((W - 2 * PAD) / spanX, (H - 2 * PAD) / spanY);   // gleiche Skala x/y
  const ox = PAD + ((W - 2 * PAD) - spanX * sc) / 2;
  const oy = PAD + ((H - 2 * PAD) - spanY * sc) / 2;
  const px = p => ({ x: ox + (p.x - minX) * sc, y: oy + (p.y - minY) * sc });
  const d = xy.map((p, i) => (i ? 'L ' : 'M ') + px(p).x.toFixed(1) + ' ' + px(p).y.toFixed(1)).join(' ');
  const s0 = px(xy[0]);
  const bar = 100 * sc;    // Maßstabsbalken: 100 m
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">'
    + '<rect width="' + W + '" height="' + H + '" fill="#f2f3f5"/>'
    + '<path d="' + d + '" fill="none" stroke="#4a4f58" stroke-width="' + Math.max(6, 8 * sc).toFixed(1) + '" stroke-linejoin="round" stroke-linecap="round"/>'
    + '<path d="' + d + '" fill="none" stroke="#8f959e" stroke-width="1.5" stroke-dasharray="6 8"/>'
    + '<circle cx="' + s0.x.toFixed(1) + '" cy="' + s0.y.toFixed(1) + '" r="9" fill="#e2453c"/>'
    + '<text x="' + (s0.x + 14).toFixed(1) + '" y="' + (s0.y - 12).toFixed(1) + '" font-family="system-ui,sans-serif" font-size="20" font-weight="700" fill="#e2453c">S/Z</text>'
    + '<g stroke="#3a3f48" stroke-width="3"><line x1="' + PAD + '" y1="' + (H - 26) + '" x2="' + (PAD + bar).toFixed(1) + '" y2="' + (H - 26) + '"/>'
    + '<line x1="' + PAD + '" y1="' + (H - 32) + '" x2="' + PAD + '" y2="' + (H - 20) + '"/>'
    + '<line x1="' + (PAD + bar).toFixed(1) + '" y1="' + (H - 32) + '" x2="' + (PAD + bar).toFixed(1) + '" y2="' + (H - 20) + '"/></g>'
    + '<text x="' + (PAD + bar + 10).toFixed(1) + '" y="' + (H - 20) + '" font-family="system-ui,sans-serif" font-size="16" fill="#3a3f48">100 m</text>'
    + '<text x="14" y="30" font-family="system-ui,sans-serif" font-size="22" font-weight="700" fill="#3a3f48">'
    + esc(name || (CURTRACK && CURTRACK.name) || 'Strecke') + '</text>'
    + '<text x="14" y="' + (H - 44) + '" font-family="system-ui,sans-serif" font-size="14" fill="#6b7280">'
    + 'aus GPS-Aufzeichnung, maßstabsgetreu · Länge ' + Math.round(len) + ' m · ' + pts.length + ' Punkte</text>'
    + '</svg>';
  return { svg: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), len: len };
}
// Fuer alles, was aus Nutzer- oder Importdaten in innerHTML landet (Backups werden weitergegeben)
function esc(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function renderTrackLayout() {
  const wrap = $('#t_layout'); wrap.innerHTML = '';
  osmCredit(wrap, CURTRACK.img);
  wrap.classList.toggle('arm', addMode || secMode);
  if (CURTRACK.gps && !rec.on) {
    recInfo('Layout aus GPS-Aufzeichnung: ' + CURTRACK.gps.len + ' m, '
      + (CURTRACK.gps.pts || []).length + ' Punkte, aufgezeichnet am '
      + new Date(CURTRACK.gps.rec).toLocaleDateString('de-DE') + '.');
  }
  const ns = (CURTRACK.sectors || []).length;
  const isec = imgSectors(CURTRACK.img);
  $('#t_secinfo').textContent = ns
    ? ns + ' Sektorpunkt' + (ns > 1 ? 'e' : '') + ' markiert (Punkt 1 = Start/Ziel) – reicht für ' + ns + ' Sektor' + (ns > 1 ? 'en' : '') + ' je Runde.'
    : !isec ? 'Keine Sektorpunkte markiert – die Stoppuhr misst dann die ganze Runde.'
      // OSM-Layout mit eingezeichneten Sektoren: die Stoppuhr kennt sie erst nach der Übernahme
      : isec.pts.length > SEC_MAX
        ? 'Das Bild zeigt ' + isec.pts.length + ' Sektoren, die Stoppuhr kann höchstens ' + SEC_MAX + '. Setze die Punkte bei Bedarf selbst (Punkt 1 = Start/Ziel).'
        : 'Die Sektoren im Bild stammen aus der Streckendatenbank. Ein Tipp auf „Sektoren aus Bild übernehmen“, und die Stoppuhr kennt sie auch.'
          + (isec.dir ? '' : ' Fahrtrichtung unbekannt: Sektor 1 ist der Abschnitt, den du nach Start/Ziel zuerst fährst.');
  $('#t_secFromImg').classList.toggle('hidden', !isec || isec.pts.length > SEC_MAX);
  if (CURTRACK.img) {
    const img = document.createElement('img'); img.src = CURTRACK.img;
    img.onclick = ev => {
      if (!addMode && !secMode) return;
      const r = img.getBoundingClientRect();
      const x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
      if (secMode) {
        CURTRACK.sectors = CURTRACK.sectors || [];
        if (CURTRACK.sectors.length >= SEC_MAX) { toast('Mehr als ' + SEC_MAX + ' Sektorpunkte sind nicht vorgesehen'); return; }
        CURTRACK.sectors.push({ x: +x.toFixed(4), y: +y.toFixed(4) });
        renderTrackLayout();
        return;
      }
      const n = (CURTRACK.corners.length ? Math.max.apply(null, CURTRACK.corners.map(c => c.n)) : 0) + 1;
      CURTRACK.corners.push({ n, x, y, note: '' });
      renderTrackLayout();
    };
    wrap.appendChild(img);
    CURTRACK.corners.forEach(c => {
      if (c.x === undefined) return;
      const m = el('div', 'mk', String(c.n));
      m.style.left = c.x * 100 + '%'; m.style.top = c.y * 100 + '%';
      wrap.appendChild(m);
    });
    (CURTRACK.sectors || []).forEach((p, i) => {
      const m = el('div', 'mk sec' + (i === 0 ? ' sf' : ''), i === 0 ? 'S/Z' : String(i + 1));
      m.style.left = p.x * 100 + '%'; m.style.top = p.y * 100 + '%';
      wrap.appendChild(m);
    });
  } else {
    wrap.appendChild(el('div', 'hint', 'Kein Layoutbild. Kurven können auch ohne Bild als Liste angelegt werden (Button unten).'));
  }
  const cl = $('#t_corners'); cl.innerHTML = '';
  CURTRACK.corners.forEach((c, i) => {
    const row = el('div', 'cn');
    row.appendChild(el('div', 'num', String(c.n)));
    const inp = document.createElement('input');
    inp.type = 'text'; inp.placeholder = 'Bezeichnung (z.B. Rechts-Haarnadel)'; inp.value = c.note || '';
    inp.oninput = e => { c.note = e.target.value; };
    row.appendChild(inp);
    const x = el('button', 'x', '×');
    x.onclick = () => { CURTRACK.corners.splice(i, 1); renderTrackLayout(); };
    row.appendChild(x); cl.appendChild(row);
  });
  const add = el('button', 'btn ghost', '+ Kurve ohne Bild hinzufügen');
  add.onclick = () => {
    const n = (CURTRACK.corners.length ? Math.max.apply(null, CURTRACK.corners.map(c => c.n)) : 0) + 1;
    CURTRACK.corners.push({ n, note: '' }); renderTrackLayout();
  };
  cl.appendChild(add);
}
$('#t_gps').onclick = () => {
  navigator.geolocation.getCurrentPosition(p => {
    CURTRACK.lat = +p.coords.latitude.toFixed(5); CURTRACK.lon = +p.coords.longitude.toFixed(5); CURTRACK.approx = false;
    $('#t_lat').value = CURTRACK.lat; $('#t_lon').value = CURTRACK.lon; $('#t_approx').textContent = '';
    toast('Position übernommen');
  }, e => toast('GPS nicht verfügbar'), { enableHighAccuracy: true, timeout: 10000 });
};
$('#t_save').onclick = async () => {
  if (!$('#t_name').value.trim()) { toast('Name fehlt'); return; }
  const nm = $('#t_name').value.trim();
  const twin = TRACKS.find(t => t.id !== CURTRACK.id && trackKey(t.name) === trackKey(nm));
  if (twin && !(await askSheet('„' + twin.name + '“ gibt es schon', 'Beide zu einer Strecke zusammenführen? Alle Sessions bleiben erhalten. Haben beide eigene Kurven, Sektoren oder ein eigenes Bild, gelten die dieser Strecke. Das andere Bild bleibt hier auswählbar.', 'Zusammenführen'))) {
    toast('Nicht gespeichert – bitte einen anderen Namen wählen'); $('#t_name').focus(); return;
  }
  CURTRACK.name = nm;
  CURTRACK.named = true;   // vom Nutzer benannt: kein Zusammenführen über die Koordinate (dedupeKey)
  const got = await withTrackLock(async () => { const g = await mergeOpenTrack(CURTRACK, TRACK_BASE); await DB.put('tracks', CURTRACK); return g; });
  TRACK_BASE = JSON.parse(JSON.stringify(CURTRACK));
  if (twin) {
    await dedupeTracks(CURTRACK.id); await loadSessions();
    CURTRACK = JSON.parse(JSON.stringify(TRACKS.find(t => trackKey(t.name) === trackKey(nm))));
    toast('Zusammengeführt mit „' + twin.name + '“'); renderTracks(); goBack(); return;
  }
  TRACKS = await DB.all('tracks');
  if (got) openTrack(CURTRACK.id, true);              // vom anderen Gerät Übernommenes anzeigen
  toast(got ? 'Gespeichert, mit Änderungen von einem anderen Gerät' : 'Strecke gespeichert'); renderTracks();
  if (window.Spiel) Spiel.tile(CURTRACK.id);   // neues Layout/Sektoren: Kachel „Strecke üben“ nachziehen
};
$('#t_del').onclick = async () => {
  if (!(await askSheet('Strecke löschen?', 'Die Sessions bleiben erhalten. Layout, weitere Bilder, Kurven und Sektorpunkte dieser Strecke werden gelöscht.', 'Löschen', { danger: true }))) return;
  await DB.del('tracks', CURTRACK.id); TRACKS = await DB.all('tracks'); toast('Gelöscht'); goBack();
};

/* ---------- Vergleich ---------- */
/* Verglichen werden nur Sessions derselben Strecke (Steffens Wunsch): Setup und
   Zeiten zweier verschiedener Bahnen sagen nichts übereinander aus.
   A: nur Sessions, deren Strecke mindestens eine zweite Session hat, nach Strecke gruppiert.
   B: nur die übrigen Sessions der Strecke von A. */
// A zeigt die Strecke vorn (im geschlossenen Auswahlfeld ist die Gruppe nicht zu sehen), B nicht – dort ist sie immer gleich
// Strecke gelöscht, Sessions noch da: klar benennen statt „–“
const cmpTrack = id => TRACKS.some(t => t.id === id) ? trackName(id) : 'Gelöschte Strecke';
function cmpLabel(x, withTrack) {
  const bx = bestOkOf(x), best = bx !== null ? ' · ' + fmtLap(bx) : '';
  const tl = dayTurns(x), tn = tl.length > 1 ? ' · Turn ' + (tl.findIndex(y => y.id === x.id) + 1) : '';
  return (withTrack ? cmpTrack(x.trackId) + ' · ' : '') + deDate(x.date) + tn + (x.type ? ' · ' + x.type : '') + best;
}
function fillCompareB() {
  const a = SESSIONS.find(x => x.id === $('#c_a').value), s = $('#c_b'), old = s.value;
  s.innerHTML = '';
  if (!a) return;
  const same = SESSIONS.filter(x => x.id !== a.id && x.trackId === a.trackId);
  same.forEach(x => s.appendChild(new Option(cmpLabel(x, false), x.id)));
  if (same.some(x => x.id === old)) s.value = old;
}
function fillCompare() {
  const byTrack = {};
  SESSIONS.forEach(x => { if (x.trackId) (byTrack[x.trackId] = byTrack[x.trackId] || []).push(x); });
  const tids = Object.keys(byTrack).filter(t => byTrack[t].length > 1)
    .sort((p, q) => cmpTrack(p).localeCompare(cmpTrack(q), 'de'));
  const sa = $('#c_a'), old = sa.value;
  sa.innerHTML = '';
  tids.forEach(t => {
    const g = document.createElement('optgroup'); g.label = cmpTrack(t);
    byTrack[t].forEach(x => g.appendChild(new Option(cmpLabel(x, true), x.id)));
    sa.appendChild(g);
  });
  // Vorauswahl: gemerkte Session, sonst die zuletzt gefahrene mit Partner (SESSIONS ist neueste zuerst);
  // B nimmt dann die nächstältere derselben Strecke
  const ok = new Set(tids);
  if (old && SESSIONS.some(x => x.id === old && ok.has(x.trackId))) sa.value = old;
  else { const n = SESSIONS.find(x => ok.has(x.trackId)); if (n) sa.value = n.id; }
  if (sa.value !== old) $('#c_out').innerHTML = '';   // altes Ergebnis passt nicht mehr zu A
  const none = !tids.length;
  $('#c_pick').classList.toggle('hidden', none);
  $('#c_none').classList.toggle('hidden', !none);
  if (none) $('#c_out').innerHTML = '';
  fillCompareB();
}
$('#c_a').onchange = () => { fillCompareB(); $('#c_out').innerHTML = ''; };
$('#c_go').onclick = async () => {
  const a = await DB.get('sessions', $('#c_a').value), b = await DB.get('sessions', $('#c_b').value);
  const out = $('#c_out'); out.innerHTML = '';
  if (!a || !b) { out.appendChild(el('div', 'empty', 'Zwei Sessions wählen.')); return; }
  const onlyDiff = $('#c_diff').checked;
  const card = el('div', 'card');
  const head = el('table', 'cmp');
  const hdr = x => { const tl = dayTurns(x); return deDate(x.date) + ' ' + trackName(x.trackId) + (tl.length > 1 ? ' · Turn ' + (tl.findIndex(y => y.id === x.id) + 1) : ''); };
  head.innerHTML = '<tr><th></th><th>A: ' + esc(hdr(a)) + '</th><th>B: ' + esc(hdr(b)) + '</th></tr>';
  const bestA = bestOkOf(a), bestB = bestOkOf(b);
  head.innerHTML += '<tr class="' + (bestA !== bestB ? 'diff' : '') + '"><td class="k">Beste Runde</td><td>' + esc(fmtLap(bestA)) + '</td><td>' + esc(fmtLap(bestB)) + '</td></tr>';
  card.appendChild(head); out.appendChild(card);

  const groups = [{ id: 'weather', title: 'Wetter', fields: WEATHER_FIELDS, box: 'weather' }]
    .concat(SETUP_GROUPS.map(g => ({ id: g.id, title: g.title, fields: g.fields, box: 'setup' })));
  groups.forEach(g => {
    const rows = [];
    g.fields.forEach(f => {
      const keys = f.type === 'quad' ? ['fl', 'fr', 'rl', 'rr'].map(k => [f.k + '.' + k, f.label + ' ' + k.toUpperCase()]) : [[f.k, f.label]];
      keys.forEach(([key, lab]) => {
        const va = getVal(a[g.box], key), vb = getVal(b[g.box], key);
        if (va === '' && vb === '') return;
        const d = String(va) !== String(vb);
        if (onlyDiff && !d) return;
        rows.push('<tr class="' + (d ? 'diff' : '') + '"><td class="k">' + esc(lab) + '</td><td>' + esc(va === '' ? '–' : va) + '</td><td>' + esc(vb === '' ? '–' : vb) + '</td></tr>');
      });
    });
    if (!rows.length) return;
    const c = el('div', 'card');
    c.appendChild(el('div', 'cmpgrp', g.title));
    const t = el('table', 'cmp'); t.innerHTML = rows.join('');
    c.appendChild(t); out.appendChild(c);
  });
};

/* ---------- Bild laden (skaliert) ---------- */
function loadImage(ev, cb) {
  const f = ev.target.files && ev.target.files[0];
  ev.target.value = '';
  if (!f) return;
  const fr = new FileReader();
  fr.onload = () => {
    const img = new Image();
    img.onload = () => {
      const max = 1600; let w = img.width, h = img.height;
      if (Math.max(w, h) > max) { const sc = max / Math.max(w, h); w = Math.round(w * sc); h = Math.round(h * sc); }
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      cb(cv.toDataURL('image/jpeg', 0.82));
    };
    img.src = fr.result;
  };
  fr.readAsDataURL(f);
}

/* ---------- Sniper-Raster ---------- */
function sniperSrc() {
  const m = (CUR.sniper && CUR.sniper.mode) || 'schema';
  if (m === 'photo' && CUR.sniper.img) return { src: CUR.sniper.img, schema: false, name: 'Foto' };
  if (m === 'template' && RASTER) return { src: RASTER, schema: false, name: 'Vorlage' };
  return { src: RG.dataUrl(GRID), schema: true, name: 'Schema' };
}
function renderSniper() {
  const wrap = $('#sn_wrap'); if (!wrap || !CUR) return;
  CUR.sniper = CUR.sniper || {};
  const sn = CUR.sniper;
  if (!sn.mode) sn.mode = 'schema';
  const s = sniperSrc();
  const sb = $('#sn_src'); if (sb) sb.textContent = s.name;
  const pr = $('#sn_photorow'); if (pr) pr.classList.toggle('hidden', s.schema);
  const kb = $('#sn_kal');
  if (kb) kb.textContent = (sn.corners && sn.corners.length === 4) ? 'Ecken neu setzen' : 'Ecken kalibrieren';
  wrap.innerHTML = '';
  wrap.classList.toggle('arm', !!sn.calib);
  const img = document.createElement('img'); img.src = s.src; img.id = 'sn_img';
  img.onclick = ev => {
    const r = img.getBoundingClientRect();
    const rx = (ev.clientX - r.left) / r.width, ry = (ev.clientY - r.top) / r.height;
    if (sn.calib) {
      sn.corners = sn.corners || [];
      sn.corners.push({ x: rx, y: ry });
      if (sn.corners.length >= 4) { sn.calib = false; toast('Kalibriert'); }
      renderSniper(); return;
    }
    if (s.schema) sn.point = RG.snap(GRID, rx, ry);
    else if (sn.corners && sn.corners.length === 4) {
      const H = VIS.homography(sn.corners);
      const u = H && VIS.apply(H, rx, ry);
      sn.point = u ? Object.assign({ x: rx, y: ry, unit: u }, RG.snapUnit(GRID, u.x, u.y)) : { x: rx, y: ry };
    } else sn.point = { x: rx, y: ry };
    renderSniper();
  };
  wrap.appendChild(img);
  (sn.corners || []).forEach((c, i) => {
    const d = el('div', 'sc', String(i + 1));
    d.style.left = c.x * 100 + '%'; d.style.top = c.y * 100 + '%';
    wrap.appendChild(d);
  });
  if (sn.point) {
    const d = el('div', 'snpt');
    d.style.left = sn.point.x * 100 + '%'; d.style.top = sn.point.y * 100 + '%';
    wrap.appendChild(d);
  }
  const out = $('#sn_out'); if (!out) return;
  if (sn.calib) {
    const n = (sn.corners || []).length;
    out.innerHTML = '<b>Kalibrierung:</b> Ecke ' + (n + 1) + ' von 4 antippen – Reihenfolge oben-links, oben-rechts, unten-rechts, unten-links (die Ecken des Rasterfeldes, nicht des Gehäuses).';
    return;
  }
  if (!sn.point) {
    out.textContent = s.schema ? 'Noch kein Punkt gesetzt.'
      : ((sn.corners && sn.corners.length === 4) ? 'Kalibriert. „Laserpunkt suchen" oder direkt auf den Punkt tippen.' : 'Zuerst die vier Ecken des Rasterfeldes kalibrieren.');
    return;
  }
  if (sn.point.sx !== undefined) {
    // Werte stammen evtl. aus einem importierten Backup -> nur als Text ausgeben
    out.innerHTML = '<b>' + esc(RG.readout(GRID, sn.point)) + '</b>'
      + '<br><span style="color:var(--dim)">' + esc((sn.point.sx > 0 ? '+' : '') + sn.point.sx + ' halbe Schritte quer, '
      + (sn.point.sy > 0 ? '+' : '') + sn.point.sy + ' hoch'
      + (sn.detected ? ' · automatisch erkannt (' + sn.detected + ' Pixel)' : '')) + '</span>'
      + '<div class="btnrow" style="margin-top:8px"><button class="btn ghost" id="sn_apply">Werte in die Felder übernehmen</button></div>';
    const ap = $('#sn_apply');
    if (ap) ap.onclick = async () => {
      // v2.13: Werte landen in Sturz/Spur der gemessenen Seite (vorher nur Spur gesamt + Notiz).
      // Richtung als Wort statt Vorzeichen, genau wie die Ablesung darüber („4 mm NEG“).
      const p = sn.point, cur = CUR;
      if (!Number.isFinite(p.camber) || !Number.isFinite(p.toe)) { toast('Punkt ohne gültige Werte – bitte neu setzen'); return; }
      const side = await pickSheet('Welche Seite hast du gemessen?', 'Sturz und Spur werden in die Felder dieser Seite geschrieben', [
        { label: 'Links', sub: 'Sturz links, Spur links' },
        { label: 'Rechts', sub: 'Sturz rechts, Spur rechts' },
        { label: 'Beide Seiten gleich', sub: 'gleicher Wert links und rechts' }]);
      if (side === null || CUR !== cur) return;
      const cam = snWord(p.camber, 'POS', 'NEG'), toe = snWord(p.toe, 'IN', 'OUT');
      const su = CUR.setup = CUR.setup || {};
      const KEYS = ['sn_camber_l', 'sn_camber_r', 'sn_toe_l', 'sn_toe_r', 'sn_toe_sum', 'sn_note'];
      const before = {}; KEYS.forEach(k => { before[k] = su[k]; });
      const sides = side === 2 ? ['l', 'r'] : [side === 0 ? 'l' : 'r'];
      sides.forEach(x => { su['sn_camber_' + x] = cam; su['sn_toe_' + x] = toe; });
      // Spur gesamt: Summe beider Seiten (IN positiv); fehlt eine Seite, verdoppelt mit Hinweis
      const tl = snMm(su.sn_toe_l, 'IN', 'OUT'), tr = snMm(su.sn_toe_r, 'IN', 'OUT');
      if (tl !== null && tr !== null) su.sn_toe_sum = snWord(Math.round((tl + tr) * 10) / 10, 'IN', 'OUT') + ' gesamt';
      else su.sn_toe_sum = snWord(p.toe * 2, 'IN', 'OUT') + ' gesamt (aus einer Seite)';
      const nm = side === 2 ? 'beide' : side === 0 ? 'links' : 'rechts';
      su.sn_note = 'Raster ' + nm + ': Sturz ' + cam + ', Spur ' + toe + (su.sn_note ? '\n' + su.sn_note : '');
      fillForm(); scheduleSave();
      toast('Übernommen (' + nm + '): Sturz ' + cam + ', Spur ' + toe + ' · Spur ' + su.sn_toe_sum, { label: 'Rückgängig', fn: () => {
        if (CUR !== cur) return;
        KEYS.forEach(k => { if (before[k] === undefined) delete su[k]; else su[k] = before[k]; });
        fillForm(); scheduleSave(); toast('Vorherige Werte wiederhergestellt');
      } });
    };
  } else {
    out.textContent = 'Punkt auf Foto gesetzt – ohne Kalibrierung keine Umrechnung.';
  }
}

// „4 mm NEG“ / „0 mm“ – gleiche Schreibweise wie die Rasterablesung
function snWord(v, plus, minus) {
  if (!v) return '0 mm';
  return String(Math.abs(v)).replace('.', ',') + ' mm ' + (v > 0 ? plus : minus);
}
// Rückweg: „2 mm IN“ -> +2, „2 mm OUT“ -> -2, „0 mm“ -> 0, sonst null
function snMm(t, plus, minus) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*mm(?:\s+(\w+))?/i.exec(String(t || ''));
  if (!m) return null;
  const v = parseFloat(m[1].replace(',', '.'));
  if (!v) return 0;
  const d = (m[2] || '').toUpperCase();
  return d === plus ? v : d === minus ? -v : null;
}

function detectSpot() {
  const sn = CUR.sniper || {};
  const img = $('#sn_img');
  const out = $('#sn_out');
  if (!img) return;
  if (!sn.corners || sn.corners.length !== 4) { out.textContent = 'Zuerst die vier Ecken kalibrieren.'; return; }
  const hit = VIS.findSpot(img, sn.corners);
  if (!hit) { out.textContent = 'Kein Laserpunkt gefunden. Heller/näher fotografieren, Blitz aus – oder den Punkt manuell antippen.'; return; }
  const H = VIS.homography(sn.corners);
  const u = H && VIS.apply(H, hit.x, hit.y);
  if (!u) { out.textContent = 'Kalibrierung unbrauchbar – Ecken neu setzen.'; return; }
  sn.detected = hit.px;
  sn.point = Object.assign({ x: hit.x, y: hit.y, unit: u }, RG.snapUnit(GRID, u.x, u.y));
  renderSniper();
}

/* ---------- Fotos je Bereich ---------- */
function renderPhotos() {
  if (!CUR) return;
  CUR.photos = CUR.photos || [];
  $$('#setupGroups .phstrip').forEach(st => {
    st.innerHTML = '';
    const mine = CUR.photos.filter(p => p.grp === st.dataset.grp);
    if (!mine.length) { st.appendChild(el('div', 'hint', 'Keine Fotos. Nützlich für Distanzscheiben, Pillenstellung, Kerzenbild, Reifenverschleiß.')); return; }
    mine.forEach(p => {
      const w = el('div', 'ph');
      const i = document.createElement('img'); i.src = p.img;
      i.onclick = () => { const v = window.open(); if (v) { v.document.write('<img src="' + p.img + '" style="width:100%">'); } };
      const x = el('button', null, '×');
      x.onclick = async () => {
        CUR.photos = CUR.photos.filter(q => q.id !== p.id);
        renderPhotos();
      };
      const n = document.createElement('input');
      n.type = 'text'; n.placeholder = 'Notiz'; n.value = p.note || '';
      n.oninput = e => { p.note = e.target.value; };
      w.appendChild(i); w.appendChild(x); w.appendChild(n);
      st.appendChild(w);
    });
  });
}

/* ---------- Relevanz-Filter ---------- */
function applyRelFilter() {
  $$('#setupGroups .fw, #w_fields .fw').forEach(w => {
    w.classList.toggle('hidden', RELONLY && RELEVANT.size > 0 && !RELEVANT.has(w.dataset.fkey) && !w.classList.contains('lout'));
  });
  SETUP_GROUPS.forEach(g => {
    const d = $('#grp_' + g.id); if (!d) return;
    const anyRel = g.fields.some(f => RELEVANT.has(f.k)) || !!d.querySelector('.fw.lout');
    d.classList.toggle('hidden', RELONLY && RELEVANT.size > 0 && !anyRel && !g.sniper);
  });
  // Schalter „Meine Felder | Alle Felder“ (seit 2.17 statt „Alle Felder“ und „★ = relevant“)
  $('#relMine').textContent = 'Meine Felder' + (RELEVANT.size ? ' (' + RELEVANT.size + ')' : '');
  $('#relMine').setAttribute('aria-pressed', RELONLY ? 'true' : 'false');
  $('#relAll').setAttribute('aria-pressed', RELONLY ? 'false' : 'true');
  $('#relHint').textContent = RELONLY
    ? 'Nur deine Felder. Weitere markierst du unter „Alle Felder“ mit dem Stern ☆.'
    : 'Stern ☆ neben einem Feld antippen: Es gehört dann zu „Meine Felder“.';
}
$('#relMine').onclick = () => {
  if (!RELEVANT.size) { toast('Noch keine Felder markiert. Erst den Stern ☆ neben den Feldern antippen, die du immer brauchst.'); return; }
  RELONLY = true; applyRelFilter();
};
$('#relAll').onclick = () => { RELONLY = false; applyRelFilter(); };

/* ---------- Export / Import ---------- */
function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = ''; bytes.forEach(b => bin += String.fromCharCode(b));
  return btoa(bin);
}
function b64decode(b64) {
  const bin = atob(b64); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
function saveFile(name, mime, text) {
  if (window.Android && window.Android.saveFile) { window.Android.saveFile(name, mime, b64encode(text)); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function fullBackup() {
  return JSON.stringify({
    app: 'kartlab', version: 1, exported: new Date().toISOString(),
    tracks: await DB.all('tracks'), sessions: await DB.all('sessions'), baselines: await DB.all('baselines'), wiki: await DB.all('wiki'),
    driver: DRIVER, checklist: CHECK_ITEMS,
    basics: Object.keys(BASICS).length ? basicsStore(BASICS) : undefined,   // Grundeinstellung (Steffen 22.12.2026)
    relevant: RELSAVED ? Array.from(RELEVANT) : undefined,  // seit v2.13: eigene Sterne reisen mit (Standard nicht)
    spiel: window.Spiel ? await Spiel.exportRecords() : undefined,  // „Strecke üben“: Spiel-Bestzeiten und Geist
    ...(await rescueExport())        // u. a. tracksMerged: damit „Wieder trennen“ auch nach Gerätewechsel geht
  });
}
/* Papierkorb (Cloud-Löschungen) und Protokoll zusammengeführter Strecken reisen im Backup mit,
   damit nichts davon bei einer Neuinstallation verloren geht. */
async function rescueExport() {
  const m = await DB.all('meta');
  const pk = m.filter(x => x && typeof x.k === 'string' && ((x.k.indexOf('papierkorb|') === 0 && x.v && x.v.rec) || x.k.indexOf('vorher|') === 0));
  return { papierkorb: pk.length ? pk : undefined, tracksMerged: await mergeLog() };
}
async function rescueImport(j) {
  for (const x of (Array.isArray(j.papierkorb) ? j.papierkorb : [])) {
    if (!x || typeof x.k !== 'string' || (await DB.get('meta', x.k))) continue;
    if (/^papierkorb\|(sessions|tracks|baselines|wiki)\|[^|]{1,80}$/.test(x.k) && x.v && x.v.rec) await DB.put('meta', { k: x.k, v: x.v });
    else if (/^vorher\|(driver|checklist|relevant|grid2|sketch|basics)$/.test(x.k)) await DB.put('meta', { k: x.k, v: x.v, at: x.at });
  }
  // Protokoll zusammengelegter Strecken: einheitlich „tracksMerged“, ältere DEV-Backups hießen „tracks_merged“
  if (!Array.isArray(j.tracksMerged) && Array.isArray(j.tracks_merged)) await importMergeLog(j.tracks_merged);
}
if ($('#x_autorestore')) $('#x_autorestore').onclick = () => restoreAutoBackup();
$('#x_export').onclick = async () => {
  const d = new Date();
  saveFile('kartlab-backup-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '.json', 'application/json', await fullBackup());
  $('#x_status').textContent = 'Backup erstellt.';
};
$('#x_csv').onclick = async () => {
  // seit 2.17 logisch nach Testtag und Turn geordnet (Steffen 21.12.2026: Spalten dürfen sich ändern)
  const TN = turnMap();
  const cols = [['datum', s => s.date], ['strecke', s => trackName(s.trackId)], ['testtag', s => dayId(s)],
  ['turn', s => TN[s.id] || ''], ['zeit', s => s.time || ''], ['turn_start', s => s.tStart || ''], ['turn_ende', s => s.tEnd || ''],
  ['session', s => s.type || ''], ['fahrer', s => s.driver || ''],
  ['runden', s => okLapsOf(s).length], ['beste', s => { const b = bestOkOf(s); return b !== null ? b.toFixed(3) : ''; }],
  ['schnitt', s => { const L = okLapsOf(s); return L.length ? (L.reduce((a, b) => a + b, 0) / L.length).toFixed(3) : ''; }]];
  WEATHER_FIELDS.forEach(f => cols.push(['w_' + f.k, s => getVal(s.weather, f.k)]));
  SETUP_GROUPS.forEach(g => g.fields.forEach(f => {
    if (f.type === 'quad') ['fl', 'fr', 'rl', 'rr'].forEach(k => cols.push([f.k + '_' + k, s => getVal(s.setup, f.k + '.' + k)]));
    else if (f.k !== 'chain_len' && f.k !== 'rules') cols.push([f.k, s => getVal(s.setup, f.k)]);   // chain_len und rules hinten, s. u.
  }));
  cols.push(['startnr', s => s.num || '']);
  [0, 1].forEach(k => {
    cols.push(['f' + (k + 2) + '_name', s => ((s.rivals || [])[k] || {}).name || '']);
    cols.push(['f' + (k + 2) + '_nr', s => ((s.rivals || [])[k] || {}).num || '']);
    cols.push(['f' + (k + 2) + '_runden', s => okLapsOf(s, ((s.rivals || [])[k] || {}).laps || []).length || '']);
    cols.push(['f' + (k + 2) + '_beste', s => {
      const b = bestOkOf(s, ((s.rivals || [])[k] || {}).laps || []);
      return b !== null ? b.toFixed(3) : '';
    }]);
    cols.push(['f' + (k + 2) + '_delta_zu_f1', s => {
      const L = ((s.rivals || [])[k] || {}).laps || [], M = s.laps || [];
      const oL = new Set(okLapsOf(s, L)), oM = new Set(okLapsOf(s, M));   // nur Paare, in denen beide Runden zählen
      const p = L.map((v, i) => M[i] !== undefined && oL.has(v) && oM.has(M[i]) ? v - M[i] : null).filter(x => x !== null);
      return p.length ? (p.reduce((a, b) => a + b, 0) / p.length).toFixed(3) : '';
    }]);
  });
  cols.push(['fotos', s => (s.photos || []).length]);
  cols.push(['sniper_camber_mm', s => (s.sniper && s.sniper.point && s.sniper.point.camber !== undefined) ? s.sniper.point.camber : '']);
  cols.push(['sniper_toe_mm', s => (s.sniper && s.sniper.point && s.sniper.point.toe !== undefined) ? s.sniper.point.toe : '']);
  cols.push(['feedback', s => (s.feedback || '').replace(/\n/g, ' ')]);
  cols.push(['naechste_schritte', s => (s.next || '').replace(/\n/g, ' ')]);
  cols.push(['chain_len', s => getVal(s.setup, 'chain_len')]);   // seit Skizze v6, hinten angehängt, damit bestehende Auswertungen passen
  // Messwerte (seit v2.9, hinten angehängt, damit bestehende Auswertungen passen): Import oder Handfelder; Quelle zeigt, woher sie stammen
  const pf = s => (typeof LtData !== 'undefined' ? LtData.sessionPerf(s) : {});
  const n1 = v => (typeof v === 'number' && isFinite(v)) ? String(v) : '';
  cols.push(['quelle', s => s.source === 'import' ? 'import' : (s.importInfo ? 'app+laptimer' : 'app')]);
  cols.push(['drehzahl_min', s => n1(pf(s).rpmMin)], ['drehzahl_max', s => n1(pf(s).rpmMax)], ['kmh_max', s => n1(pf(s).vMax)],
    ['g_quer_max', s => n1(pf(s).gLat)], ['temp_max', s => n1(pf(s).wtMax)]);
  // seit v2.16: trocken/nass wie im Best of der Strecke (Zustand oder, falls leer, Niederschlag)
  cols.push(['bedingung', s => (typeof BestOf !== 'undefined') ? csvCond(BestOf.condOf(s)) : '']);
  cols.push(['rules', s => getVal(s.setup, 'rules')]);   // Reglement, hinten angehängt, damit bestehende Auswertungen passen
  saveFile('kartlab-sessions-' + fileDate() + '.csv', 'text/csv', csvText(cols, sortedForCsv()));
  $('#x_status').textContent = SESSIONS.length + ' Sessions exportiert – öffnet sich direkt in Excel.';
};
/* CSV für Excel (seit v2.16 mit deutschem Dezimalkomma):
   Trennzeichen Semikolon, UTF-8 mit BOM, Zahlen mit Komma – so erkennt deutsches Excel
   Rundenzeiten und Messwerte als Zahl (mit Punkt würden sie Text oder ein Datum). */
function csvCond(c) { return c.k === 'wet' ? 'nass' : (c.unknown ? 'unbekannt' : 'trocken'); }
function fileDate() { const d = new Date(); return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()); }
function csvCell(v) {
  let t = String(v === null || v === undefined ? '' : v).trim();
  t = t.replace(/\s*[\r\n]+\s*/g, ' · ');                       // Zeilenumbrüche (Notizen, Sniper) würden in Excel die Zeile teilen
  if (/^-?\.\d+$/.test(t)) t = t.replace('.', '0.');               // „.91“ ohne führende Null -> „0.91“
  if (/^-?\d+[.,]\d+$/.test(t)) return t.replace('.', ',');      // reine Dezimalzahl: Komma, ohne Anführungszeichen
  if (/^-?\d+$/.test(t) || /^\d{4}-\d{2}-\d{2}$/.test(t)) return t;   // ganze Zahl, ISO-Datum: wie sie sind
  // keine Formeln aus Freitext (CSV-Injection): =, +, @, Tab immer; „-“ nur, wenn es keine reine Zahl ist („-“ allein bleibt)
  if (/^[=+@\t]/.test(t) || (/^-./.test(t) && !/^-\d+(,\d+)?$/.test(t))) t = "'" + t;
  return '"' + t.replace(/"/g, '""') + '"';
}
function csvText(cols, list) {
  const rows = [cols.map(c => c[0]).join(';')];
  list.forEach(s => rows.push(cols.map(c => csvCell(c[1](s))).join(';')));
  return '\ufeff' + rows.join('\r\n');
}
function sortedForCsv() {   // chronologisch, damit Excel-Diagramme ohne Sortieren passen
  return SESSIONS.slice().sort((a, b) => ((a.date || '') + (a.time || '')).localeCompare((b.date || '') + (b.time || '')));
}
/* Einzelrunden (seit v2.16): eine Zeile je Runde – für Diagramme und Pivot-Tabellen in Excel */
$('#x_csvlaps').onclick = () => {
  const out = [];
  sortedForCsv().forEach(s => {
    const L = s.laps || [];
    const ok = v => typeof v === 'number' && isFinite(v) && v > 0;   // kaputte Importe überspringen, Rundennummer bleibt
    const good = L.filter(ok);
    if (!good.length) return;
    const best = bestOkOf(s, good) !== null ? bestOkOf(s, good) : Math.min.apply(null, good);
    const cond = (typeof BestOf !== 'undefined') ? csvCond(BestOf.condOf(s)) : '';
    const sec = Array.isArray(s.secLaps) ? s.secLaps : [];
    L.forEach((t, i) => { if (ok(t)) out.push({ s, i, t, best, cond, sec: Array.isArray(sec[i]) ? sec[i] : [] }); });
  });
  if (!out.length) { $('#x_status').textContent = 'Noch keine Runden gespeichert – nichts zu exportieren.'; return; }
  const maxSec = Math.min(4, out.reduce((m, r) => Math.max(m, r.sec.length), 0));
  const n3 = v => (typeof v === 'number' && isFinite(v)) ? v.toFixed(3) : '';
  const TN = turnMap();
  const cols = [['datum', r => r.s.date], ['strecke', r => trackName(r.s.trackId)], ['testtag', r => dayId(r.s)],
    ['turn', r => TN[r.s.id] || ''], ['zeit', r => r.s.time || ''],
    ['session', r => r.s.type || ''], ['fahrer', r => r.s.driver || ''], ['bedingung', r => r.cond],
    ['runde', r => r.i + 1], ['rundenzeit_s', r => n3(r.t)], ['delta_zur_besten_s', r => n3(r.t - r.best)],
    ['beste_der_session', r => r.t === r.best ? 'ja' : '']];
  for (let k = 0; k < maxSec; k++) cols.push(['sektor' + (k + 1) + '_s', r => n3(r.sec[k])]);
  cols.push(['session_id', r => r.s.id]);
  saveFile('kartlab-runden-' + fileDate() + '.csv', 'text/csv', csvText(cols, out));
  $('#x_status').textContent = out.length + ' Runden exportiert – öffnet sich direkt in Excel.';
};
$('#x_import').onclick = () => {
  WKIMPORT = false; LTIMPORT = false;   // abgebrochene Dateiauswahl darf das nächste Ziel nicht umleiten
  if (window.Android && window.Android.openFile) { window.Android.openFile(); return; }
  $('#x_file').click();
};
$('#x_file').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const fr = new FileReader();
  fr.onload = () => doImport(fr.result).catch(importFailed);
  fr.readAsText(f); e.target.value = '';
};
window.__onFileImported = (b64, name) => {
  try {
    const txt = b64decode(b64);
    if (WKIMPORT) { WKIMPORT = false; importWiki(txt); } else doImport(txt).catch(importFailed);
  } catch (e) { $('#x_status').textContent = 'Import fehlgeschlagen: ' + e.message; }
};
// Fehler mitten im Import: nie still – sagen, was zu tun ist
function importFailed(e) {
  console.warn('Import', e);
  $('#x_status').textContent = 'Import unvollständig (' + (e && e.message || 'Fehler') + '). Bitte App neu starten und das Backup erneut importieren – vorhandene Daten bleiben erhalten.';
}
/* Import schonend: inhaltsgleiche Einträge nicht neu stempeln (sonst gelten sie für die Cloud
   als „gerade geändert“), und vorhandene Fotos nie durch einen älteren Stand ohne Foto verlieren. */
function recKey(v) {
  if (Array.isArray(v)) return '[' + v.map(recKey).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter(k => k !== 'updatedAt' && k !== '_saved').sort().map(k => JSON.stringify(k) + ':' + recKey(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
let IMPORT_ASIDE = 0;      // beim laufenden Import beiseitegelegte Streckenbilder (Meldung)
async function importPut(st, rec) {
  if (!rec || !rec.id) return;
  const ex = await DB.get(st, rec.id);
  if (ex) {
    if (st === 'sessions') {
      const loc = Array.isArray(ex.photos) ? ex.photos : [];
      const imp = Array.isArray(rec.photos) ? rec.photos : [];
      const byId = {}; loc.forEach(p => { if (p && p.id) byId[p.id] = p; });
      imp.forEach(p => { if (p && p.id && !p.img && byId[p.id] && byId[p.id].img) p.img = byId[p.id].img; });
      const have = new Set(imp.map(p => p && p.id));
      const extra = loc.filter(p => p && p.img && !have.has(p.id));   // nach der Sicherung aufgenommene Fotos bleiben
      if (extra.length) rec.photos = imp.concat(extra);
      if (ex.sniper && ex.sniper.img && !(rec.sniper && rec.sniper.img)) rec.sniper = Object.assign({}, rec.sniper || {}, { img: ex.sniper.img });
    } else if (st === 'tracks') {
      // eigenes Bild (Foto oder selbst erzeugtes Layout) nie durch Standard-Layout oder „leer“ ersetzen;
      // zwei verschiedene eigene Bilder: das hiesige bleibt, das aus der Datei wird auswählbar
      if (isUserImg(ex.img) && rec.img !== ex.img) {
        await withTrackLock(async () => {
          const log = await mergeLog(), l = log.length;
          setAsideImg(log, rec.id, rec.img);
          if (log.length > l) IMPORT_ASIDE++;
          // Marker gehören zum Bild: die hiesigen bleiben, abweichende aus der Datei werden aufgehoben
          if (recKey([ex.corners || [], ex.sectors || []]) !== recKey([rec.corners || [], rec.sectors || []])) setAsideMarks(log, rec.id, rec);
          if (log.length > l) await DB.put('meta', { k: 'tracks_merged', v: log });
        });
        rec.img = ex.img; rec.corners = ex.corners || []; rec.sectors = ex.sectors || [];
        if (ex.gps) rec.gps = ex.gps;
      } else if (ex.img && !rec.img) rec.img = ex.img;
    }
    if (recKey(ex) === recKey(rec)) return;                       // nichts geändert
  }
  await DB.put(st, rec);
}
async function doImport(text) {
  let j;
  try { j = JSON.parse(text); } catch (e) { $('#x_status').textContent = 'Keine gültige Backup-Datei.'; return; }
  if (!j.sessions && !j.tracks) { $('#x_status').textContent = 'Keine Kart-Daten in der Datei.'; return; }
  // Backups der Vorgängerversion (kart-setup-logger) werden ebenfalls gelesen.
  if (!(await askSheet('Backup importieren?', 'Einträge, die es schon gibt, bekommen den Stand aus der Datei; Fotos, die hier neuer sind, bleiben erhalten. Neue kommen dazu, nichts wird gelöscht.', 'Importieren'))) return;
  await autosave(true);                 // offene Session vorher sichern
  // Backup von vor 2.16 (ohne Feld „spiel“): eigene Strecken wie beim Update schützen (tracks_v7)
  if (!('spiel' in j)) protectOwnTracks(j.tracks);
  IMPORT_ASIDE = 0;
  for (const t of (j.tracks || [])) {
    // Backups vor v2.16 kennen kein Land: das hier schon gesetzte Land nicht mit „leer“ überschreiben
    // Schutz eigener Strecken (named) nie durch einen Import wegnehmen, sonst legt das nächste Zusammenführen sie doch zusammen
    if (t && t.id) {
      const ex = await DB.get('tracks', t.id);
      if (ex && ex.country && !t.country) t.country = ex.country;
      if (ex && ex.named) t.named = true;
    }
    await importPut('tracks', t);
  }
  for (const s of (j.sessions || [])) await importPut('sessions', s);
  if (window.Cloud && Cloud.imported) await Cloud.imported((j.sessions || []).map(s => s && s.id));
  for (const b of (j.baselines || [])) await importPut('baselines', b);
  // nur gueltige Wiki-Eintraege uebernehmen (kaputte Backups duerfen den Start nicht blockieren)
  for (const a of (j.wiki || [])) if (a && a.id && typeof a.title === 'string') {
    a.tags = Array.isArray(a.tags) ? a.tags.filter(t => typeof t === 'string') : [];
    a.body = String(a.body || '');
    // unveränderter Starttext aus einer alten Fassung: gleich den berichtigten nehmen (Vorspur/Nachspur), die Migration lief hier schon
    if (!a.edited && isOldSeed(a.title, a.body)) { const f = wikiSeed().find(x => x.title === a.title); if (f) a.body = f.body; }
    await importPut('wiki', a);
  }
  // Checkliste (seit v2.7) nur übernehmen, wenn das Backup eine enthält
  const icl = cleanChecklist(j.checklist);
  if (icl) { CHECK_ITEMS = icl; await DB.put('meta', { k: 'checklist', v: CHECK_ITEMS }); if (CUR) renderChecklist(); }
  // Grundeinstellung nur übernehmen, wenn das Backup eine enthält; nur bekannte Felder, nur Text
  const ibs = cleanBasics(j.basics);
  if (ibs && Object.keys(ibs).length) {
    if (!('rules' in j.basics)) BASICS = keepRules(ibs, BASICS); else BASICS = ibs;   // Backup aus 2.18.2 oder älter kennt das Reglement nicht
    await DB.put('meta', { k: 'basics', v: basicsStore(BASICS) }); renderBasics();
  }
  // Fahrername nur übernehmen, wenn hier noch keiner steht (auch kein gerade eingetippter); nur Text, höchstens 40 Zeichen
  const idrv = typeof j.driver === 'string' ? j.driver.replace(/\s+/g, ' ').trim().slice(0, 40).trim() : '';
  if (idrv && !String(DRIVER || '').trim() && !$('#x_driver').value.trim()) {
    DRIVER = idrv; await DB.put('meta', { k: 'driver', v: DRIVER }); $('#x_driver').value = DRIVER; basicsHead();
  }
  // Sterne (seit v2.13) nur übernehmen, wenn das Backup welche enthält; nur bekannte Feldnamen
  if (Array.isArray(j.relevant)) {
    RELEVANT = new Set(j.relevant.filter(k => typeof k === 'string' && /^[\w.]{1,60}$/.test(k))); RELSAVED = true;
    await DB.put('meta', { k: 'relevant', v: Array.from(RELEVANT) });
    // Sterne im offenen Formular nachziehen, ohne es neu aufzubauen
    document.querySelectorAll('button.star[data-star]').forEach(b => {
      const on = RELEVANT.has(b.dataset.star);
      b.className = 'star' + (on ? ' on' : ''); b.textContent = on ? '★' : '☆';
    });
    applyRelFilter(); updateGroupSummaries(); renderRel();
  }
  // Protokoll zusammengelegter Strecken (seit 2.16.x) anhängen – vor dedupeTracks, das selbst anhängt
  await importMergeLog(j.tracksMerged);
  // Spiel-Bestzeiten: nur geprüfte Einträge, bei vorhandenem Eintrag entscheidet mergeRec (spiel.js)
  if (window.Spiel && Array.isArray(j.spiel)) await Spiel.importRecords(j.spiel);
  await rescueImport(j);
  await restoreDefaultCountries();                                 // alte Backups kennen kein Land
  await repairMergedImgs();                                        // Protokoll aus 2.16.0 im Backup: Bilder retten (tracks_v8)
  const trMerged = await dedupeTracks();                            // Backup von anderem Gerät = gleiche Strecken mit anderer ID
  await fillLayouts();                                              // alte Backups: Strecken ohne Layout nachziehen
  TRACKS = await DB.all('tracks'); await loadSessions();
  // offene Session auf den importierten Stand bringen, sonst schreibt der nächste Autosave die alte Fassung zurück
  if (CUR && CUR._saved) {
    const fresh = await DB.get('sessions', CUR.id);
    if (fresh) {
      fresh._saved = true; CUR = fresh; LASTSNAP = snapOf(CUR); DIRTY = false;
      fillForm(); renderDrivers(); renderLaps(); renderCornerFeedback();   // Felder zeigen sonst noch die alte Fassung
    }
  }
  const wkBefore = (await DB.all('wiki')).length;
  await loadWiki();                                                // führt Doppelte zusammen
  const merged = wkBefore - WIKI.length;
  $('#x_status').textContent = 'Import ok: ' + (j.sessions || []).length + ' Sessions, ' + (j.tracks || []).length + ' Strecken.'
    + (merged > 0 ? ' ' + merged + ' doppelte Wiki-Einträge zusammengeführt.' : '')
    + (trMerged.some(r => !r.rename) ? ' ' + trMerged.filter(r => !r.rename).length + ' doppelte Strecken zusammengeführt.' : '')
    + (IMPORT_ASIDE ? ' ' + IMPORT_ASIDE + (IMPORT_ASIDE === 1 ? ' Streckenbild' : ' Streckenbilder') + ' aus der Datei liegt in der Strecke unter „Weitere Bilder“.'.replace('liegt', IMPORT_ASIDE === 1 ? 'liegt' : 'liegen') : '');
  renderSessions(); renderBases();
}
$('#x_sketch').onchange = e => setSketch(e.target.checked);
/* ---------- Grundeinstellung (Steffen 22.12.2026) ----------
   Klasse, Motor, Reifen, Gewichte, Hersteller, Typ, Sitzstreben einmal festlegen; jede NEUE Session
   übernimmt sie und bleibt dort änderbar. Bestehende Sessions, Folge-Turns und Kopien werden nicht
   angefasst (sie übernehmen das Setup ihrer Vorlage). Es sind Setup-Felder aus schema.js, also keine
   Migration und keine Änderung an dem, was geteilt wird („Reglement“ steht nicht in pooldata.js).
   Gespeichert in meta 'basics' (Backup, Import und Cloud-Sicherung über SYNC_META). */
const BASIC_KEYS = ['frame_class', 'engine', 'rules', 'tyre_make', 'weight_total', 'ballast', 'ballast_pos', 'frame_make', 'frame_model', 'seat_stays'];
const BASIC_LABEL = { weight_total: 'Gesamtgewicht mit Fahrer', frame_make: 'Hersteller', frame_model: 'Typ / Modell', tyre_make: 'Reifen' };
let BASICS = {};
const basicDef = k => { for (const g of SETUP_GROUPS) for (const f of g.fields) if (f.k === k) return f; return null; };
const BASIC_NUM = /^\d+([.,]\d+)?$/;
// ein Wert, wie er im Formular stehen kann, sonst '' (Auswahl nur aus der Liste, Zahl mit Punkt)
function basicVal(k, x) {
  const f = basicDef(k), t = typeof x === 'string' ? x.trim() : '';
  if (!f || !t || t.length > 120) return '';
  if (f.type === 'select') return f.opts.includes(t) ? t : '';
  if (f.type === 'num') return BASIC_NUM.test(t) ? t.replace(',', '.') : '';
  return t;
}
// nur bekannte Felder mit gültigen Werten; null = gar kein Objekt
function cleanBasics(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = {};
  BASIC_KEYS.forEach(k => { const x = basicVal(k, v[k]); if (x) o[k] = x; });
  return o;
}
/* Reglement und ältere Fassungen (bis 2.18.2): Die kennen das Feld nicht und speichern die Grundeinstellung ohne es.
   Deshalb steht ein bewusst leeres Reglement als '' im Datensatz (basicsStore), und fehlt der Schlüssel ganz,
   bleibt der hiesige Wert (keepRules). Ausnahmen: ganz leere Grundeinstellung = alles geleert; andere Klasse oder
   anderer Motor = das alte Reglement passt nicht mehr. */
const basicsStore = b => Object.keys(b).length && !b.rules ? Object.assign({}, b, { rules: '' }) : b;
function keepRules(v, old) {
  const n = (o, k) => String((o && o[k]) || '').trim().toLowerCase();
  if (!v || !Object.keys(v).length || 'rules' in v || !old || !old.rules || !['frame_class', 'engine'].every(k => n(v, k) === n(old, k))) return v;
  return Object.assign({}, v, { rules: old.rules });
}
const basicsSetup = () => Object.assign({}, BASICS);
/* Leere Felder eines geladenen Setups ergänzen (Steffen 22.12.2026), gibt die Anzahl zurück.
   Zusammengehörende Angaben werden nicht gemischt: Steht im Setup ein anderer Motor (Hersteller, Zusatzgewicht)
   als in der Grundeinstellung, bleiben Klasse und Reglement (der Typ, die Position) leer statt falsch, und umgekehrt. */
const BASIC_PAIRS = [['frame_class', 'engine', 'rules'], ['frame_make', 'frame_model'], ['ballast', 'ballast_pos']];
function fillBasics(setup) {
  const n0 = x => String(x).trim().toLowerCase().replace(',', '.'), had = k => n0(getVal(setup, k));
  const add = BASIC_KEYS.filter(k => {
    if (!BASICS[k] || had(k)) return false;
    return (BASIC_PAIRS.find(x => x.includes(k)) || []).every(o => o === k || !had(o) || had(o) === n0(BASICS[o] || ''));
  });
  add.forEach(k => { setup[k] = BASICS[k]; });
  return add.length;
}
function dataList(inp, f) {
  const dl = document.createElement('datalist'); dl.id = 'dl_' + f.k + '_' + Math.random().toString(36).slice(2, 7);
  f.list.forEach(v => dl.appendChild(new Option(v, v)));
  inp.setAttribute('list', dl.id);
  return dl;
}
function renderBasics() {
  const h = $('#x_basics'); if (!h) return;
  h.innerHTML = '';
  BASIC_KEYS.forEach(k => {
    const f = basicDef(k); if (!f) return;
    const l = el('label', null, (BASIC_LABEL[k] || f.label) + (f.unit ? ' [' + f.unit + ']' : ''));
    let i;
    if (f.type === 'select') { i = document.createElement('select'); i.appendChild(new Option('', '')); f.opts.forEach(o => i.appendChild(new Option(o, o))); }
    else { i = document.createElement('input'); i.type = 'text'; if (f.type === 'num') i.inputMode = 'decimal'; if (f.ph) i.placeholder = f.ph; }
    i.dataset.basic = k; i.value = BASICS[k] || '';
    l.appendChild(i);
    if (k === 'rules') l.appendChild(rulesLine(i, 'x_rulesInfo', f.label));
    if (f.list) l.appendChild(dataList(i, f));
    h.appendChild(l);
  });
  basicsHead();
}
/* Grundeinstellung auf- und zuklappen (Wunsch Steffen, 24.12.2026): offen, solange nichts festgelegt ist, danach zu mit
   kurzer Zusammenfassung. Selbst auf- oder zugeklappt gilt (localStorage, nur dieses Gerät). Zuklappen blendet nur aus,
   die Felder bleiben, wie sie sind. Ungespeichertes hält die Karte offen und steht sonst im Kopf. */
const BASICS_FOLD = 'kl_basics_open';
// geänderte, noch nicht gespeicherte Felder als [Feld, Wert]
function basicsEdits() {
  const drv = $('#x_driver');
  return (drv.value.trim() !== String(DRIVER || '').trim() ? [drv] : []).concat($$('#x_basics [data-basic]').filter(i => {
    const k = i.dataset.basic; return (basicVal(k, i.value) || i.value.trim()) !== (BASICS[k] || '');
  })).map(i => [i, i.value]);
}
const basicsDirty = () => basicsEdits().length > 0;
function basicsHead() {
  const ri = $('#x_basics [data-basic="rules"]'); if (ri) paintRules('x_rulesInfo', ri.value);
  const kurz = x => (x || '').replace(/\s*\(.*\)$/, '');   // „Junior (OK-J / Rotax Junior)“ → „Junior“
  const n = Object.keys(BASICS).length, main = [DRIVER, kurz(BASICS.frame_class), BASICS.engine, kurz(BASICS.frame_make)].filter(Boolean);
  $('#x_basicsSum').textContent = basicsDirty() ? 'Noch nicht gespeichert' : $('#x_basicsFold').open ? ''
    : main.length ? main.join('\u00a0· ') : n ? n + (n === 1 ? ' Wert' : ' Werte') + ' festgelegt' : 'Noch nichts festgelegt';
}
function foldBasics() {
  let own = null; try { own = localStorage.getItem(BASICS_FOLD); } catch (e) {}
  $('#x_basicsFold').open = basicsDirty() || (own !== null ? own === '1' : !DRIVER && !Object.keys(BASICS).length);
  basicsHead();
}
$('#x_basicsFold').addEventListener('toggle', basicsHead);
// nur eigenes Tippen (auch Eingabe-/Leertaste) merken, nicht das automatische Zuklappen; der Klick kommt vor dem Umschalten
$('#x_basicsFold>summary').addEventListener('click', () => { try { localStorage.setItem(BASICS_FOLD, $('#x_basicsFold').open ? '0' : '1'); } catch (e) {} });
['input', 'change'].forEach(t => $('#x_basicsFold').addEventListener(t, basicsHead));
$('#x_saveBasics').onclick = async () => {
  const v = {};
  $$('#x_basics [data-basic]').forEach(i => { v[i.dataset.basic] = String(i.value || ''); });
  const bad = BASIC_KEYS.filter(k => basicDef(k).type === 'num' && v[k].trim() && !BASIC_NUM.test(v[k].trim()));
  if (bad.length) { toast('Bitte bei „' + (BASIC_LABEL[bad[0]] || basicDef(bad[0]).label) + '“ nur eine Zahl eintragen, z. B. 7,5'); return; }
  const nb = cleanBasics(v) || {};
  const drv = $('#x_driver').value.trim();   // Fahrer gehört zur Grundeinstellung (vorher eigene Karte)
  try { await DB.put('meta', { k: 'basics', v: basicsStore(nb) }); await DB.put('meta', { k: 'driver', v: drv }); DRIVER = drv; }
  catch (e) { toast('Nicht gespeichert – Speicher voll?'); return; }
  BASICS = nb;   // erst wenn es wirklich gespeichert ist
  renderBasics();
  toast('Gespeichert – gilt ab der nächsten neuen Session');
};
// Bonus: aus der letzten Session holen, die einen dieser Werte hat (nur ins Formular, gespeichert wird erst mit „Speichern“)
$('#x_basicsFromLast').onclick = () => {
  const src = SESSIONS.filter(s => !s.conflictCopy && s.setup && BASIC_KEYS.some(k => basicVal(k, String(getVal(s.setup, k)))))[0];
  if (!src) { toast('Keine Session mit diesen Angaben gefunden'); return; }
  let n = 0;
  // Bringt die Session eine andere Klasse oder einen anderen Motor mit, aber kein Reglement, passt das eingetragene
  // Reglement nicht mehr: leeren statt falscher Warnungen in jeder neuen Session
  const f = k => $('#x_basics [data-basic="' + k + '"]'), sv = k => basicVal(k, String(getVal(src.setup, k)));
  // (auch wenn das Feld bisher leer war). Umgekehrt: Reglement ohne Klasse und Motor passt nicht sicher zu den hier eingetragenen
  const pair = ['frame_class', 'engine'];
  const clr = !!f('rules').value && !sv('rules') && pair.some(k => sv(k) && sv(k).toLowerCase() !== f(k).value.trim().toLowerCase());
  const skip = !!sv('rules') && sv('rules') !== f('rules').value && !pair.some(sv) && pair.some(k => f(k).value.trim());
  if (clr) f('rules').value = '';
  $$('#x_basics [data-basic]').forEach(i => { const x = basicVal(i.dataset.basic, String(getVal(src.setup, i.dataset.basic))); if (x && !(skip && i.dataset.basic === 'rules')) { i.value = x; n++; } });
  basicsHead();
  toast(n + (n === 1 ? ' Wert' : ' Werte') + ' aus ' + trackName(src.trackId) + ', ' + deDate(src.date) + ' übernommen, ' + (clr ? 'Reglement geleert (passt evtl. nicht zu Klasse oder Motor)' : skip ? 'Reglement nicht (Klasse und Motor fehlen in der Session)' : 'übrige Felder unverändert') + ' – jetzt prüfen und speichern');
};
async function renderBases() {
  const bs = await DB.all('baselines'); const h = $('#x_bases'); h.innerHTML = '';
  if (!bs.length) { h.appendChild(el('div', 'hint', 'Noch keine Basis-Setups gespeichert.')); return; }
  bs.forEach(b => {
    const r = el('div', 'cn');
    r.appendChild(el('div', 'm', b.name));
    const x = el('button', 'x', '×');
    x.setAttribute('aria-label', 'Basis-Setup „' + b.name + '“ löschen');
    x.onclick = async () => { await DB.del('baselines', b.id); renderBases();
      toast('„' + b.name + '“ gelöscht', { label: 'Rückgängig', fn: async () => { await DB.put('baselines', b); renderBases(); } }); };
    r.appendChild(x); h.appendChild(r);
  });
}

/* ---------- Einstellungen: Raster + Relevanz ---------- */
$('#x_raster').onchange = e => loadImage(e, async d => {
  RASTER = d; await DB.put('meta', { k: 'raster', v: d });
  renderRasterPrev(); toast('Rastervorlage gespeichert');
});
$('#x_rasterDel').onclick = async () => {
  RASTER = null; await DB.del('meta', 'raster'); renderRasterPrev(); toast('Vorlage entfernt');
};
function renderRasterPrev() {
  const h = $('#x_rasterPrev'); h.innerHTML = '';
  if (!RASTER) { h.appendChild(el('div', 'hint', 'Keine Vorlage hinterlegt.')); return; }
  const w = el('div', 'snipwrap'); const i = document.createElement('img'); i.src = RASTER;
  w.appendChild(i); h.appendChild(w);
}
function labelOf(key) {
  for (const g of SETUP_GROUPS) for (const f of g.fields) if (f.k === key) return g.title + ' → ' + f.label;
  for (const f of WEATHER_FIELDS) if (f.k === key) return 'Wetter → ' + f.label;
  return key;
}
function renderRel() {
  const h = $('#x_rel'); h.innerHTML = '';
  if (!RELEVANT.size) { h.textContent = 'Noch keine Felder mit Stern. In der Session auf den Stern ☆ neben einem Feld tippen.'; return; }
  h.textContent = RELEVANT.size + ' Felder mit Stern: ' + Array.from(RELEVANT).map(labelOf).join(', ');
}
$('#x_relClear').onclick = async () => {
  const old = Array.from(RELEVANT);
  if (!old.length) { toast('Es sind keine Sterne gesetzt'); return; }
  RELEVANT = new Set(); RELSAVED = true; await DB.put('meta', { k: 'relevant', v: [] });
  renderRel(); if (typeof applyRelFilter === 'function') applyRelFilter();
  toast('Sterne entfernt', { label: 'Rückgängig', fn: async () => {
    RELEVANT = new Set(old); await DB.put('meta', { k: 'relevant', v: old });
    renderRel(); if (typeof applyRelFilter === 'function') applyRelFilter(); toast('Sterne zurück');
  } });
};

/* ---------- Abstimmung: Assistent + Auswertung ---------- */
$('#tuneTabA').onclick = () => switchTune('a');
$('#tuneTabB').onclick = () => switchTune('b');
$('#tuneTabC').onclick = () => switchTune('c');
function switchTune(t) {
  $('#tune_assist').classList.toggle('hidden', t !== 'a');
  $('#tune_data').classList.toggle('hidden', t !== 'b');
  $('#tune_wiki').classList.toggle('hidden', t !== 'c');
  $('#tuneTabA').className = 'btn ' + (t === 'a' ? 'primary' : 'ghost');
  $('#tuneTabB').className = 'btn ' + (t === 'b' ? 'primary' : 'ghost');
  $('#tuneTabC').className = 'btn ' + (t === 'c' ? 'primary' : 'ghost');
  if (t === 'b') renderAnalysis();
  if (t === 'c') wikiMode('list');
}
function renderTune() {
  const h = $('#tune_assist');
  if (!h.dataset.built) {
    const intro = el('div', 'card');
    intro.appendChild(el('h3', null, 'Vorgehen'));
    intro.appendChild(el('div', 'hint', TUNE_RULES.intro));
    h.appendChild(intro);
    TUNE_RULES.groups.forEach(g => {
      const d = el('details', 'tg');
      d.appendChild(el('summary', null, g.title));
      g.items.forEach(it => {
        d.appendChild(el('div', 'tsym', it.s));
        it.m.forEach(([cat, doIt, why]) => {
          const m = el('div', 'tm');
          m.appendChild(el('div', 'cat ' + cat, cat));
          m.appendChild(el('div', 'do', doIt));
          m.appendChild(el('div', 'why', why));
          const u = el('button', 'use', '→ in „nächste Session" übernehmen');
          u.onclick = async () => {
            if (!SESSIONS.length) { toast('Erst eine Session anlegen'); return; }
            const s = SESSIONS[0];
            s.next = ((s.next || '') + (s.next ? '\n' : '') + '- ' + doIt).trim();
            await DB.put('sessions', s);
            toast('Notiert bei ' + trackName(s.trackId) + ' ' + deDate(s.date));
          };
          m.appendChild(u);
          d.appendChild(m);
        });
      });
      h.appendChild(d);
    });
    h.dataset.built = '1';
  }
}

function linfit(pts) {
  const n = pts.length; if (n < 3) return null;
  const mx = pts.reduce((a, p) => a + p.x, 0) / n, my = pts.reduce((a, p) => a + p.y, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  pts.forEach(p => { sxy += (p.x - mx) * (p.y - my); sxx += (p.x - mx) ** 2; syy += (p.y - my) ** 2; });
  if (!sxx || !syy) return null;
  const b = sxy / sxx, a = my - b * mx;
  return { a, b, r2: (sxy * sxy) / (sxx * syy), n };
}
function scatter(pts, xl, yl, fit) {
  const W = 320, H = 200, P = 34;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const dx = (x1 - x0) || 1, dy = (y1 - y0) || 1;
  const px = v => P + (v - x0 + dx * 0.05) / (dx * 1.1) * (W - P - 8);
  const py = v => H - P - (v - y0 + dy * 0.05) / (dy * 1.1) * (H - P - 12);
  let s = '<svg class="plot" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
  s += '<line x1="' + P + '" y1="' + (H - P) + '" x2="' + (W - 6) + '" y2="' + (H - P) + '" stroke="#2a2f3a"/>';
  s += '<line x1="' + P + '" y1="8" x2="' + P + '" y2="' + (H - P) + '" stroke="#2a2f3a"/>';
  if (fit) {
    const a = px(x0), b = px(x1);
    s += '<line x1="' + a + '" y1="' + py(fit.a + fit.b * x0) + '" x2="' + b + '" y2="' + py(fit.a + fit.b * x1) + '" stroke="#f2690c" stroke-width="2" stroke-dasharray="5 4"/>';
  }
  pts.forEach(p => { s += '<circle cx="' + px(p.x) + '" cy="' + py(p.y) + '" r="4" fill="#35c26b"/>'; });
  const f = 'font-size="9" fill="#9aa3b2"';
  s += '<text x="' + P + '" y="' + (H - P + 13) + '" ' + f + '>' + x0.toFixed(3) + '</text>';
  s += '<text x="' + (W - 40) + '" y="' + (H - P + 13) + '" ' + f + '>' + x1.toFixed(3) + '</text>';
  if (y1 !== y0) s += '<text x="2" y="14" ' + f + '>' + y1 + '</text>';   // gleiche Werte: Achse nur einmal beschriften
  s += '<text x="2" y="' + (H - P) + '" ' + f + '>' + y0 + '</text>';
  s += '<text x="' + (W / 2 - 30) + '" y="' + (H - 4) + '" ' + f + '>' + xl + '</text>';
  s += '<text x="2" y="' + (H - 14) + '" ' + f + '>' + yl + '</text>';
  return s + '</svg>';
}
function sessDensity(s) {
  const w = s.weather || {};
  return airDensity(num(w.air_temp), num(w.humidity), num(w.pressure));
}
function renderAnalysis() {
  const h = $('#tune_data'); h.innerHTML = '';

  // 1) Hauptdüse vs Luftdichte
  const jp = [];
  SESSIONS.forEach(s => {
    const d = sessDensity(s), j = num(getVal(s.setup, 'main_jet'));
    if (d && j) jp.push({ x: d.rho, y: j, s });
  });
  const c1 = el('div', 'card');
  c1.appendChild(el('h3', null, 'Hauptdüse vs. Luftdichte'));
  if (jp.length < 3) {
    c1.appendChild(el('div', 'hint', 'Noch zu wenig Daten (' + jp.length + ' von mindestens 3 Sessions mit Düse + Wetter). Trage bei jedem Turn Hauptdüse, Lufttemperatur, Luftfeuchte und Luftdruck ein – danach steht hier deine eigene Linie.'));
  } else {
    const fit = linfit(jp);
    c1.innerHTML += scatter(jp, 'Luftdichte kg/m³', 'Düse', fit);
    if (fit) {
      const last = jp[0];
      const pred = fit.a + fit.b * last.x;
      c1.appendChild(el('div', 'density')).innerHTML =
        'Deine Linie: Düse ≈ <b>' + fit.a.toFixed(1) + ' ' + (fit.b >= 0 ? '+' : '−') + ' ' + Math.abs(fit.b).toFixed(1) + ' × Luftdichte</b>'
        + '<br>Bestimmtheitsmaß R² = ' + fit.r2.toFixed(2) + ' aus ' + fit.n + ' Sessions'
        + '<br>Bei ' + last.x.toFixed(4) + ' kg/m³ (letzte erfasste Session) läge dein bisheriger Schnitt bei <b>~' + Math.round(pred) + '</b>.'
        + '<br><span style="color:var(--dim)">Das ist reine Statistik aus deinen eigenen Einträgen, keine Empfehlung. Bei R² unter etwa 0,5 ist der Zusammenhang zu schwach – dann fehlen Daten oder es wirken andere Einflüsse.</span>';
    }
  }
  h.appendChild(c1);

  // 2) Bestzeit vs Reifendruck kalt (Mittel)
  const pp = [];
  SESSIONS.forEach(s => {
    const sb = bestOkOf(s); if (sb === null) return;
    const q = (s.setup || {}).p_cold; if (!q) return;
    // Tippfehler wie 17,5 bar nicht mitnehmen: Kartreifen fahren unter 3 bar
    const vals = ['fl', 'fr', 'rl', 'rr'].map(k => num(q[k])).filter(v => v !== null && v > 0 && v <= 3);
    if (vals.length < 2) return;
    pp.push({ x: vals.reduce((a, b) => a + b, 0) / vals.length, y: sb, s });
  });
  const c2 = el('div', 'card');
  c2.appendChild(el('h3', null, 'Bestzeit vs. Reifendruck kalt'));
  if (pp.length < 3) c2.appendChild(el('div', 'hint', 'Noch zu wenig Daten (' + pp.length + '/3). Kalte Drücke und Rundenzeiten eintragen.'));
  else {
    c2.innerHTML += scatter(pp, 'Ø Druck kalt [bar]', 'Bestzeit s', linfit(pp));
    const best = pp.slice().sort((a, b) => a.y - b.y)[0];
    c2.appendChild(el('div', 'density')).innerHTML =
      'Schnellste erfasste Session: <b>' + fmtLap(best.y) + '</b> bei Ø ' + best.x.toFixed(2) + ' bar kalt · ' + esc(trackName(best.s.trackId) + ' ' + deDate(best.s.date));
  }
  h.appendChild(c2);

  // 3) Bestzeiten je Strecke
  const c3 = el('div', 'card');
  c3.appendChild(el('h3', null, 'Bestzeit je Strecke'));
  const byTrack = {};
  SESSIONS.forEach(s => {
    const b = bestOkOf(s); if (b === null) return;
    if (!byTrack[s.trackId] || b < byTrack[s.trackId].b) byTrack[s.trackId] = { b, s };
  });
  const keys = Object.keys(byTrack);
  if (!keys.length) c3.appendChild(el('div', 'hint', 'Noch keine Rundenzeiten erfasst.'));
  else {
    const t = el('table', 'cmp');
    let rows = '<tr><th>Strecke</th><th>Beste</th><th>Bedingungen</th></tr>';
    keys.forEach(k => {
      const e = byTrack[k], d = sessDensity(e.s), w = e.s.weather || {};
      rows += '<tr><td class="k">' + esc(trackName(k)) + '</td><td>' + esc(fmtLap(e.b)) + '</td><td>'
        + esc(deDate(e.s.date) + (w.air_temp ? ' · ' + w.air_temp + '°C' : ''))
        + (d ? ' · ' + d.rho.toFixed(3) + ' kg/m³' : '') + '</td></tr>';
    });
    t.innerHTML = rows; c3.appendChild(t);
  }
  h.appendChild(c3);

  // 4) Auswertung markierter Felder
  const c4 = el('div', 'card');
  c4.appendChild(el('h3', null, 'Meine Felder über alle Sessions'));
  c4.appendChild(el('div', 'hint', 'Werte je Rad als VL/VR/HL/HR, neueste Session zuerst.'));
  if (!RELEVANT.size) c4.appendChild(el('div', 'hint', 'Keine Felder markiert.'));
  else {
    const t = el('table', 'cmp');
    let rows = '<tr><th>Feld</th><th>Werte (neueste zuerst)</th></tr>';
    Array.from(RELEVANT).forEach(k => {
      const vals = SESSIONS.slice(0, 8).map(s => {
        const v = getVal(s.setup, k) || getVal(s.weather, k);
        // Werte je Rad (Luftdruck usw.) sind Objekte: als VL/VR/HL/HR zeigen statt „[object Object]“
        if (v && typeof v === 'object') { const q = ['fl', 'fr', 'rl', 'rr'].map(c => v[c] === undefined || v[c] === '' ? '–' : v[c]); return q.every(x => x === '–') ? '–' : q.join('/'); }
        return v === '' ? '–' : v;
      });
      rows += '<tr><td class="k">' + esc(labelOf(k)) + '</td><td class="mono">' + esc(vals.join(' · ')) + '</td></tr>';
    });
    t.innerHTML = rows; c4.appendChild(t);
  }
  h.appendChild(c4);
}

/* ---------- Rasterschema-Einstellungen ---------- */
function renderGridCfg() {
  $('#g_cols').value = GRID.cols; $('#g_rows').value = GRID.rows;
  $('#g_zx').value = GRID.zx; $('#g_zy').value = GRID.zy;
  const p = $('#g_prev'); p.innerHTML = '';
  const w = el('div', 'snipwrap'); const i = document.createElement('img');
  i.src = RG.dataUrl(GRID); w.appendChild(i); p.appendChild(w);
}
['g_cols', 'g_rows', 'g_zx', 'g_zy'].forEach(id => {
  $('#' + id).addEventListener('change', async e => {
    const k = id.slice(2);
    const v = num(e.target.value);
    if (v !== null) GRID[k] = (k === 'cols' || k === 'rows') ? Math.max(2, Math.round(v)) : Math.max(0, Math.round(v));
    GRID.zx = Math.min(GRID.zx, GRID.cols); GRID.zy = Math.min(GRID.zy, GRID.rows);
    await DB.put('meta', { k: 'grid2', v: GRID });
    renderGridCfg();
    if (CUR) renderSniper();
  });
});

/* ---------- Feedback per E-Mail ----------
   Oeffnet die Mail-App des Nutzers mit vorbereitetem Text. Es wird nichts
   automatisch verschickt und nichts an den Anbieter uebertragen; der Nutzer
   sieht die Nachricht und schickt sie selbst ab. */
// Anbieter, wie er in der App steht (Info-Bereich). Einzige Stelle: ein Wechsel ist nur diese Zeile
const PROVIDER_NAME = 'Steffen Ade';
$('#x_provider').textContent = PROVIDER_NAME;
const FEEDBACK_MAIL = 'kartlab@steffenade.de';
function appVersion() {
  const m = (document.body.textContent.match(/Version\s+([0-9.]+)\s*·/) || [])[1];
  return m || '';
}
function sendFeedback() {
  const ua = navigator.userAgent || '';
  const and = (ua.match(/Android\s+([0-9.]+)/) || [])[1] || '?';
  const dev = (ua.match(/;\s*([^;)]+)\s+Build\//) || [])[1] || 'unbekannt';
  const subj = 'KartLab ' + appVersion() + ' – Feedback';
  const body = [
    'Was ist passiert / was fehlt:',
    '',
    '',
    '---------------------------------------',
    'Bitte diese Zeilen stehen lassen:',
    'App: KartLab ' + appVersion(),
    'Android: ' + and,
    'Gerät: ' + dev,
    'Sessions gespeichert: ' + SESSIONS.length,
    'Datum: ' + new Date().toLocaleString('de-DE')
  ].join('\n');
  openMail(subj, body);
}
// Vorbereitete Mail an die Kontaktadresse (Feedback, Meldung aus der Bestenliste); abschicken muss der Nutzer
function openMail(subj, body) {
  const url = 'mailto:' + FEEDBACK_MAIL + '?subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(body);
  if (window.Android && typeof Android.sendMail === 'function') {
    try { Android.sendMail(FEEDBACK_MAIL, subj, body); return; } catch (e) { /* Bridge fehlt */ }
  }
  location.href = url;
}
$('#st_feedback').onclick = sendFeedback;
$('#x_feedback').onclick = sendFeedback;

/* ---------- Wiki ---------- */
let WIKI = [], WKCUR = null;

/* Startinhalte. Format (siehe reglement.js): "## " Zwischenueberschrift,
   "- " Aufzaehlung, eingerueckte Zeile = Erklaerung zum Punkt davor,
   "[Kategorie] " am Anfang eines Punkts = farbiges Etikett. */
function tuneArticleBody(g) {
  const out = [];
  g.items.forEach(it => {
    out.push('## ' + it.s);
    it.m.forEach(([cat, doIt, why]) => { out.push('- [' + cat + '] ' + doIt); out.push('  ' + why); });
    out.push('');
  });
  return out.join('\n').trim();
}
// Wiki-Text eines Themas: eigener Einstieg (wikiIntro) und Anhang (wikiEnd) sind optional
function tuneArticle(g) {
  return (g.wikiIntro || WIKI_TUNE_INTRO) + '\n\n' + tuneArticleBody(g) + (g.wikiEnd ? '\n\n' + g.wikiEnd : '');
}
const WIKI_TUNE_INTRO = 'Wirkrichtungen nach gängiger Kart-Abstimmungslehre. Bewusst ohne Zahlenwerte – die hängen von Chassis, Reifen und Strecke ab und kommen aus deinen eigenen Aufzeichnungen. Immer nur eine Änderung je Ausfahrt.';
const WIKI_REGEN = 'Regen / Nass (Was tun?)';   // Titel wie in TUNE_RULES (schema.js)
const WIKI_OWN_BODY = [
  'Hier hältst du fest, was bei dir wirklich gewirkt hat. Ein Eintrag je Erkenntnis, dann findest du ihn über die Suche wieder.',
  '',
  '## Vorlage',
  '- Strecke:',
  '- Bedingungen (Luftdichte, Bahntemperatur):',
  '- Problem:',
  '- Änderung:',
  '- Wirkung auf die Rundenzeit:',
  '- Behalten oder verworfen:'
].join('\n');
function wikiSeed() {
  const arts = [];
  TUNE_RULES.groups.forEach(g => {
    const tags = Array.from(new Set(g.items.flatMap(i => i.m.map(m => m[0]))));
    arts.push({ id: uid(), title: g.title, tags, body: tuneArticle(g), src: 'Startinhalt (Wirkrichtungen)', ts: Date.now() });
  });
  // Reglement-Auszüge aus reglement.js (Werte aus den offiziellen PDFs, mit Artikelnummern)
  regArticles().forEach(a => {
    arts.push({ id: uid(), title: a.title, tags: a.tags, body: a.body, src: 'Reglement (Quelle im Text)', ts: Date.now() });
  });
  arts.push({ id: uid(), title: 'Eigene Erfahrungswerte', tags: ['eigene Daten'], body: WIKI_OWN_BODY, src: 'leer', ts: Date.now() });
  return arts;
}
// Reglement-Einträge: allgemeine Bestimmungen (CIK/DMSB, RMC global)
// plus die Serienausschreibungen (WAKC, SAKC, DKM, RMC Clubsport).
function regArticles() {
  const a = (typeof REG_ARTICLES !== 'undefined') ? REG_ARTICLES : [];
  const b = (typeof REG_SERIES !== 'undefined') ? REG_SERIES : [];
  return a.concat(b);
}
/* FNV-1a, nur um unveraenderte Startinhalte wiederzuerkennen */
function hash32(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
/* Pruefsummen der Startinhalte bis v2.6.4 (Titel -> Hash des Textes).
   Migration wiki_text_v4 (vorher v3) ersetzt einen Eintrag nur, wenn sein Text noch genau
   diesem Startinhalt entspricht. Selbst bearbeitete Eintraege bleiben unangetastet. */
// Zweite Prüfsumme = Fassung v2.7 bis v2.18.1 (Vorspur/Nachspur waren vertauscht)
const WIKI_OLD_HASH = {
  'Untersteuern (Kart schiebt über die Vorderachse)': ['314abc0b', '4406f07d'],
  'Übersteuern (Heck bricht aus)': ['5d7c42df', 'd0562110'],
  'Kart hoppelt / springt (Hopping)': '552f2c9f',
  'Griplevel gesamt': '590a52a3',
  'Reifen': ['772d4841', '56ae1f99'],
  'Motor / Bedüsung (Rotax Max EVO)': '1f13da06',
  'Reglement: Fahrgestell, Maße, Spurweite (CIK-FIA / DMSB)': '82d643ed',
  'Reglement: Mindestgewichte und Jahrgänge (CIK-FIA / DMSB)': 'a55f0eb6',
  'Reglement: Rotax Max Challenge (RMC) – was am Setup erlaubt ist': '21912946',
  'Reglement: RMC Clubsport ADAC 2026 (Rotax-Klassen)': '3a87380b',
  'Reglement: Westdeutscher ADAC Kart Cup (WAKC) 2026': '4375c135',
  'Reglement: Süddeutscher ADAC Kart Cup (SAKC) 2026': '16643397',
  'Reglement: Deutsche Kart-Meisterschaft (DKM) 2026': '8500a6c1',
  'Eigene Erfahrungswerte': '22441319'
};
const isOldSeed = (title, body) => [].concat(WIKI_OLD_HASH[title] || []).includes(hash32(body || ''));
async function migrateWikiText() {
  const flag = await DB.get('meta', 'wiki_text_v4');   // v4: läuft nach v3 noch einmal, wegen Vorspur/Nachspur
  if (flag) return 0;
  const fresh = wikiSeed();
  let n = 0;
  for (const w of WIKI) {
    if (!WIKI_OLD_HASH[w.title]) continue;
    const f = fresh.find(x => x.title === w.title);
    if (!f) continue;
    if (!isOldSeed(w.title, w.body)) {
      // vor v2.7 selbst bearbeitet: als bearbeitet kennzeichnen (Datum unbekannt, ts bleibt)
      if (w.body !== f.body && !w.edited) { w.edited = true; w.editedUnknown = true; await DB.put('wiki', w); }
      continue;
    }
    w.body = f.body;            // Schlagworte bleiben, wie sie sind
    await DB.put('wiki', w); n++;
  }
  await DB.put('meta', { k: 'wiki_text_v4', v: 1 });
  return n;
}
/* Doppelte Wiki-Einträge zusammenführen (seit v2.7).
   Ursache: Backup- und Wiki-Import übernehmen Einträge nach ID; eine Neuinstallation
   legt die Startinhalte mit neuen IDs an, ein älteres Backup bringt dieselben Artikel
   mit alten IDs mit - danach stehen Startinhalte und Reglement doppelt im Wiki.
   Regeln, damit nichts verloren geht:
   - "Rein" = mitgelieferter Startinhalt (Text gleich dem aktuellen Startinhalt oder genau
     dem v2.6.4-Text laut Prüfsumme), nie bearbeitet.
   - Ein reiner Eintrag wird nur gelöscht, wenn es (a) einen weiteren reinen Eintrag
     gleichen Titels gibt (einer bleibt, auf die aktuelle Fassung gehoben) oder (b) eine
     von dir bearbeitete Fassung desselben Startinhalts (gleiche Herkunft, edited).
   - Eigene Einträge ("eigener Eintrag") und Texte unbekannter Herkunft ersetzen nie
     einen Startinhalt. Von ihnen werden nur exakt gleiche Kopien (Text, Schlagworte,
     Herkunft) auf eine reduziert.
   WICHTIG bei jeder Textänderung an Startinhalten: Prüfsummen der Vorversion in
   WIKI_OLD_HASH ergänzen, sonst gelten alte Texte hier als "unbekannt" und bleiben doppelt.
   Läuft bei jedem Laden des Wikis, ist idempotent. */
async function dedupeWiki() {
  const fresh = wikiSeed();
  const groups = {};
  WIKI.forEach(w => { if (w && w.title) (groups[w.title] = groups[w.title] || []).push(w); });
  let removed = 0;
  for (const t of Object.keys(groups)) {
    const g = groups[t]; if (g.length < 2) continue;
    const f = fresh.find(x => x.title === t);
    const isPure = w => !w.edited && ((f && w.body === f.body) || isOldSeed(t, w.body));
    const pures = g.filter(isPure), rest = g.filter(w => !isPure(w));
    const del = new Set();
    if (pures.length) {
      const seedSrc = pures[0].src;
      const editedSeed = rest.some(w => w.edited && w.src === seedSrc && w.src !== 'eigener Eintrag');
      if (editedSeed) pures.forEach(w => del.add(w.id));
      else if (pures.length > 1) {
        const best = pures.find(w => f && w.body === f.body) || pures.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0))[0];
        pures.forEach(w => { if (w.id !== best.id) del.add(w.id); });
        if (f && best.body !== f.body) { best.body = f.body; await DB.put('wiki', best); }   // alter Startinhalt -> neue Fassung
      }
    }
    // exakt gleiche Kopien übriger Einträge: die neueste bleibt
    const seen = new Set();
    rest.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0)).forEach(w => {
      const key = (w.body || '') + '\u0000' + (w.tags || []).join(',') + '\u0000' + (w.src || '');
      if (seen.has(key)) del.add(w.id); else seen.add(key);
    });
    for (const id of del) { await DB.del('wiki', id); removed++; }
  }
  return removed;
}
async function loadWiki() {
  WIKI = await DB.all('wiki');
  if (!WIKI.length) {
    for (const a of wikiSeed()) await DB.put('wiki', a);
    await DB.put('meta', { k: 'wiki_text_v4', v: 1 });     // frisch angelegt = schon neue Fassung
    await DB.put('meta', { k: 'wiki_regen_v2', v: 1 });
    WIKI = await DB.all('wiki');
  }
  // Nachrüstung für bestehende Installationen: fehlende Reglement-Artikel ergänzen,
  // vorhandene (evtl. selbst bearbeitete) Einträge bleiben unangetastet.
  const flag = await DB.get('meta', 'wiki_reg_v2');
  if (!flag) {
    for (const a of regArticles()) {
      if (!WIKI.some(w => w.title === a.title)) {
        await DB.put('wiki', { id: uid(), title: a.title, tags: a.tags, body: a.body, src: 'Reglement (Quelle im Text)', ts: Date.now() });
      }
    }
    await DB.put('meta', { k: 'wiki_reg_v2', v: 1 });
    WIKI = await DB.all('wiki');
  }
  // Eintrag „Regen / Nass“ einmalig nachrüsten. Vom Nutzer gelöscht, bleibt er weg;
  // ein eigener Eintrag gleichen Titels bleibt unangetastet.
  if (!(await DB.get('meta', 'wiki_regen_v2'))) {
    const a = wikiSeed().find(x => x.title === WIKI_REGEN);
    // kurz in KartLab DEV als „Was tun bei Regen?“ ausgeliefert: unveränderten Eintrag auf die neue Fassung heben
    const dev = WIKI.find(w => w && w.title === 'Was tun bei Regen?' && hash32(w.body || '') === 'db27765e');
    if (a && !WIKI.some(w => w && w.title === a.title)) await DB.put('wiki', dev ? Object.assign(dev, { title: a.title, tags: a.tags, body: a.body }) : a);
    await DB.put('meta', { k: 'wiki_regen_v2', v: 1 });
    WIKI = await DB.all('wiki');
  }
  if (await migrateWikiText()) WIKI = await DB.all('wiki');
  if (await dedupeWiki()) WIKI = await DB.all('wiki');
  WIKI = WIKI.filter(w => w && typeof w.title === 'string');      // kaputte Altbestände nicht anzeigen
  WIKI.sort((a, b) => a.title.localeCompare(b.title));
}

/* Ansichten im Wiki-Tab: list | view | edit */
function wikiMode(m) {
  $('#wk_list').classList.toggle('hidden', m !== 'list');
  $('#wk_tools').classList.toggle('hidden', m !== 'list');
  $('#wk_searchbar').classList.toggle('hidden', m !== 'list');
  $('#wk_view').classList.toggle('hidden', m !== 'view');
  $('#wk_edit').classList.toggle('hidden', m !== 'edit');
  if (m === 'list') { renderWiki(); window.scrollTo(0, WKSCROLL); }
  else window.scrollTo(0, 0);
}
let WKSCROLL = 0;   // Listenposition, damit man nach dem Lesen dort weitermacht
function renderWiki() {
  const l = $('#wk_list'); l.innerHTML = '';
  const qRaw = ($('#wk_search').value || '').trim(), q = qRaw.toLowerCase();
  const items = WIKI.filter(a => !q || (a.title + ' ' + (a.tags || []).join(' ') + ' ' + a.body).toLowerCase().includes(q));
  if (!items.length) {
    l.appendChild(el('div', 'empty', q ? 'Nichts gefunden zu „' + qRaw + '“. Anderes Stichwort probieren oder einen eigenen Eintrag anlegen.' : 'Noch keine Einträge.'));
    return;
  }
  items.forEach(a => {
    const it = el('div', 'item'); const m = el('div', 'm');
    m.appendChild(el('div', 't', a.title));
    m.appendChild(el('div', 's', (a.tags || []).join(' · ')));
    it.appendChild(m); it.appendChild(el('div', 'b chev', '›'));
    it.onclick = () => { WKSCROLL = window.scrollY; viewWiki(a.id); };
    l.appendChild(it);
  });
}

/* Text mit anklickbaren Links in einen Knoten schreiben (ohne innerHTML) */
function appendLinked(node, text) {
  const re = /https?:\/\/[^\s)]*[^\s).,;:!?]/g;   // Satzzeichen am Ende gehören nicht zum Link
  let pos = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > pos) node.appendChild(document.createTextNode(text.slice(pos, m.index)));
    const a = document.createElement('a'); a.href = m[0]; a.textContent = m[0].replace(/^https?:\/\/(www\.)?/, '');
    node.appendChild(a);
    pos = m.index + m[0].length;
  }
  if (pos < text.length) node.appendChild(document.createTextNode(text.slice(pos)));
}
/* Wiki-Text darstellen: "## " -> Ueberschrift, "- "/"• " -> Liste,
   eingerueckte Zeile nach einem Punkt -> Erklaerung, "[Kat] " -> Etikett,
   alles andere -> Absatz mit erhaltenen Zeilenumbruechen.
   Aeltere Eintraege im Format "[Kat] Text" + eingerueckte Zeile werden ebenso erkannt. */
function renderWikiBody(host, text) {
  let ul = null, li = null, p = null;
  const close = () => { ul = null; li = null; p = null; };
  const catLabel = (node, s) => {
    const m = s.match(/^\[([^\]]+)\]\s*(.*)$/);
    if (m) { node.appendChild(el('span', 'wkcat ' + m[1], m[1])); s = m[2]; }
    appendLinked(node, s);
  };
  (text || '').split('\n').forEach(raw => {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) { close(); return; }
    if (/^#{1,3}\s/.test(line)) { close(); host.appendChild(el('h4', null, line.replace(/^#+\s*/, ''))); return; }
    const bullet = line.match(/^\s*(?:[-•]\s+)(.*)$/) || (/^\[[^\]]+\]\s/.test(line) ? [line, line] : null);
    if (bullet) {
      if (!ul) { ul = el('ul'); host.appendChild(ul); }
      p = null;
      li = el('li'); catLabel(li, bullet[1]); ul.appendChild(li);
      return;
    }
    if (li && /^\s+/.test(line)) { const sm = el('small'); appendLinked(sm, line.trim()); li.appendChild(sm); return; }
    ul = null; li = null;
    if (!p) { p = el('p'); host.appendChild(p); } else p.appendChild(document.createElement('br'));
    appendLinked(p, line.trim());
  });
}
/* Herkunft fuer die Fusszeile, ohne interne Kennungen */
const WIKI_SRC_LABEL = {
  'Startinhalt (Wirkrichtungen)': 'Startinhalt von KartLab',
  'Reglement (Quelle im Text)': 'Reglement-Auszug, Quellen im Text',
  'leer': 'Vorlage von KartLab',
  'eigener Eintrag': 'Eigener Eintrag'
};
function wikiSourceLabel(a) {
  const base = WIKI_SRC_LABEL[a.src] || a.src || 'Eigener Eintrag';
  if (!a.edited) return base;
  if (a.editedUnknown || !a.ts) return base + ' · von dir bearbeitet';
  const d = new Date(a.ts).toLocaleDateString('de-DE');
  return a.src === 'eigener Eintrag' ? base + ' · zuletzt geändert am ' + d : base + ' · von dir bearbeitet am ' + d;
}
function viewWiki(id) {
  const a = WIKI.find(x => x.id === id); if (!a) { wikiMode('list'); return; }
  WKCUR = JSON.parse(JSON.stringify(a));
  const h = $('#wk_read'); h.innerHTML = '';
  h.appendChild(el('h2', null, a.title));
  if ((a.tags || []).length) {
    const t = el('div', 'wktags');
    a.tags.forEach(x => t.appendChild(el('span', null, x)));
    h.appendChild(t);
  }
  renderWikiBody(h, a.body);
  h.appendChild(el('div', 'wksrc', wikiSourceLabel(a)));
  wikiMode('view');
}
function openWiki(id) {
  WKCUR = id ? JSON.parse(JSON.stringify(WIKI.find(a => a.id === id))) : { id: uid(), title: '', tags: [], body: '', src: 'eigener Eintrag', ts: Date.now() };
  $('#wk_title').value = WKCUR.title;
  $('#wk_tags').value = (WKCUR.tags || []).join(', ');
  $('#wk_body').value = WKCUR.body;
  $('#wk_del').classList.toggle('hidden', !id);
  WKCUR._isNew = !id;
  wikiMode('edit');
}
function closeWiki() {
  if (WKCUR && !WKCUR._isNew && WIKI.some(a => a.id === WKCUR.id)) viewWiki(WKCUR.id);
  else wikiMode('list');
}
/* Bearbeiten verlassen ohne Speichern. Wurde etwas geaendert, laesst es sich
   8 s lang per "Rückgängig" zurueckholen. */
function cancelWikiEdit() {
  const typed = { title: $('#wk_title').value, tags: $('#wk_tags').value, body: $('#wk_body').value };
  const orig = WKCUR || { title: '', tags: [], body: '' };
  const changed = typed.title !== (orig.title || '') || typed.tags !== (orig.tags || []).join(', ') || typed.body !== (orig.body || '');
  const keep = WKCUR;
  closeWiki();
  if (changed) toast('Änderungen verworfen', { label: 'Rückgängig', fn: () => {
    WKCUR = keep; $('#wk_title').value = typed.title; $('#wk_tags').value = typed.tags; $('#wk_body').value = typed.body;
    $('#wk_del').classList.toggle('hidden', !!keep._isNew); wikiMode('edit');
  } });
}
$('#wk_back').onclick = () => wikiMode('list');
$('#wk_editBtn').onclick = () => { if (WKCUR) openWiki(WKCUR.id); };
$('#wk_new').onclick = () => openWiki(null);
$('#wk_close').onclick = cancelWikiEdit;
$('#wk_search').oninput = renderWiki;
$('#wk_save').onclick = async () => {
  if (!$('#wk_title').value.trim()) { toast('Bitte einen Titel eingeben'); $('#wk_title').focus(); return; }
  delete WKCUR._isNew;
  WKCUR.title = $('#wk_title').value.trim();
  WKCUR.tags = $('#wk_tags').value.split(',').map(x => x.trim()).filter(Boolean);
  WKCUR.body = $('#wk_body').value;
  WKCUR.ts = Date.now(); WKCUR.edited = true; delete WKCUR.editedUnknown;
  await DB.put('wiki', WKCUR);
  await loadWiki(); toast('Gespeichert'); viewWiki(WKCUR.id);
};
$('#wk_del').onclick = async () => {
  const gone = WKCUR; delete gone._isNew;
  await DB.del('wiki', gone.id); await loadWiki(); wikiMode('list');
  toast('„' + gone.title + '“ gelöscht', { label: 'Rückgängig', fn: async () => {
    await DB.put('wiki', gone); await loadWiki(); viewWiki(gone.id); toast('Eintrag wiederhergestellt');
  } });
};
$('#wk_exp').onclick = async () => {
  saveFile('kartlab-wiki.json', 'application/json',
    JSON.stringify({ app: 'kartlab', type: 'wiki', version: 1, exported: new Date().toISOString(), wiki: WIKI }));
  toast(WIKI.length + ' Einträge exportiert');
};
$('#wk_imp').onclick = () => {
  if (window.Android && window.Android.openFile) { WKIMPORT = true; LTIMPORT = false; window.Android.openFile(); return; }
  $('#wk_file').click();
};
let WKIMPORT = false;
$('#wk_file').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const fr = new FileReader(); fr.onload = () => importWiki(fr.result); fr.readAsText(f); e.target.value = '';
};
async function importWiki(text) {
  let j; try { j = JSON.parse(text); } catch (err) { toast('Keine gültige Datei'); return; }
  const arr = j.wiki || (Array.isArray(j) ? j : null);
  if (!arr) { toast('Keine Wiki-Daten in der Datei'); return; }
  let neu = 0, upd = 0;
  for (const a of arr) {
    if (!a.title) continue;
    const same = WIKI.find(x => x.id === a.id) || WIKI.find(x => x.title === a.title);
    if (same) {
      if ((a.ts || 0) > (same.ts || 0)) { a.id = same.id; await DB.put('wiki', a); upd++; }
    } else { await DB.put('wiki', a); neu++; }
  }
  await loadWiki(); renderWiki();
  toast(neu + ' neu, ' + upd + ' aktualisiert');
}
