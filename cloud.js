/* cloud.js – Cloud-Sicherung und Online-Bestenliste (Google Firebase, seit 2.17-dev)

   Grundsätze (Vorgaben Steffen, 21.12.2026):
   - Alles freiwillig und standardmäßig AUS. Drei getrennte Schalter: „Cloud-Sicherung“,
     „Online-Bestenliste“ und „Setups für Auswertungen teilen“. Ohne Schalter wird das Firebase-SDK nicht einmal geladen.
   - Konten nur für Volljährige: Bestätigung vor dem Anlegen.
   - Offline zuerst: die App arbeitet immer mit IndexedDB (db.js). Der Abgleich läuft im
     Hintergrund, sobald Netz da ist; Firestore puffert Schreibvorgänge (persistentLocalCache).
   - Fotos werden NICHT hochgeladen (kein Cloud Storage): Session-Fotos und eigene Streckenfotos
     bleiben auf dem Gerät. Kein Analytics, kein Cloud Messaging.
   - Firebase JS SDK 13.5.1 (nur app, auth, firestore) liegt lokal unter vendor/firebase/,
     nichts wird von einem CDN nachgeladen. Herkunft und Prüfsummen: vendor/firebase/LIESMICH.md.

   Datenmodell (docs/cloud/FIREBASE-Datenmodell.md, Regeln: firestore.rules im Repo):
     users/{uid}                         consent{cloud,leaderboard,adult,version,…At}, nickname, lbTracks[]
     users/{uid}/{sessions|tracks|baselines|wiki|settings}/{appId}
                                         payload (JSON-Text, ohne Fotos), schemaVersion, clientUpdatedAt,
                                         serverUpdatedAt, deleted
     leaderboard/{trackKey}/entries/{uid} nickname, timeMs, sectorsMs, track, createdAt
     pool/{shareId}/sessions/{rid}        geteilte Werte (pooldata.js), expireAt (höchstens 3 Jahre); shareId und rid sind Zufallswerte
     users/{uid}/shared/{rid}             { s: Session-ID, x: Ablauf } – Verzeichnis der eigenen pool-Einträge, damit
                                          Ausschalten und Konto löschen alle finden (pool ist nicht lesbar)

   Anmeldung: signInWithPopup geht in der WebView nicht. Die Android-Hülle holt über den
   Credential Manager („Mit Google anmelden“) ein ID-Token (Android.googleSignIn) und gibt es
   über window.__onGoogleIdToken zurück; hier signInWithCredential.

   Alle Ausgaben über textContent; Daten aus der Cloud werden geprüft und nie ausgeführt. */
(function () {
  const FB_CONFIG = {
    // öffentliche Web-Konfiguration des Projekts kartlab-5b497 (kein Geheimnis; Zugriff regeln die Security Rules).
    // Bewusst ohne measurementId: kein Analytics.
    apiKey: 'AIzaSyBoLWRRSQoSp-Ib1ee30hY94DS0D_xGzNg',
    authDomain: 'kartlab-5b497.firebaseapp.com',
    projectId: 'kartlab-5b497',
    storageBucket: 'kartlab-5b497.firebasestorage.app',
    messagingSenderId: '188964422427',
    appId: '1:188964422427:web:ba4e3f801009e7185d09be'
  };
  // Erhöhen, wenn der Zustimmungstext mehr oder anderes erlaubt → erneut fragen (Start prüft), Einträge werden bis dahin
  // gelöscht. Seit 2.18.4 geht weniger hinaus als zugestimmt (nur Runden ab dem Einschalten): Version bleibt 5.
  addEventListener('load', () => { if (window.KartLabWeb) KartLabWeb.afterRedirect(FB_CONFIG); });
  const CONSENT_VERSION = 5;
  const SCHEMA = 1;                    // Aufbau von payload
  const MAX_PAYLOAD = 900000;          // Firestore-Dokument max. 1 MiB
  const SYNC_DELAY = 120000;           // nach einer Änderung 2 min sammeln, dann abgleichen (spart Lesevorgänge)
  const META = 'cloud';                // lokaler Zustand (wird selbst nicht abgeglichen)
  const NICK_RE = /^[A-Za-z0-9ÄÖÜäöüß .\-_]{3,20}$/;

  /* ---------- Referenzzeiten „Strecke üben“ ----------
     Sekunden je Strecke, Modell auf X30-Senior-Niveau. Quelle: Vorgabe Steffen (21.12.2026,
     Datei docs/cloud/referenzzeiten-spiel.json). Schlüssel = Streckenname der App.
     Strecken ohne Wert: Schätzung aus der Streckenform (Faustformel Steffen: etwa 115 km/h
     Spitze auf langen Geraden, knapp 100 km/h auf kurvigen Strecken), siehe realEstimate. */
  const REF_TIMES = {
    'Genk': 54.47, 'Spa': 44.17, 'Alfsee': 29.95, 'Altes Lager': 57.92, 'Ampfing': 45.23, 'Belleben': 40.0,
    'Büren': 44.52, 'Dahlemer Binz': 31.5, 'Dargelin': 29.68, 'Emsbüren Kartworld': 34.66, 'Görlitz Ring': 37.03,
    'Hagen': 40.76, 'Heidbergring': 31.5, 'Lichtenberg': 40.15, 'Liedolsheim': 43.73, 'Loschen': 39.77,
    'Lüneburg': 35.82, 'Memmingen': 32.63, 'Mülsen': 54.13, 'Neubrandenburg': 52.16, 'Niederkrüchten': 20.29,
    'Nordseering Büsum': 40.23, 'Oberberg': 42.24, 'Oberlandring': 29.23, 'RS Kartcenter': 56.45, 'Ramsloh': 26.9,
    'Saxoniaring': 28.45, 'Schleswig': 25.01, 'Schwarzbach': 25.66, 'Spreewaldring': 34.19, 'Straubing': 34.76,
    'Templiner': 47.45, 'Teningen': 31.51, 'Uchtelfangen': 33.74, 'Voglsam': 27.62, 'Wackersdorf': 49.34,
    'Westerwaldring': 26.38, 'Abbasanta': 29.95, 'Acquaparco': 56.27, 'Adria': 51.04, 'Alberone': 45.56,
    'Alghero': 51.06, 'Bozen Safety Park': 45.42, 'Del Lago': 35.06, 'Lignano': 48.32, 'Lonato': 49.37,
    'Mugello Kart': 31.66, 'Trentino': 45.63,
    // 8 Strecken ohne OSM-Layout: dasselbe Modell auf dem Layout der App (2,7 g quer, 1,3 g Bremsen,
    // 6,5 m/s² bis ~118 km/h), kalibriert mit 0,996 = Median Liste/Nachrechnung der 48 Strecken
    // (Streuung 0,93–1,13). Berechnet 22.12.2026, Okay Steffen.
    // Kerpen bewusst ohne Wert: 57,38 s passte nicht zum Layout (1077 m, zwei Rechnungen ergeben 42,4–42,6 s, QS
    // 22.12.2026). Bis eine echte Zeit bekannt ist, gilt die Schätzung (refInfo), in der App als „geschätzt“ vermerkt.
    'Walldorf': 29.05, 'Harsewinkel': 29.68, 'Bopfingen': 40.9, 'Oschersleben': 41.56,
    'Wittgenborn': 41.66, 'Oppenrod': 42.22, 'Schaafheim': 46.73
  };
  const MIN_SHARE = 0.92;              // umgerechnete Zeiten unter 92 % der Referenz kommen nicht in die Bestenliste

  /* ---------- lokaler Zustand ---------- */
  let S = { cloud: false, leaderboard: false, nickname: '', uid: '', email: '', lastPull: {}, pushed: {}, lbTracks: [], lastSync: 0, consentVersion: 0, share: false, shareId: '', sharePast: false, shareSince: 0, shareSkip: {}, shared: {}, sharePurge: false, boardPurge: 0, lbSince: 0, lbWait: {} };
  let FB = null;          // geladene SDK-Module + Instanzen
  let TEST_FB = null;     // nur Tests: nachgebautes Firestore im Speicher (tests/datenerhalt.html)
  let busy = null;        // laufender Abgleich (Promise)
  let timer = 0;
  let status = '';        // letzte Statuszeile
  let loaded = false;     // lokaler Zustand gelesen (vorher kein Hinweis auf der Startseite)
  const lbCache = {};     // trackKey -> eigene Online-Zeit (ms)
  let boardRun = 0;       // nur der letzte Aufruf von renderBoard schreibt

  async function loadState() {
    const m = await DB.get('meta', META);
    if (m && m.v && typeof m.v === 'object') S = Object.assign(S, m.v);
    // Bestenliste war schon vor 2.18.4 an: Wann genau, ist nicht bekannt – es zählen die Runden ab diesem Update
    if (S.leaderboard && !S.lbSince) { boardSince(true); try { await saveState(); } catch (e) { console.warn('Bestenliste', e); } }
    loaded = true;
  }
  const saveState = () => DB.put('meta', { k: META, v: S });
  const anyOn = () => S.cloud || S.leaderboard || S.share;
  const shareOff = () => ({ share: false, shareId: '', sharePast: false, shareSince: 0, shareSkip: {}, shared: {}, shareIndexed: false });

  /* ---------- Firebase laden (nur bei Bedarf) ---------- */
  // Gleichzeitige Aufrufe (Abgleich, Teilen, Löschen beim Start) teilen sich einen Ladevorgang: zweimal einrichten
  // lehnt Firestore ab. FB gilt erst, wenn die Anmeldung wiederhergestellt ist, sonst sähe der zweite „abgemeldet“.
  let fbLoading = null;
  function fb() {
    if (FB) return Promise.resolve(FB);
    if (TEST_FB) { FB = TEST_FB; return Promise.resolve(FB); }
    if (!fbLoading) fbLoading = loadFb().finally(() => { fbLoading = null; });
    return fbLoading;
  }
  async function loadFb() {
    const [A, U, F] = await Promise.all([
      import('./vendor/firebase/firebase-app.js'),
      import('./vendor/firebase/firebase-auth.js'),
      import('./vendor/firebase/firebase-firestore.js')
    ]);
    const app = A.initializeApp(FB_CONFIG);
    // ohne popupRedirectResolver: das SDK lädt so nie Skripte von apis.google.com
    const auth = U.initializeAuth(app, { persistence: [U.indexedDBLocalPersistence, U.browserLocalPersistence] });
    const db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentSingleTabManager() }) });
    await auth.authStateReady();
    FB = { A, U, F, app, auth, db };
    return FB;
  }
  const user = () => FB && FB.auth.currentUser;

  /* ---------- Anmeldung über die Android-Hülle ---------- */
  function nativeIdToken() {
    return new Promise((res, rej) => {
      if (window.KartLabWeb) { KartLabWeb.googleIdToken(FB, FB_CONFIG).then(res, rej); return; }
      if (!(window.Android && window.Android.googleSignIn)) { rej(new Error('Anmeldung geht nur in der KartLab-App auf Android.')); return; }
      const to = setTimeout(() => { window.__onGoogleIdToken = null; rej(new Error('Anmeldung abgebrochen (Zeitüberschreitung).')); }, 180000);
      window.__onGoogleIdToken = (tok, err) => {
        clearTimeout(to); window.__onGoogleIdToken = null;
        if (tok) res(String(tok)); else rej(new Error(err || 'Anmeldung abgebrochen.'));
      };
      try { window.Android.googleSignIn(); } catch (e) { clearTimeout(to); rej(e); }
    });
  }
  const errWith = (code, m) => Object.assign(new Error(m), { code });
  // Antwortet der Server nicht, wartet Firestore ohne Ende: nach der Frist melden, im Hintergrund läuft es weiter
  function within(p, ms) {
    let to; p.catch(() => {});
    return Promise.race([p, new Promise((res, rej) => { to = setTimeout(() => rej(errWith('timeout', 'Der Server antwortet gerade nicht.')), ms); })]).finally(() => clearTimeout(to));
  }
  const NET_WAIT = () => (TEST_FB && TEST_FB.wait) || 20000;
  async function signIn() {
    const f = await fb();
    const tok = await nativeIdToken();
    const cred = f.U.GoogleAuthProvider.credential(tok);
    const r = await f.U.signInWithCredential(f.auth, cred);
    if (S.uid && S.uid !== r.user.uid && (S.share || S.sharePurge || S.leaderboard || S.boardPurge || (S.lbTracks || []).length)) {     // nur das bisherige Konto kann seine Einträge löschen
      // Gleiche E-Mail, andere Kennung: das frühere KartLab-Konto wurde gelöscht. Ohne diesen Ausweg käme das
      // Gerät nie mehr von einem Konto los, das es nicht mehr gibt oder das nicht mehr erreichbar ist.
      const gone = !!S.email && S.email === r.user.email;
      const cut = await askSheet('Vom bisherigen Konto trennen?', (gone ? 'Das KartLab-Konto, mit dem dieses Gerät verbunden war, gibt es zu dieser E-Mail-Adresse nicht mehr. '
        : 'Dieses Gerät ist noch mit einem anderen Konto verbunden' + (S.email ? ' (' + S.email + ')' : '') + ', von dem noch geteilte Setups oder Bestenlisten-Einträge online sind. Hast du noch Zugriff darauf, brich ab und melde dich damit an, um sie zu löschen. ')
        + 'Nach dem Trennen lassen sich diese Einträge von hier nicht mehr löschen. Cloud-Sicherung, Bestenliste und Teilen gehen auf diesem Gerät aus; einschalten kannst du sie danach mit ' + (r.user.email || 'dem neuen Konto') + '. Deine Daten auf diesem Gerät bleiben.', 'Trennen');
      if (!cut) {
        try { await f.U.signOut(f.auth); } catch (e) {}
        throw errWith('andereskonto', 'Bitte mit dem bisherigen Konto anmelden' + (S.email ? ' (' + S.email + ')' : '') + '. Dessen Einträge müssen zuerst gelöscht werden.');
      }
    }
    if (S.uid && S.uid !== r.user.uid) { S.pushed = {}; S.lastPull = {}; S.firstSyncUid = ''; S.backupUid = ''; S.lbTracks = []; newOwner(); Object.assign(S, shareOff(), { sharePurge: false, boardPurge: 0, cloud: false, leaderboard: false, lastSync: 0 }); Object.keys(lbCache).forEach(k => delete lbCache[k]); }   // anderes Konto: alles aus (die Zustimmung galt dem bisherigen), Abgleich von vorn
    S.uid = r.user.uid; S.email = r.user.email || '';
    await saveState();
    try { await within(checkElsewhere(f, r.user), NET_WAIT()); } catch (e) {}
    return r.user;
  }

  // Zum Löschen eigener Einträge: angemeldeter Nutzer oder neue Anmeldung. null = Nutzer hat das Gerät vom
  // bisherigen Konto getrennt; dann bleibt es abgemeldet, er wollte ja nur ausschalten.
  async function ownUser() {
    if (user()) return user();
    const id = S.uid, u = await signIn();
    if (!id || u.uid === id) return u;
    try { const f = await fb(); await f.U.signOut(f.auth); } catch (e) {}
    S.email = ''; S.shareElse = false; await saveState();
    return null;
  }

  /* ---------- Zustimmung ---------- */
  const TITLE = { cloud: 'Cloud-Sicherung', leaderboard: 'Online-Bestenliste', share: 'Setups teilen' };
  // Zustimmungstexte: im Einzeldialog ganz sichtbar, in „Alles einschalten“ je Punkt unter „Genau nachlesen“.
  // Inhalt erweitert → CONSENT_VERSION erhöhen (siehe dort)
  const CONSENT = {
    cloud: [
      'Deine Sessions, Strecken (mit Koordinaten), gespeicherten Setups, Wiki-Einträge, Notizen und Einstellungen (auch der Fahrername) werden in der KartLab-Cloud (Google Firebase, Datenbank in der EU) gesichert und zwischen deinen Geräten abgeglichen. Andere Nutzer können deine Daten nicht sehen.',
      'Sind das Angaben zu deinem Kind, bestätigst du, dass du sie als Elternteil verwalten darfst.',
      'Fotos bleiben nur auf diesem Gerät. Ohne Netz arbeitet die App wie bisher; der Abgleich wird nachgeholt.',
      'Die Cloud-Sicherung ist zunächst kostenlos und wird später voraussichtlich kostenpflichtig – dann nur mit deiner aktiven Zustimmung, nie automatisch.'
    ],
    leaderboard: [
      'In „Strecke üben“ wird deine beste Spielrunde je Strecke in eine Bestenliste hochgeladen: Spitzname, Streckenname, Rundenzeit, Sektorzeiten und Datum, gespeichert unter einer zufälligen Kontokennung. Andere angemeldete Nutzer sehen diese Werte.',
      'Es zählen nur Runden ab dem Einschalten. Frühere Bestzeiten bleiben auf diesem Gerät.',
      'Dein Name, deine E-Mail-Adresse und die Namen der Fahrer im Spiel werden nicht gezeigt. Wenn du den Schalter ausschaltest oder dich abmeldest, werden deine Einträge gelöscht.'
    ],
    share: [
      'KartLab sammelt Setups vieler Fahrer, um auszuwerten, was auf welcher Strecke und bei welchem Wetter schnell ist. Auswerten kann die Daten nur der Entwickler von KartLab. Andere Nutzer sehen sie nicht.',
      'Geteilt wird je Session auf einer Standardstrecke: Strecke, Monat und Jahr, Session-Art, Klasse, Motor- und Reifentyp, Wetter, die Zahlenwerte des Setups (auch Gesamtgewicht mit Fahrer), Bestzeit, beste Sektoren und Durchschnitt.',
      'Nie geteilt: Namen, Startnummern, Mitfahrer, Notizen, Fotos, GPS, genauer Tag, Uhrzeit und eigene Strecken.',
      'Die Daten sind pseudonym, nicht anonym: Sie liegen unter einer Zufallskennung. Welche zu dir gehört, steht in deinem Konto, damit du alles wieder löschen kannst. Aus Strecke, Monat und Zeiten könnte dich jemand, der dich kennt, unter Umständen erkennen.',
      'Geteilte Einträge werden höchstens 3 Jahre gespeichert und danach gelöscht.',
      'Ausschalten, Abmelden oder Konto löschen entfernt alle geteilten Einträge aus der Cloud. Auswertungen, die vorher erstellt wurden, ändern sich dadurch nicht.',
      'Sind das Angaben zu deinem Kind, bestätigst du, dass du sie als Elternteil teilen darfst.'
    ]
  };
  const CONSENT_LOGIN = [
      'Du meldest dich mit deinem Google-Konto an. Dafür verarbeitet Google deine E-Mail-Adresse, deinen Google-Namen und eine Kontokennung, auch in den USA.',
      'Du kannst jederzeit ausschalten und dein Konto samt Cloud-Daten in den Einstellungen löschen. Deine Daten auf diesem Gerät bleiben immer erhalten.'
  ];
  // je höchstens drei Zeilen auf 360 px: alle drei Punkte müssen über dem Knopf zu lesen sein, ohne zu scrollen
  const CONSENT_SHORT = {
    cloud: 'Sichert deine Daten samt Fahrername bei Google Firebase. Fotos bleiben hier. Später evtl. kostenpflichtig, nur mit Zustimmung.',
    leaderboard: 'Andere Nutzer sehen Spitzname, Strecke, Zeiten und Datum deiner besten Spielrunden ab jetzt.',
    share: 'Der Entwickler wertet Strecke, Monat, Setup, Gewicht, Wetter und Zeiten neuer und geänderter Sessions aus: ohne Namen, aber evtl. erkennbar, höchstens 3 Jahre.'
  };
  // Öffnet den Browser: MainActivity gibt fremde Adressen an Android weiter, die App bleibt stehen (auch offline)
  const PRIVACY_URL = 'https://fsa-kartlab.github.io/kartlab-datenschutz/';
  const privacyLink = () => { const a = el('a', 'extlink', 'Datenschutzerklärung'); a.href = PRIVACY_URL; a.target = '_blank'; a.rel = 'noopener'; return a; };
  const chkRow = (id, text) => {
    const l = el('label', 'chk'), i = document.createElement('input'); l.dataset.nodirty = '1'; i.type = 'checkbox'; i.id = id;
    l.appendChild(i); l.appendChild(document.createTextNode(' ' + text)); return { row: l, box: i };
  };
  /* „Alles einschalten“ (Wunsch Steffen, 22.12.2026): ein Fenster, ein Tipp und eine Anmeldung für alle drei. Der Tipp
     auf den Knopf ist die Zustimmung zu den drei Punkten, die darüber stehen. Kästchen gibt es nur unter „Auswahl
     anpassen“, dort ist nichts vorab angehakt (vorab gesetzte Haken sind keine wirksame Einwilligung, EuGH C-673/17).
     Alter und Knöpfe bleiben beim Scrollen sichtbar. Rückgabe { kinds, past } oder null. */
  function allSheet() {
    return new Promise(res => {
      const fin = dlgDone(res), box = el('div', 'clall'), picks = {}; let pick = false;
      for (const kind of ['cloud', 'leaderboard', 'share']) {
        const c = chkRow('cl_all_' + kind, TITLE[kind]); picks[kind] = c.box; c.row.classList.add('clpick');
        box.appendChild(c.row);
        const sp = el('p', 'shtext', CONSENT_SHORT[kind]); sp.id = c.box.id + '_t'; c.box.setAttribute('aria-describedby', sp.id); box.appendChild(sp);
        c.box.onchange = sync;
      }
      const past = chkRow('cl_past', 'Auch bisherige Sessions teilen (sonst nur neue und ab jetzt geänderte)');
      box.appendChild(past.row);
      past.box.onchange = () => { if (past.box.checked) picks.share.checked = true; sync(); };
      const d = el('details', 'clmore'); d.appendChild(el('summary', null, 'Genau nachlesen'));
      for (const kind of Object.keys(CONSENT)) { d.appendChild(el('b', null, TITLE[kind])); CONSENT[kind].forEach(t => d.appendChild(el('p', 'shtext', t))); }
      box.appendChild(d);
      box.appendChild(privacyLink());
      CONSENT_LOGIN.forEach(t => box.appendChild(el('p', 'shtext', t)));
      box.appendChild(el('p', 'shtext', 'Sind Angaben zu deinem Kind dabei, bestätigst du, dass du sie als Elternteil verwalten und teilen darfst. Junior-Fahrer brauchen kein Konto: Ein Elternteil meldet sich an und behält die Kontrolle.'));
      const adult = chkRow('cl_adult', 'Ich bin mindestens 18 Jahre alt.'); adult.box.onchange = sync;
      const go = () => {
        const kinds = Object.keys(picks).filter(k => !pick || picks[k].checked);
        if (!adult.box.checked || !kinds.length) return;
        fin({ kinds, past: pick && past.box.checked }); closeSheet();
      };
      const some = sheetBtn('Auswahl einschalten', 'primary', go); some.id = 'cl_some';
      const all = sheetBtn('Alles einschalten', 'primary', go); all.id = 'cl_allgo';
      const bar = el('div', 'clbar'), mode = el('button', 'cllink'); mode.type = 'button'; mode.id = 'cl_pick';
      mode.onclick = () => { pick = !pick; sync(); if (pick) picks.cloud.focus(); };
      function sync() {
        Object.values(picks).concat(past.box).forEach(x => { x.hidden = x.disabled = !pick; if (!pick) x.checked = false; });
        if (!picks.share.checked) past.box.checked = false;
        box.classList.toggle('pick', pick); past.row.hidden = !pick; some.hidden = !pick; all.hidden = pick;
        all.disabled = !adult.box.checked;
        some.disabled = !adult.box.checked || !Object.values(picks).some(x => x.checked);
        mode.textContent = pick ? 'Doch alles einschalten' : 'Auswahl anpassen';
        fit();
      }
      // Passen nicht alle drei Punkte über die Leiste (große Schrift, kleines Display), nennt die Leiste sie
      const scope = el('p', 'clscope', 'Schaltet ein: Cloud-Sicherung, Bestenliste und Setups teilen. Einzelheiten weiter unten.');
      function fit() {
        const panel = bar.closest('.shpanel'), last = document.getElementById('cl_all_share_t'); if (!panel || !last) return;
        scope.hidden = true;
        const under = last.getBoundingClientRect().bottom + panel.scrollTop > bar.getBoundingClientRect().top + 1;
        scope.hidden = pick || !under;
        panel.style.scrollPaddingBottom = bar.offsetHeight + 'px';       // Tastatur: nichts unter der Leiste
      }
      const w = openSheet('KartLab-Cloud', 'Freiwillig, jederzeit einzeln abschaltbar. Anmeldung mit Google.', [],
        [sheetBtn('Abbrechen', 'ghost', () => { fin(null); closeSheet(); }), some, all], box);
      const foot = w.querySelector('.shfoot');
      foot.parentNode.insertBefore(bar, foot); bar.appendChild(scope); bar.appendChild(adult.row); bar.appendChild(foot); bar.appendChild(mode);
      sync(); window.addEventListener('resize', fit); w._onclose = () => { window.removeEventListener('resize', fit); fin(null); };
    });
  }
  // Zeigt den Zustimmungstext; Rückgabe true (bei „teilen“ { past }), wenn bestätigt (inkl. Volljährigkeit).
  function consentSheet(kind) {
    return new Promise(res => {
      const fin = dlgDone(res);
      const box = el('div');
      let past = null;                       // nur „teilen“: auch bisherige Sessions?
      const p = t => box.appendChild(el('p', 'shtext', t));
      CONSENT[kind].forEach(p);
      if (kind === 'share') {
        const c = chkRow('cl_past', 'Auch bisherige Sessions teilen (sonst nur neue und ab jetzt geänderte)');
        past = c.box; box.appendChild(c.row);
      }
      CONSENT_LOGIN.forEach(p);
      box.appendChild(privacyLink());
      const lab = el('label', 'chk'); lab.dataset.nodirty = '1';
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.id = 'cl_adult';
      lab.appendChild(cb); lab.appendChild(document.createTextNode(' Ich bin mindestens 18 Jahre alt.'));
      box.appendChild(lab);
      box.appendChild(el('p', 'shtext', 'Junior-Fahrer brauchen kein Konto: Ein Elternteil meldet sich an und behält die Kontrolle.'));
      const ok = sheetBtn('Mit Google anmelden', 'primary', () => {
        if (!cb.checked) { toast('Bitte bestätige, dass du volljährig bist'); cb.focus(); return; }
        fin(past ? { past: past.checked } : true); closeSheet();
      });
      const w = openSheet(TITLE[kind] + ' einschalten', null, [],
        [sheetBtn('Abbrechen', 'ghost', () => { fin(false); closeSheet(); }), ok], box);
      if (user()) ok.textContent = 'Einschalten';
      w._onclose = () => fin(false);
    });
  }
  // Einwilligung im Konto vermerken. changed = { kind, on }: nur dann wird ein Zeitstempel
  // (Serverzeit) für Ein- bzw. Ausschalten gesetzt – Nachweis nach Art. 7 Abs. 1 DSGVO.
  // x = jetziges Konto-Dokument. Geschrieben wird nur der geänderte Schalter: Die anderen können auf einem
  // anderen Gerät desselben Kontos an sein. Nur beim Anlegen braucht das Dokument alle (firestore.rules).
  function consentData(f, changed, x) {
    const now = f.F.serverTimestamp(), old = (x && x.consent) || {}, c = {};
    ['cloud', 'leaderboard'].forEach(k => { if (typeof old[k] !== 'boolean') c[k] = !!S[k]; });
    if (old.adult !== true || (changed && changed.on)) { c.adult = true; c.version = CONSENT_VERSION; }
    // Die Version gilt fürs ganze Konto. Wird nach einem neuen Text nur etwas anderes eingeschaltet, darf die alte
    // Zustimmung zur Bestenliste nicht als neue gelten: zurücknehmen, dann löscht purgeBoard die Einträge.
    if (changed && changed.on && changed.kind !== 'leaderboard' && old.leaderboard === true && (old.version || 0) < CONSENT_VERSION) {
      c.leaderboard = false; c.leaderboardOffAt = now;
      if (!S.leaderboard && !S.boardPurge) S.boardPurge = 2;
    }
    if (changed) c[changed.kind] = !!changed.on;
    if (changed && changed.on) { c[changed.kind + 'At'] = now; c.adultAt = now; }
    if (changed && !changed.on) c[changed.kind + 'OffAt'] = now;
    const data = { updatedAt: now };
    if (Object.keys(c).length) data.consent = c;                 // leere Map würde die Zustimmungen ersetzen
    if (S.nickname) data.nickname = S.nickname;
    return data;
  }
  // Rückgabe: war dieser Punkt im Konto schon (nach jetzigem Text) an, z. B. über ein anderes Gerät?
  async function writeConsent(changed) {
    const f = await fb(), u = user(); if (!u) return false;
    const d = await f.F.getDoc(f.F.doc(f.db, 'users', u.uid)), x = d.exists() ? d.data() : null, o = (x && x.consent) || {};
    const was = !!changed && o[changed.kind] === true && (o.version || 0) >= CONSENT_VERSION;
    if (changed && changed.on && changed.kind === 'leaderboard') S.lbOff = offAt(o);   // speichert turnOn
    await f.F.setDoc(f.F.doc(f.db, 'users', u.uid), consentData(f, changed, x), { merge: true });
    return was;
  }

  /* ---------- Schalter ---------- */
  async function enable(kind) {
    if (!navigator.onLine) { toast('Zum Einschalten brauchst du einmal Netz'); return false; }
    const agreed = await consentSheet(kind);
    return agreed ? turnOn([kind], !!agreed.past) : false;
  }
  async function enableAll() {
    if (!navigator.onLine) { toast('Zum Einschalten brauchst du einmal Netz'); return false; }
    const agreed = await allSheet();
    return agreed ? turnOn(agreed.kinds, agreed.past) : false;
  }
  // Nach der Zustimmung: einmal anmelden, dann jeden Punkt für sich. Scheitert einer, bleiben die anderen an.
  async function turnOn(kinds, past) {
    setStatus('Anmelden …');
    const on = [], fails = [];
    try { if (!user()) await signIn(); } catch (e) { console.warn('Cloud', e); setStatus(errText(e)); return false; }
    for (const kind of kinds) {
      let owed = 0;                                              // Einträge nach altem Text, die ohne neue Zustimmung wegmüssen
      try {
        if (kind === 'leaderboard' && !NICK_RE.test(S.nickname || '')) {
          const n = await askNick(S.nickname || '');
          if (!n) continue;                                      // ohne Spitznamen keine Bestenliste, der Rest geht weiter
          S.nickname = n;
        }
        if (kind === 'share') {
          try { await within(prepareShare(past), NET_WAIT()); }
          // Antwort blieb aus: die Zustimmung könnte trotzdem ankommen, also wieder zurücknehmen
          catch (e) { if (e.code === 'timeout') { shareRun++; S.sharePurge = true; } throw e; }
        }
        if (kind === 'leaderboard') { if (boardBusy) await within(boardBusy.catch(() => {}), NET_WAIT()); owed = S.boardPurge; S.boardPurge = 0; boardSince(true); turning = true; }
        S[kind] = true; S.consentVersion = CONSENT_VERSION;
        await saveState();
        if (kind !== 'share') {
          const w = writeConsent({ kind, on: true });
          try { await within(w, NET_WAIT()); }
          // kommt die Zustimmung nach der Frist doch noch an, wieder zurücknehmen: hier steht der Schalter auf aus.
          // War der Punkt vorher schon an, gehört die Zustimmung zu einem anderen Gerät und bleibt.
          catch (e) { if (e.code === 'timeout') w.then(was => (S[kind] || was ? null : writeConsent({ kind, on: false }))).catch(() => {}); throw e; }
        }
        if (S.delOpen) { S.delOpen = false; await saveState(); }   // wieder in Benutzung: Hinweis auf das abgebrochene Löschen ist erledigt
        if (kind === 'leaderboard') await saveState();             // S.lbOff aus writeConsent
        on.push(kind);
      } catch (e) {
        console.warn('Cloud', e);
        if (kind === 'leaderboard') boardSince(false);
        S[kind] = false; if (owed) S.boardPurge = 1;              // 1, nicht 2: eine verspätet ankommende Zustimmung zählt nicht
        await saveState();
        fails.push((kinds.length > 1 ? TITLE[kind] + ' ist nicht an. ' : '') + errText(e));
      } finally { if (kind === 'leaderboard') turning = false; }
    }
    const tell = () => setStatus(fails.join(' '));
    tell();
    if (on.length > 1) toast(on.length === 3 ? 'Danke! Alles ist an' : on.map(k => TITLE[k]).join(' und ') + ' sind an');
    else if (on.length) toast({ cloud: 'Cloud-Sicherung ist an – erster Abgleich läuft', leaderboard: 'Online-Bestenliste ist an', share: 'Danke! Teilen ist an' }[on[0]]);
    if (S.boardPurge) { await saveState(); resumePurge(); }
    if (on.indexOf('share') >= 0) shareNow();
    if (on.indexOf('cloud') >= 0) { const run = syncNow(on.length === 1); if (fails.length) run.then(() => { if (!status) tell(); }); }
    return on.length === kinds.length;
  }
  async function disable(kind) {
    if (kind === 'leaderboard') {
      if (!(await askSheet('Online-Bestenliste ausschalten?', 'Deine Einträge in der Online-Bestenliste werden gelöscht. Deine Spielzeiten auf diesem Gerät bleiben. Schaltest du später wieder ein, zählen nur Runden ab dann. Das gilt für alle Geräte mit deinem Konto.', 'Ausschalten'))) { render(); return; }
      if (!navigator.onLine) { toast('Zum Löschen deiner Einträge brauchst du Netz'); render(); return; }
      await stopBoardUi(); render(); return;
    } else if (kind === 'share') {
      if (!(await askSheet('Setups nicht mehr teilen?', 'Alle Einträge, die du geteilt hast, werden aus der Cloud gelöscht. Deine Sessions auf diesem Gerät bleiben.', 'Ausschalten und löschen'))) { render(); return; }
      if (!navigator.onLine) { toast('Zum Löschen deiner Einträge brauchst du Netz'); render(); return; }
      await stopShareUi(); render(); return;
    } else if (!(await askSheet('Cloud-Sicherung ausschalten?', 'Es wird nichts mehr abgeglichen. Deine Daten auf diesem Gerät bleiben, die Sicherung in der Cloud auch – löschen kannst du sie unter „Konto und Cloud-Daten löschen“.', 'Ausschalten'))) { render(); return; }
    S[kind] = false; await saveState();
    try { await writeConsent({ kind, on: false }); } catch (e) {}
    render();
  }
  function askNick(cur) {
    return new Promise(async res => {
      for (;;) {
        const n = await textSheet('Spitzname für die Bestenliste', '3–20 Zeichen: Buchstaben, Ziffern, Leerzeichen, . - _ (kein echter Name, keine E-Mail, keine Startnummer)', cur, 'Speichern');
        if (n === null) { res(null); return; }
        if (NICK_RE.test(n.trim())) { res(n.trim()); return; }
        toast('3–20 Zeichen: Buchstaben, Ziffern, Leerzeichen, . - _'); cur = n;
      }
    });
  }

  /* ---------- Abgleich ----------
     Grundregel (Steffen, 21.12.2026): Vorhandene Daten der Nutzer dürfen nie verloren gehen.
     - Fotos sind nur lokal. Ein Cloud-Stand ersetzt oder entfernt nie ein lokales Foto;
       lokale Fotos, die die Cloud nicht kennt (z. B. offline aufgenommen), bleiben immer.
     - Basis je Datensatz = clientUpdatedAt des letzten gemeinsamen Stands (S.pushed).
       Nur eine Seite geändert → diese Seite gewinnt. Beide geändert → Konflikt: der lokale
       Stand bleibt, der Cloud-Stand wird als Kopie „(Konflikt …)“ angelegt. Keine Geräteuhr-
       Entscheidung.
     - Eine Löschung von einem anderen Gerät löscht lokal nur, wenn der Datensatz hier seit dem
       letzten Abgleich unverändert ist – und auch dann wandert er erst in den Papierkorb
       (meta „papierkorb|…“, wiederherstellbar). Sonst bleibt er und wird neu hochgeladen. */
  const LOCAL_MARK = '#lokales-bild';
  const STD_LAYOUT = '#standard-layout';
  // Bild, das nur lokal bleibt: Foto (data:-Rasterbild) oder sehr großes Layout-SVG
  function localImg(v) { return typeof v === 'string' && v.indexOf('data:image/') === 0 && (v.indexOf('data:image/svg+xml') !== 0 || v.length > 350000); }
  function ownImg(v) { return typeof v === 'string' && v.indexOf('data:image/') === 0 && v.indexOf('data:image/svg+xml') !== 0; }
  const PHOTO_KEYS = { photos: 1, _photoStubs: 1 };
  // alle lokalen Bilder durch eine Marke ersetzen (beliebige Tiefe, z. B. sniper.img, track.img)
  function markImgs(o, depth) {
    if (!o || typeof o !== 'object' || depth > 8) return;
    for (const k of Object.keys(o)) {
      if (depth === 0 && PHOTO_KEYS[k]) continue;
      if (localImg(o[k])) o[k] = LOCAL_MARK; else markImgs(o[k], depth + 1);
    }
  }
  // Datensatz → Cloud-Payload (ohne Fotos)
  function strip(st, r) {
    const c = JSON.parse(JSON.stringify(r));
    delete c.updatedAt; delete c._saved;
    if (st === 'sessions') {
      const stubs = (c.photos || []).filter(p => p && p.id).map(p => ({ id: p.id, grp: p.grp, note: p.note || '' }))
        .concat((c._photoStubs || []).filter(p => p && p.id));
      delete c._photoStubs;
      if (stubs.length) c.photos = stubs; else delete c.photos;
    }
    // Layout einer Standardstrecke bringt die App selbst mit (layouts.js): nur eine Marke senden
    if (st === 'tracks' && typeof c.img === 'string' && typeof LAYOUTS !== 'undefined' && LAYOUTS[c.name] === c.img) c.img = STD_LAYOUT;
    // Welches Bild hier liegt (nur Prüfsumme): die Marker gehören dazu, siehe keepOwnMarks
    if (st === 'tracks' && localImg(c.img)) c.imgKey = hash(c.img);
    markImgs(c, 0);
    return c;
  }
  // lokale Bilder an dieselbe Stelle des Cloud-Stands zurücklegen; Marken ohne lokales Bild entfernen
  function restoreImgs(remote, local, depth) {
    if (!remote || typeof remote !== 'object' || depth > 8) return;
    for (const k of Object.keys(remote)) {
      if (depth === 0 && PHOTO_KEYS[k]) continue;
      const lv = local && typeof local === 'object' ? local[k] : undefined;
      if (remote[k] === LOCAL_MARK) {
        if (localImg(lv)) remote[k] = lv;
        else if (depth === 0 && k === 'img' && isUserImg(lv)) { remote[k] = lv; remote.imgElsewhere = true; }   // hiesiges eigenes Layout bleibt sichtbar
        else { delete remote[k]; if (depth === 0 && k === 'img') remote.imgElsewhere = true; }   // Foto liegt auf einem anderen Gerät
      }
      else if (ownImg(lv) && !ownImg(remote[k])) remote[k] = lv;          // eigenes Foto schlägt Layout/leer
      else if (remote[k] && typeof remote[k] === 'object') restoreImgs(remote[k], lv, depth + 1);
    }
    // Bildfelder, die nur lokal existieren, immer übernehmen
    if (local && typeof local === 'object' && !Array.isArray(local)) {
      for (const k of Object.keys(local)) {
        if (depth === 0 && PHOTO_KEYS[k]) continue;
        if (!(k in remote) && localImg(local[k])) remote[k] = local[k];
      }
    }
  }
  // Cloud-Payload + lokaler Stand → neuer lokaler Datensatz (lokale Fotos bleiben IMMER erhalten)
  function mergeIn(st, remote, local) {
    if (st === 'sessions') {
      const mine = {}; ((local && local.photos) || []).forEach(p => { if (p && p.id) mine[p.id] = p; });
      const stubsOld = {}; ((local && local._photoStubs) || []).forEach(p => { if (p && p.id) stubsOld[p.id] = p; });
      const photos = [], stubs = [], seen = {};
      (Array.isArray(remote.photos) ? remote.photos : []).forEach(p => {
        if (!p || typeof p.id !== 'string' || seen[p.id]) return;
        seen[p.id] = 1;
        const m = mine[p.id];
        if (m && m.img) photos.push(Object.assign({}, m, { grp: m.grp || p.grp, note: String(p.note || m.note || '') }));
        else stubs.push({ id: p.id, grp: String(p.grp || ''), note: String(p.note || '') });   // Foto liegt auf einem anderen Gerät
      });
      // lokale Fotos, die der Cloud-Stand nicht kennt (offline aufgenommen, anderswo entfernt): behalten
      Object.keys(mine).forEach(id => { if (!seen[id] && mine[id].img) { photos.push(mine[id]); seen[id] = 1; } });
      Object.keys(stubsOld).forEach(id => { if (!seen[id]) stubs.push(stubsOld[id]); });
      if (photos.length) remote.photos = photos; else delete remote.photos;
      if (stubs.length) remote._photoStubs = stubs; else delete remote._photoStubs;
    }
    if (st === 'tracks' && remote.img === STD_LAYOUT) {
      if (local && typeof local.img === 'string' && local.img) remote.img = local.img;
      else if (typeof LAYOUTS !== 'undefined' && LAYOUTS[remote.name]) remote.img = LAYOUTS[remote.name];
      else delete remote.img;
    }
    restoreImgs(remote, local, 0);
    if (st === 'tracks') { delete remote.imgLocal; delete remote.imgKey; if (ownImg(remote.img)) delete remote.imgElsewhere; }
    return remote;
  }
  /* Kurven-/Sektorpunkte gehören zum Bild. Bleibt beim Abgleich das hiesige Bild, obwohl das andere Gerät ein
     anderes zeigt, bleiben auch die hiesigen Punkte; Bild und Punkte der Gegenseite kommen ins Protokoll
     („Weitere Bilder“). far = Cloud-Stand vor mergeIn, r = Ergebnis, live = bisheriger Stand hier. */
  function keepOwnMarks(log, id, far, r, live) {
    const marks = t => canon([t.corners || [], t.sectors || []]), empty = t => !(t.corners || []).length && !(t.sectors || []).length;
    const farImg = far.img === STD_LAYOUT ? (typeof LAYOUTS !== 'undefined' && LAYOUTS[far.name]) : far.img;
    const other = far.img === LOCAL_MARK ? (far.imgKey ? far.imgKey !== hash(String(live.img)) : !localImg(live.img)) : !!farImg && farImg !== live.img;
    if (live.img && r.img === live.img && other) {
      setAsideImg(log, id, farImg);                              // nimmt nur eigene Bilder, keine Marke und kein Standard-Layout
      if (marks(far) !== marks(live)) setAsideMarks(log, id, far);
      r.corners = live.corners || []; r.sectors = live.sectors || []; if (live.gps) r.gps = live.gps;
      return;
    }
    if (r.img !== live.img) setAsideImg(log, id, live.img);
    const unsure = far.img === LOCAL_MARK && !far.imgKey;         // ältere Fassung: unklar, ob es dasselbe Foto ist
    if (marks(r) !== marks(live) && (r.img !== live.img || empty(r) || unsure)) setAsideMarks(log, id, live);   // hiesige Punkte nie ersatzlos verlieren
  }
  // gleicher Inhalt? (imgKey zählt nicht: jedes Gerät hat sein eigenes Foto)
  const sameContent = (st, a, b) => { const x = strip(st, a), y = Object.assign({}, b); delete x.imgKey; delete y.imgKey; return canon(x) === canon(y); };
  // stabile Form für den Inhaltsvergleich (Schlüssel sortiert)
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  // Einstellungen aus der Cloud nur mit erwartetem Typ übernehmen (wie beim Backup-Import)
  function settingOk(k, v) {
    if (k === 'driver') return typeof v === 'string' && v.length <= 60;
    if (k === 'sketch') return v === null || typeof v === 'boolean';
    if (k === 'relevant') return Array.isArray(v) && v.every(x => typeof x === 'string' && /^[\w.]{1,60}$/.test(x));
    if (k === 'checklist') return typeof cleanChecklist === 'function' ? !!cleanChecklist(v) : Array.isArray(v);
    // leer = bewusst geleert; steht etwas drin, muss davon auch etwas brauchbar sein
    if (k === 'basics') { const b = typeof cleanBasics === 'function' ? cleanBasics(v) : null; return !!b && (Object.keys(b).length > 0 || !Object.keys(v).length); }
    if (k === 'grid2') return !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every(x => typeof v[x] === 'number');
    return false;
  }
  const ID_OK = /^[A-Za-z0-9_|.-]{1,80}$/;      // wie appId in firestore.rules
  const LABEL = { sessions: 'Session', tracks: 'Strecke', baselines: 'Setup', wiki: 'Wiki' };
  const colRef = (f, uid, st) => f.F.collection(f.db, 'users', uid, st);

  /* Papierkorb: was eine Fern-Löschung lokal entfernen würde, bleibt hier wiederherstellbar */
  const TRASH = 'papierkorb|';
  async function toTrash(st, rec, why) {
    await DB.rawPut('meta', { k: TRASH + st + '|' + rec.id, v: { st, rec, at: Date.now(), why } });
  }
  async function trashList() {
    return (await DB.rawAll('meta')).filter(m => m && typeof m.k === 'string' && m.k.indexOf(TRASH) === 0 && m.v && m.v.rec);
  }
  async function restoreTrash(m) {
    const { st, rec } = m.v;
    const cur = await DB.get(st, rec.id);
    if (cur) { rec.id = uid(); }                                   // inzwischen wieder da: als Kopie
    await DB.put(st, rec);                                        // neues updatedAt → wird wieder hochgeladen
    await DB.del('meta', m.k);
  }
  // Konflikt: Cloud-Stand als eigene Kopie behalten (neue ID), lokal bleibt unverändert
  function conflictCopy(st, r, at) {
    const when = new Date(at || Date.now()).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const tag = '(Konflikt: Fassung eines anderen Geräts vom ' + when + ')';
    r.id = uid(); r.conflictCopy = true;
    if (st === 'tracks') { r.name = String(r.name || 'Strecke') + ' ' + tag; r.named = true; }
    else if (st === 'wiki') r.title = String(r.title || 'Eintrag') + ' ' + tag;
    else if (st === 'baselines') r.name = String(r.name || 'Setup') + ' ' + tag;
    else if (st === 'sessions') r.feedback = tag + (r.feedback ? '\n' + r.feedback : '');
    return r;
  }

  async function pull(f, uid) {
    const res = { n: 0, conflicts: [], trashed: 0, moved: {}, hold: new Set() };
    // Kennt die App nach einem Update eine Einstellung mehr, alle neu holen: die ältere Fassung hat sie übersprungen
    // BASIC_KEYS gehört dazu: ein neues Feld der Grundeinstellung („Reglement“) kannte die ältere Fassung auch nicht
    const known = DB.SYNC_META.join() + '|' + BASIC_KEYS.join();
    if (S.metaKnown !== known) { S.lastPull.settings = 0; S.metaKnown = known; }
    for (const st of DB.SYNC_STORES.concat(['settings'])) {
      const since = S.lastPull[st] || 0;
      const q = since ? f.F.query(colRef(f, uid, st), f.F.where('serverUpdatedAt', '>', f.F.Timestamp.fromMillis(since - 60000))) : colRef(f, uid, st);
      const snap = await f.F.getDocs(q);
      let max = since, later = false;
      for (const d of snap.docs) {
        if (d.metadata.hasPendingWrites) continue;
        const x = d.data(); const id = d.id;
        const at = typeof x.clientUpdatedAt === 'number' ? x.clientUpdatedAt : 0;
        if (x.serverUpdatedAt && x.serverUpdatedAt.toMillis) max = Math.max(max, x.serverUpdatedAt.toMillis());
        const key = st + '/' + id, base = S.pushed[key];
        if (st === 'settings') {
          // Einstellungen: kleine Werte ohne Fotos – die zuletzt geänderte Seite gewinnt (nur wenn hier unverändert)
          if (DB.SYNC_META.indexOf(id) < 0 || x.deleted) continue;
          const loc = await DB.rawGet('meta', id);
          const locAt = loc && loc.updatedAt;
          if (!loc || (locAt === base && at !== base) || (base === undefined && at > (locAt || 0))) {
            let v; try { v = JSON.parse(x.payload); } catch (e) { continue; }
            if (!settingOk(id, v)) continue;
            // Gerät mit 2.18.2 oder älter hat das Feld „Reglement“ verloren: hiesigen Wert behalten und wieder hochladen (push)
            const kept = id === 'basics' && loc ? keepRules(v, loc.v) : v, own = kept !== v; v = kept;
            // lokalen Wert nicht verlieren: wenn er abweicht, als „vorher“ aufheben (wird nicht abgeglichen)
            if (loc && canon(loc.v) !== canon(v)) await DB.rawPut('meta', { k: 'vorher|' + id, v: loc.v, at: Date.now() });
            await DB.rawPut('meta', { k: id, v, updatedAt: own ? Math.max(Date.now(), at + 1) : at }); res.n++;
            S.pushed[key] = at;
          } else if (locAt === at) S.pushed[key] = at;
          else if (at !== base) {
            // auf beiden Geräten geändert: der hiesige Wert gilt und geht gleich hoch, der andere bleibt als „vorher“ erhalten
            let v; try { v = JSON.parse(x.payload); } catch (e) { continue; }
            if (settingOk(id, v) && canon(loc.v) !== canon(v)) await DB.rawPut('meta', { k: 'vorher|' + id, v, at: Date.now() });
          }
          continue;
        }
        // offene Session mit ungespeicherter Eingabe: jetzt nicht anfassen, nächster Abgleich holt nach
        // gerade geöffnete Session: nie unter dem Formular austauschen. Im selben Lauf auch nicht
        // senden (sonst überschriebe sie die neuere Fassung eines anderen Geräts); geholt wird beim
        // nächsten Abgleich, dann mit Konflikt-Erkennung.
        if (st === 'sessions' && typeof openSessionId === 'function' && openSessionId() === id && at !== base) { later = true; res.hold.add(key); continue; }
        const loc = await DB.rawGet(st, id);
        if (loc && loc.updatedAt === at) {
          // gleicher Zeitstempel: beim ersten Abgleich trotzdem den Inhalt vergleichen (Migration sync_v1
          // setzt alten Einträgen auf jedem Gerät denselben Wert, z. B. 1)
          if (base === undefined && !loc.deleted && x.payload) {
            let r0 = null; try { r0 = JSON.parse(x.payload); } catch (e) {}
            if (r0 && typeof r0 === 'object' && !sameContent(st, loc, r0)) {
              const copy = conflictCopy(st, mergeIn(st, r0, null), at);
              copy.updatedAt = Date.now();
              await DB.rawPut(st, copy); res.n++;
              res.conflicts.push({ st, name: loc.name || loc.title || loc.date || id });
              loc.updatedAt = Date.now(); await DB.rawPut(st, loc);          // lokale Fassung geht danach hoch
              continue;
            }
          }
          S.pushed[key] = at; continue;                                     // gleicher Stand
        }
        if (at === base) continue;                                            // Cloud unverändert, lokale Änderung geht beim Senden hoch
        const localChanged = !!loc && loc.updatedAt !== base;                 // seit dem letzten Abgleich hier geändert?
        if (x.deleted) {
          let into = null; try { into = x.payload ? JSON.parse(x.payload).into : null; } catch (e) {}
          if (st !== 'tracks' || typeof into !== 'string' || into === id) into = null;
          if (!loc || loc.deleted) {
            // hier nie vorhanden, aber Glied einer Kette (d→K→M): Ziel merken, Verweise am Ende umhängen
            if (into && !(loc && loc.into)) { await DB.rawPut(st, { id, deleted: true, updatedAt: at, into }); res.chain = true; }
            S.pushed[key] = at; continue;
          }
          if (localChanged) continue;                                         // hier geändert: behalten, wird neu hochgeladen
          if (into) into = await finalInto(into);
          if (into && into !== id) {
            res.moved[id] = into;                                             // auf einem anderen Gerät zusammengeführt
            // Protokoll wie beim lokalen Zusammenführen (app.js dedupeTracks), damit „Wieder trennen“ geht.
            // Ohne keepName: die bleibende Strecke kann hier schon umbenannt angekommen sein, dann greift die Notiz „auch: …“.
            const sids = (await DB.all('sessions')).filter(x => x.trackId === id).map(x => x.id);
            await withTrackLock(async () => {
            const log = await mergeLog(), tgt = await DB.rawGet('tracks', into);     // erst in der Sperre lesen
            // eigenes Bild (Foto oder selbst erzeugtes Layout) geht an die bleibende Strecke, wenn die hier noch
            // keins hat; ihr bisheriges Bild steht für „Wieder trennen“ im Protokoll (wie dedupeTracks)
            const tookImg = !!tgt && !tgt.deleted && isUserImg(loc.img) && mayTakeImg(tgt, loc);
            await DB.put('meta', { k: 'tracks_merged', v: log.concat([{ ts: Date.now(), into, track: loc, sessions: sids, cloud: true, tookImg, keepImg: tookImg ? (tgt.img || null) : undefined }]) });
            if (tookImg) {
              tgt.img = loc.img; if (ownImg(loc.img)) delete tgt.imgElsewhere; await DB.rawPut('tracks', tgt);   // updatedAt bleibt: Foto ist nur lokal
            }
            });
            // vollständige Fassung zusätzlich in den Papierkorb (wiederherstellbar)
            await toTrash(st, loc, 'auf einem anderen Gerät mit einer gleichen Strecke zusammengeführt');
            // Verweise sofort umhängen, nicht erst am Ende (Abbruch mitten im Abgleich)
            if (typeof moveTrackRefs === 'function') { moveTrackRefsInMemory({ [id]: into }); await moveTrackRefs({ [id]: into }); }
          } else { await toTrash(st, loc, 'auf einem anderen Gerät gelöscht'); res.trashed++; }
          await DB.rawPut(st, Object.assign({ id, deleted: true, updatedAt: at }, into ? { into } : {})); res.n++;
          S.pushed[key] = at;
          continue;
        }
        let r; try { r = JSON.parse(x.payload); } catch (e) { continue; }
        if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
        const live = loc && !loc.deleted ? loc : null;
        if (live && localChanged) {
          // beide Seiten geändert: gleicher Inhalt → nur Stand angleichen, sonst Konflikt-Kopie
          if (sameContent(st, live, r)) { live.updatedAt = at; await DB.rawPut(st, live); S.pushed[key] = at; continue; }
          const copy = conflictCopy(st, mergeIn(st, r, null), at);
          copy.updatedAt = Date.now();
          await DB.rawPut(st, copy); res.n++;
          res.conflicts.push({ st, name: live.name || live.title || live.date || id });
          continue;                                                           // lokaler Stand bleibt und wird hochgeladen
        }
        // nur die Cloud hat sich geändert (oder lokal gelöscht und dort geändert: wiederherstellen)
        const far = st === 'tracks' ? JSON.parse(x.payload) : null;
        r = mergeIn(st, r, live);
        r.id = id; r.updatedAt = at; delete r.deleted; delete r.conflictCopy;
        if (live && live.conflictCopy) r.conflictCopy = true;
        if (far) {
          const done = await withTrackLock(async () => {
            // hier inzwischen gespeichert (Editor, Zusammenlegen): nichts überschreiben, nächster Abgleich erkennt den Konflikt
            const cur = await DB.rawGet(st, id);
            if ((cur && cur.updatedAt) !== (loc && loc.updatedAt)) return false;
            if (live) {
              const log = await mergeLog(), l = log.length; keepOwnMarks(log, id, far, r, live);
              if (log.length > l) await DB.put('meta', { k: 'tracks_merged', v: log });
            }
            await DB.rawPut(st, r); return true;
          });
          if (!done) { later = true; res.hold.add(key); continue; }
        } else await DB.rawPut(st, r);
        res.n++;
        S.pushed[key] = at;
      }
      S.lastPull[st] = later ? since : max;                                  // Übersprungenes beim nächsten Mal wieder holen
    }
    // Strecken, die ein anderes Gerät zusammengeführt hat: Sessions, Entwurf und Spielzeiten umhängen
    if (res.chain) await closeChains(res);
    return res;
  }
  // Wohin eine auf einem anderen Gerät zusammengeführte Strecke am Ende gehört (Löschmarken mit into verfolgen)
  async function finalInto(id) {
    for (let i = 0; i < 20; i++) {
      const r = await DB.rawGet('tracks', id);
      if (!r || !r.deleted || typeof r.into !== 'string' || r.into === id) break;
      id = r.into;
    }
    return id;
  }
  // Verweise und Protokoll, die auf ein Kettenglied zeigen, an die bleibende Strecke hängen
  async function closeChains(res) {
    const moved = {};
    for (const r of await DB.rawAll('tracks')) if (r && r.deleted && typeof r.into === 'string') {
      const to = await finalInto(r.into), t = await DB.get('tracks', to);
      if (t && to !== r.id) moved[r.id] = to;
    }
    await withTrackLock(async () => {
      const log = await mergeLog(); let ch = false;
      // nur Glieder ohne eigenen Protokolleintrag: sonst findet resolveMerged den Weg selbst
      log.forEach(e => { if (e && moved[e.into] && !log.some(x => x && x.track && !x.undone && x.track.id === e.into)) { e.into = moved[e.into]; ch = true; } });
      if (ch) await DB.put('meta', { k: 'tracks_merged', v: log });
    });
    Object.assign(res.moved, moved); res.n++;
    moveTrackRefsInMemory(moved); await moveTrackRefs(moved);
  }
  async function push(f, uid, hold) {
    const jobs = []; let skipped = 0;
    for (const st of DB.SYNC_STORES) for (const r of await DB.rawAll(st)) {
      // nur IDs, die die Regeln annehmen (sonst scheitert das ganze Paket); andere bleiben lokal
      if (!r || !r.id || typeof r.id !== 'string' || !ID_OK.test(r.id)) { if (r && !r.deleted) skipped++; continue; }
      const key = st + '/' + r.id;
      if (hold && hold.has(key)) continue;                       // Cloud hat Neueres, erst holen
      if (S.pushed[key] === r.updatedAt) continue;
      if (r.deleted && S.pushed[key] === undefined) continue;   // nie hochgeladen, nichts zu löschen
      let payload = r.deleted && r.into ? JSON.stringify({ into: String(r.into) }) : null;
      if (!r.deleted) {
        payload = JSON.stringify(strip(st, r));
        if (new Blob([payload]).size > MAX_PAYLOAD) { console.warn('Cloud: zu groß', key); skipped++; continue; }
      }
      jobs.push({ st, id: r.id, key, at: r.updatedAt || 1, payload, deleted: !!r.deleted });
    }
    for (const k of DB.SYNC_META) {
      const m = await DB.rawGet('meta', k);
      // ohne updatedAt (z. B. nach sync_v1 roh geschrieben) wie die Stores mit 1 = ältester Stand hochladen
      const mAt = m && typeof m.updatedAt === 'number' && m.updatedAt > 0 ? m.updatedAt : 1;
      if (!m || S.pushed['settings/' + k] === mAt) continue;
      jobs.push({ st: 'settings', id: k, key: 'settings/' + k, at: mAt, payload: JSON.stringify(m.v === undefined ? null : m.v), deleted: false });
    }
    // Pakete: höchstens 400 Dokumente und ~8 MB (Firestore-Grenze je Anfrage 10 MiB)
    const parts = []; let cur = [], bytes = 0;
    for (const j of jobs) {
      const n = (j.payload ? j.payload.length * 3 : 0) + 200;
      if (cur.length && (cur.length >= 400 || bytes + n > 8000000)) { parts.push(cur); cur = []; bytes = 0; }
      cur.push(j); bytes += n;
    }
    if (cur.length) parts.push(cur);
    for (const part of parts) {
      const b = f.F.writeBatch(f.db);
      part.forEach(j => b.set(f.F.doc(f.db, 'users', uid, j.st, j.id), {
        payload: j.payload, schemaVersion: SCHEMA, clientUpdatedAt: j.at,
        serverUpdatedAt: f.F.serverTimestamp(), deleted: j.deleted
      }));
      await b.commit();
      part.forEach(j => { S.pushed[j.key] = j.at; });
      await saveState();
    }
    S.skipped = skipped;
    return jobs.length;
  }
  async function syncNow(first) {
    if (!S.cloud) return;
    if (busy) return busy;
    if (!navigator.onLine) { setStatus('Offline – Abgleich folgt, sobald Netz da ist'); return; }
    busy = (async () => {
      try {
        setStatus('Abgleich läuft …');
        const f = await fb(); const u = user();
        if (!u) { setStatus('Bitte neu anmelden: Schalter aus- und wieder einschalten'); return; }
        if (S.uid && S.uid !== u.uid) { S.pushed = {}; S.lastPull = {}; S.backupUid = ''; S.lbTracks = []; S.boardPurge = 0; S.leaderboard = false; newOwner(); }   // anderes Konto: alles neu (die Zustimmung zur Liste galt dem bisherigen)
        S.uid = u.uid;
        // vor dem ersten Abgleich (je Konto) eine vollständige lokale Sicherung anlegen
        // (nur einmal je Konto, auch wenn der erste Abgleich danach scheitert und wiederholt wird)
        if (S.firstSyncUid !== u.uid && S.backupUid !== u.uid && typeof autoBackup === 'function') {
          const ok = await autoBackup('vor-erstem-abgleich');
          if (!ok) { setStatus('Lokale Sicherung vor dem ersten Abgleich fehlgeschlagen – Abgleich nicht gestartet. Bitte Speicherplatz prüfen.'); return; }
          S.backupUid = u.uid; await saveState();
        }
        if (typeof autosave === 'function') { try { await autosave(); } catch (e) {} }   // offene Eingaben zuerst sichern
        const got = await pull(f, u.uid);
        let merged = [];
        if (got.n && typeof afterCloudPull === 'function') merged = await afterCloudPull();
        await push(f, u.uid, got.hold);
        S.firstSyncUid = u.uid; S.lastSync = Date.now(); await saveState();
        setStatus('');
        if (got.conflicts.length) {
          infoSheet('Beide Fassungen behalten', got.conflicts.slice(0, 8).map(c => (LABEL[c.st] || c.st) + ': ' + String(c.name).slice(0, 60)),
            'Diese Einträge wurden hier und auf einem anderen Gerät geändert. Deine Fassung bleibt; die andere steht als Kopie mit „(Konflikt …)“ daneben. Lösche die Fassung, die du nicht brauchst.');
        } else if (first) toast(got.n ? 'Abgleich fertig: ' + got.n + ' Einträge aus der Cloud übernommen' : 'Abgleich fertig – deine Daten sind gesichert');
        else if (merged && merged.length && typeof toastMerged === 'function') toastMerged(merged);
        if (got.trashed) toast(got.trashed + ' auf einem anderen Gerät gelöschte Einträge liegen im Papierkorb');
      } catch (e) {
        console.warn('Cloud-Abgleich', e);
        setStatus(errText(e));
      } finally { busy = null; render(); }
    })();
    return busy;
  }
  function schedule() {
    if (!S.cloud) return;
    clearTimeout(timer);
    timer = setTimeout(() => syncNow(false), SYNC_DELAY);
  }

  /* ---------- Setups für Auswertungen teilen ----------
     Eigenes Einverständnis, unabhängig von der Sicherung. pool ist für die App nicht lesbar (firestore.rules),
     darum führt das Konto unter users/{uid}/shared ein Verzeichnis (Zufalls-ID → Session). Eintrag und
     Verzeichnis werden immer im selben Paket geschrieben bzw. gelöscht.
     Welche Sessions: alle, wenn „auch bisherige“ gewählt ist; sonst seit dem Einschalten angelegte und
     solche, deren teilbare Werte sich seitdem geändert haben (S.shareSkip = Stand davor). Umhängen auf eine
     andere Strecken-ID, Import oder Migration zählen damit nicht als Änderung. */
  /* Höchstens 3 Jahre (Steffen, 22.12.2026). Ein Tag weniger als die Regeln erlauben (1095), falls die Geräteuhr
     vorgeht. Der Ablauf gilt ab dem ersten Teilen und wird durch Änderungen nicht verlängert. Danach löscht die App
     den Eintrag; das Verzeichnis bleibt als Merker, sonst würde dieselbe Session neu geteilt. Einträge von Nutzern,
     die die App nicht mehr öffnen, löscht tools/pool-export.js (Firestore-TTL gibt es nur mit Abrechnung). */
  const SHARE_KEEP = 1094 * 86400000;
  const SHARE_BATCH = 4;             // klein: Grenze von 20 Dokumentzugriffen der Regeln je Paket (3 je Eintrag mit Verzeichnis)
  let sharing = null, purging = null, preparing = null, shareTimer = 0;
  let shareRun = 0;                  // Laufnummer: ein überholter Einschaltversuch darf den Zustand nicht mehr setzen
  const rnd = bytes => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), b => b.toString(16).padStart(2, '0')).join('');
  const poolRef = (f, id, rid) => f.F.doc(f.db, 'pool', id, 'sessions', rid);
  const fresh = (f, q) => (f.F.getDocsFromServer || f.F.getDocs)(q);      // nie aus dem Zwischenspeicher: sonst bliebe etwas liegen
  const freshDoc = (f, r) => (f.F.getDocFromServer || f.F.getDoc)(r).then(d => (d.exists() ? d.data() : {}));
  const SHARE_ID = /^[a-f0-9]{32}$/;
  // Rohwerte, nicht die umgewandelten: eine neue Motorbezeichnung in einem Update macht alte Sessions nicht „geändert“
  const bodyHash = s => hash(PoolData.raw(s));
  // Teilt dieses Konto schon von einem anderen Gerät (oder von vor einer Neuinstallation)?
  async function checkElsewhere(f, u) {
    const x = await freshDoc(f, f.F.doc(f.db, 'users', u.uid));
    S.shareElse = !S.share && !!(x.consent && x.consent.share === true); await saveState(); render();
  }
  function prepareShare(past) {
    const p = preparing = prepareShareNow(past, ++shareRun, purging).finally(() => { if (preparing === p) preparing = null; });
    return p;
  }
  async function prepareShareNow(past, run, before) {
    const f = await fb(), u = user();
    if (before) await before;
    const skip = {}, ud = f.F.doc(f.db, 'users', u.uid);
    if (!past) for (const s of await DB.all('sessions')) skip[s.id] = bodyHash(s);
    // Kennung und Zustimmung in einer Transaktion: teilt ein anderes Gerät dieses Kontos schon, gilt dessen
    // Kennung weiter. Zwei Geräte gleichzeitig können sich so keine Kennung überschreiben (auch firestore.rules).
    const id = await f.F.runTransaction(f.db, async tx => {
      const d = await tx.get(ud), x = d.exists() ? d.data() : {}, same = SHARE_ID.test(x.shareId || '');
      const data = consentData(f, { kind: 'share', on: true }, x);
      data.shareId = same ? x.shareId : rnd(16);
      data.consent.sharePast = past || (same && !!x.consent && x.consent.share === true && x.consent.sharePast === true);   // gilt fürs Konto, nicht nur für dieses Gerät
      tx.set(ud, data, { merge: true });
      return data.shareId;
    });
    if (run !== shareRun) {                                      // zu spät angekommen oder inzwischen ausgeschaltet: zurücknehmen
      await markPurge(); setTimeout(resumePurge, 0);
      throw errWith('timeout', 'Der Server antwortet gerade nicht.');
    }
    Object.assign(S, shareOff(), { shareId: id, sharePast: past, shareSince: Date.now(), shareSkip: skip, sharePurge: false, shareElse: false });
  }
  function mayShare(s) {
    if (S.sharePast || S.shared[s.id]) return true;
    if (typeof s.createdAt === 'number' && s.createdAt >= S.shareSince) return true;
    if (S.shareSkip[s.id] === undefined) { S.shareSkip[s.id] = bodyHash(s); return false; }   // später importiert, aber alt
    return S.shareSkip[s.id] !== bodyHash(s);
  }
  // Nach einem Backup-Import (app.js): importierte Stände zählen nicht als Änderung durch den Nutzer
  async function imported(ids) {
    if (!S.share || S.sharePast) return;
    for (const id of ids) { const s = typeof id === 'string' && !S.shared[id] && await DB.get('sessions', id); if (s) S.shareSkip[id] = bodyHash(s); }
    await saveState();
  }
  function shareNow() {
    if (!S.share || S.sharePurge || !navigator.onLine) return Promise.resolve();
    if (sharing) return sharing;
    sharing = (async () => {
      try {
        const f = await fb(), u = user(); if (!u || u.uid !== S.uid) { S.shareErr = 'Du bist nicht mehr angemeldet, es wird nichts geteilt. Schalte aus und wieder ein.'; return; }
        const x = await freshDoc(f, f.F.doc(f.db, 'users', u.uid));
        if (!x.consent || x.consent.share !== true || x.shareId !== S.shareId) {
          // Auf einem anderen Gerät ausgeschaltet: hier auch aus. Das Löschen dort kann abgebrochen sein, darum
          // hier zu Ende bringen. Teilt das Konto inzwischen unter neuer Kennung, bleibt diese unberührt.
          const again = !!x.consent && x.consent.share === true;
          Object.assign(S, shareOff(), { sharePurge: !again, shareElse: again }); await saveState();
          if (!again) resumePurge();
          setStatus('Setups teilen wurde auf einem anderen Gerät geändert und ist hier jetzt aus.'); return;
        }
        const tracks = {}; (await DB.all('tracks')).forEach(t => { tracks[t.id] = t; });
        const all = (await DB.all('sessions')).filter(s => ID_OK.test(s.id));
        // Verzeichnis holen, wenn hier eine Session unbekannt ist (zweites Gerät, Neuinstallation): keine doppelten Einträge
        const jobs = [], neu = all.filter(s => !S.shared[s.id] && mayShare(s) && PoolData.entry(s, tracks[s.trackId]));
        const learn = q => {
          const d = q.data(), sid = d.s, x = d.x && d.x.toMillis ? d.x.toMillis() : 0, old = S.shared[sid]; if (typeof sid !== 'string' || (old && old.rid === q.id)) return;
          if (!old) { S.shared[sid] = { rid: q.id, h: '', x }; return; }
          // zwei Geräte haben dieselbe Session gleichzeitig geteilt: ein Eintrag bleibt (auf allen Geräten derselbe)
          const keep = old.rid < q.id ? old.rid : q.id;
          jobs.push({ rid: keep === old.rid ? q.id : old.rid }); if (keep !== old.rid) S.shared[sid] = { rid: keep, h: '', x };
        };
        const dir = colRef(f, u.uid, 'shared');
        if (!S.shareIndexed || neu.length > 10) { (await fresh(f, dir)).docs.forEach(learn); S.shareIndexed = true; }
        else for (const s of neu) (await fresh(f, f.F.query(dir, f.F.where('s', '==', s.id)))).docs.forEach(learn);   // einzelne neue: nicht das ganze Verzeichnis lesen
        for (const s of all) {
          const e = mayShare(s) ? PoolData.entry(s, tracks[s.trackId]) : null, old = S.shared[s.id];
          if (old && old.x && old.x <= Date.now()) continue;                // abgelaufen: siehe unten, nie neu teilen
          if (e) { const h = hash(JSON.stringify(e)); if (!old || old.h !== h || !old.x) jobs.push({ sid: s.id, rid: old ? old.rid : rnd(10), h, e, x: (old && old.x) || Date.now() + SHARE_KEEP }); }
          else if (old) jobs.push({ sid: s.id, rid: old.rid });           // nicht mehr teilbar (z. B. eigene Strecke, Runden gelöscht)
        }
        // gelöschte Sessions: Eintrag mit löschen. Nur mit Löschmarke – was dieses Gerät nicht kennt, bleibt
        for (const sid of Object.keys(S.shared)) { const r = await DB.rawGet('sessions', sid); if (r && r.deleted) jobs.push({ sid, rid: S.shared[sid].rid }); }
        for (const sid of Object.keys(S.shared)) { const o = S.shared[sid]; if (o.x && o.x <= Date.now() && !o.gone && !jobs.some(j => j.rid === o.rid)) jobs.push({ sid, rid: o.rid, old: true }); }
        for (let i = 0; i < jobs.length; i += SHARE_BATCH) {
          if (!S.share) return;                                             // inzwischen ausgeschaltet
          const part = jobs.slice(i, i + SHARE_BATCH), b = f.F.writeBatch(f.db);
          part.forEach(j => {
            const ix = f.F.doc(f.db, 'users', u.uid, 'shared', j.rid), pr = poolRef(f, S.shareId, j.rid);
            if (j.e) { const x = f.F.Timestamp.fromMillis(j.x); b.set(ix, { s: j.sid, x }); b.set(pr, Object.assign({ expireAt: x }, j.e)); } else if (j.old) b.delete(pr); else { b.delete(pr); b.delete(ix); }
          });
          await b.commit();
          part.forEach(j => { if (j.e) S.shared[j.sid] = { rid: j.rid, h: j.h, x: j.x }; else if (j.old) S.shared[j.sid].gone = true; else if (j.sid) delete S.shared[j.sid]; });
          S.sharedAt = Date.now(); await saveState();
        }
        S.shareErr = ''; await saveState();
      } catch (e) {                                                         // nächster Anlauf bei der nächsten Änderung/beim Start
        console.warn('Teilen', e); S.shareErr = /permission-denied/.test((e && e.code) || '') ? 'Der Server hat die Daten abgelehnt.' : 'Es ließ sich gerade nichts übertragen.';
        S.shareErr += ' Neuer Versuch bei der nächsten Änderung oder beim nächsten Start.';
      }
      finally { sharing = null; render(); }
    })();
    return sharing;
  }
  // alle geteilten Einträge des Kontos löschen (auch die anderer Geräte)
  async function purgeShare(f, u) {
    const ud = f.F.doc(f.db, 'users', u.uid), x = await freshDoc(f, ud);
    let id = SHARE_ID.test(x.shareId || '') ? x.shareId : '';
    // Zustimmung zuerst zurücknehmen: ab dann lehnen die Regeln neue Einträge ab, auch von anderen Geräten
    if (x.consent && x.consent.share === true) await f.F.setDoc(ud, { consent: { share: false, shareOffAt: f.F.serverTimestamp() } }, { merge: true });
    const list = (await fresh(f, colRef(f, u.uid, 'shared'))).docs;
    if (!list.length) return { id, lost: 0 };
    if (!id && SHARE_ID.test(S.shareId || '')) {                 // fehlt im Konto, ist hier aber noch bekannt: zurückschreiben
      await f.F.setDoc(ud, { shareId: S.shareId }, { merge: true }); id = S.shareId;
    }
    const lost = id ? 0 : list.length;                           // ohne Kennung nicht mehr auffindbar: nicht endlos blockieren, aber sagen
    for (let i = 0; i < list.length; i += SHARE_BATCH) {
      const b = f.F.writeBatch(f.db);
      list.slice(i, i + SHARE_BATCH).forEach(q => { if (id) b.delete(poolRef(f, id, q.id)); b.delete(f.F.doc(f.db, 'users', u.uid, 'shared', q.id)); });
      await b.commit();
    }
    return { id, lost };
  }
  async function markPurge() { S.share = false; S.sharePurge = true; await saveState(); }   // ab hier wird nichts mehr geteilt, auch wenn das Löschen abbricht
  function stopShare() {
    if (purging) return purging;
    const prep = preparing; shareRun++;
    purging = (async () => {
      try {
        await markPurge();
        if (prep) await prep.catch(() => {});                    // laufendes Einschalten könnte die Zustimmung erst danach setzen
        if (sharing) await sharing;
        const f = await fb(), u = user(); if (!u || (S.uid && u.uid !== S.uid)) throw errWith('requires-recent-login', 'Bitte erneut anmelden.');
        const { id, lost } = await purgeShare(f, u), ud = f.F.doc(f.db, 'users', u.uid);
        // Kennung entfernen (nächstes Einschalten: neue), außer ein anderes Gerät hat inzwischen wieder eingeschaltet
        const again = await f.F.runTransaction(f.db, async tx => {
          const d = await tx.get(ud), x = d.exists() ? d.data() : {};
          if (x.consent && x.consent.share === true) return true;
          if (x.shareId && x.shareId === id) tx.set(ud, { shareId: f.F.deleteField() }, { merge: true });
          return false;
        });
        Object.assign(S, shareOff(), { sharePurge: false, shareElse: again }); await saveState();
        return lost;
      } finally { purging = null; render(); }
    })();
    return purging;
  }
  // Vom Nutzer ausgelöst: bei Bedarf neu anmelden, nicht endlos warten, den echten Grund nennen. true = alles gelöscht
  async function stopShareUi() {
    try {
      await markPurge(); setStatus('Geteilte Setups werden gelöscht …');
      if (!(await ownUser())) { setStatus(''); toast('Vom bisherigen Konto getrennt'); return true; }
      const run = stopShare();
      run.then(() => { if (/noch nicht alle gelöscht/.test(status)) setStatus(''); }, () => {});      // erst nach der Frist fertig geworden
      const lost = await within(run, NET_WAIT());
      setStatus(''); toast(lost ? lost + ' geteilte Einträge ließen sich nicht mehr zuordnen. Bitte melde dich über „Feedback“.' : 'Geteilte Einträge gelöscht'); return true;
    } catch (e) { console.warn('Teilen', e); setStatus('Geteilte Setups sind noch nicht alle gelöscht. ' + errText(e)); return false; }
  }
  // angefangenes Löschen zu Ende bringen (Start, Netz wieder da); ohne Anmeldung nichts tun, das zeigt render()
  function resumePurge() {
    const done = () => { if (/noch nicht alle gelöscht/.test(status)) setStatus(''); };
    if (S.sharePurge && navigator.onLine) stopShare().then(done).catch(e => console.warn('Teilen', e));
    if (S.boardPurge && navigator.onLine) purgeBoard().then(done).catch(e => console.warn('Bestenliste', e));
  }
  function scheduleShare() {
    if (!S.share) return;
    clearTimeout(shareTimer);
    shareTimer = setTimeout(shareNow, SYNC_DELAY);
  }

  /* ---------- Bestenliste ---------- */
  const slug = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  const keyName = n => (typeof trackKey === 'function' ? trackKey(n) : String(n || '').toLowerCase().trim());
  function refFor(name) {
    const k = keyName(name);
    for (const n of Object.keys(REF_TIMES)) if (keyName(n) === k) return REF_TIMES[n];
    return null;
  }
  /* Bestenliste je Strecke UND Streckenform: ein anderes Layout ergibt eine andere Liste. Seit 24.12.2026 zählen dabei weder
     der selbst gesetzte Start/Ziel-Punkt noch eine selbst aufgezeichnete Linie derselben Strecke: Wer Walldorf per GPS
     nachgezeichnet hatte, stand sonst allein in einer eigenen Liste. Fährt jemand die Form des mitgelieferten Layouts,
     gilt dessen Schlüssel (derselbe wie bis 2.18.1), sonst der seiner eigenen Linie. Gefahren wird weiter auf der eigenen
     Linie; wie umgerechnet wird, steht bei convert. */
  function boardKey(t, lay) {
    const key = l => slug(keyName(t.name)) + '-' + hash(Math.round(l.L) + '/' + Math.round(l.pts[0].x / 5) + ',' + Math.round(l.pts[0].y / 5));
    if (!window.Spiel) return key(lay);
    const std = stdFor(t, lay);
    if (std) return key(std.lay);
    return key((t.sectors || []).length ? baseLay(t.img) || lay : lay);
  }
  const baseLay = img => Spiel.layoutFor({ img, sectors: [] });   // ohne selbst gesetzten Start/Ziel-Punkt
  /* Mitgeliefertes Layout, dessen Form diese Strecke hat, sonst null. own = selbst aufgezeichnete Linie.
     Der Vergleich ist teuer, darum je gelesenem Layout gemerkt (er läuft sonst an jeder Ziellinie). */
  const stdSeen = new WeakMap();
  function stdFor(t, lay) {
    if (!window.Spiel || typeof LAYOUTS !== 'object') return null;
    const c = stdSeen.get(lay); if (c && c.name === t.name && c.img === t.img) return c.std;
    const nm = Object.keys(LAYOUTS).find(n => keyName(n) === keyName(t.name)), l = nm ? baseLay(LAYOUTS[nm]) : null;
    const own = !!l && t.img !== LAYOUTS[nm], std = l && (!own || sameShape(lay, l)) ? { lay: l, own } : null;
    stdSeen.set(lay, { name: t.name, img: t.img, std });
    return std;
  }
  /* Gleiche Streckenform? Länge auf 5 % gleich und die Linien liegen (Schwerpunkte übereinander, Norden oben) im Mittel
     höchstens 4 m, nirgends mehr als 15 m auseinander – das ist die übliche GPS-Ungenauigkeit. Andere Streckenvarianten
     (Abkürzung, zusätzliche Schleife) fallen durch. Geprüft in beide Richtungen. */
  function sameShape(a, b) {
    if (Math.abs(a.L - b.L) > 0.05 * b.L) return false;
    const mid = l => { const n = l.pts.length; return { x: l.pts.reduce((s, p) => s + p.x, 0) / n, y: l.pts.reduce((s, p) => s + p.y, 0) / n }; };
    const ma = mid(a), mb = mid(b);
    const fits = (p, mp, q, mq) => {
      let sum = 0, max = 0;
      p.pts.forEach(v => { const d = Spiel.project(q.pts, { x: v.x - mp.x + mq.x, y: v.y - mp.y + mq.y }, -1).d; sum += d; if (d > max) max = d; });
      return sum / p.pts.length <= 4 && max <= 15;
    };
    return fits(a, ma, b, mb) && fits(b, mb, a, ma);
  }

  /* Rundenzeit-Rechnung auf der Mittellinie (vereinfachte Fahrdynamik):
     Kurvengeschwindigkeit aus dem Radius über 16 m Sehne (grob die Ideallinie auf breiter Fahrbahn),
     dann vorwärts beschleunigen / rückwärts bremsen. */
  function radii(pts) {
    const n = pts.length, k = 8, out = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = pts[(i - k + n) % n], b = pts[i], c = pts[(i + k) % n];
      const ab = Math.hypot(b.x - a.x, b.y - a.y), bc = Math.hypot(c.x - b.x, c.y - b.y), ca = Math.hypot(a.x - c.x, a.y - c.y);
      const cross = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
      out[i] = cross < 1e-6 ? 1e6 : (ab * bc * ca) / (2 * cross);
    }
    return out;
  }
  function lapSim(lay, p) {
    const pts = lay.pts, n = pts.length, ds = lay.L / n, r = radii(pts);
    const lim = r.map(x => Math.max(2, Math.min(p.vmax, p.corner(x))));
    const v = lim.slice();
    for (let pass = 0; pass < 2; pass++) for (let j = 0; j < n; j++) {        // vorwärts (2 Runden: geschlossene Linie)
      const i = j, nx = (j + 1) % n;
      const a = p.acc(v[i]);
      v[nx] = Math.min(lim[nx], Math.sqrt(v[i] * v[i] + 2 * a * ds));
    }
    for (let pass = 0; pass < 2; pass++) for (let j = n - 1; j >= 0; j--) {   // rückwärts: bremsen
      const nx = (j + 1) % n;
      v[j] = Math.min(v[j], Math.sqrt(v[nx] * v[nx] + 2 * p.brake * ds));
    }
    let t = 0; for (let i = 0; i < n; i++) t += ds / ((v[i] + v[(i + 1) % n]) / 2);
    return t;
  }
  // Spielphysik wie in spiel.js (Höchsttempo je Strecke aus Spiel.vmaxOf, ACC 9, BRAKE 16, Wenderadius 5 + 0,32·v)
  function gameParams(lay) {
    const vm = window.Spiel && Spiel.vmaxOf ? Spiel.vmaxOf(lay) : 26;
    return { vmax: vm, brake: 16, acc: v => 9 * Math.max(0, 1 - v / vm), corner: r => (r - 5) / 0.32 };
  }
  // echtes Kart (Faustformel Steffen: ~115 km/h Spitze; Querbeschleunigung ~2,5 g, Bremsen ~1,5 g, Annahme)
  const KART = { vmax: 32, brake: 14.7, acc: v => 7 * Math.max(0, 1 - v / 33), corner: r => Math.sqrt(24.5 * r) };
  // Korrekturfaktor der Schätzung: Median Referenz/Rechnung über die 48 Strecken mit Wert = 0,98
  // (Streuung 0,91–1,11; gerechnet am 21.12.2026, siehe docs/cloud/FIREBASE-Datenmodell.md)
  const REAL_CAL = 0.98;
  function refInfo(t, lay) {
    const ref = refFor(t.name); if (ref) return { ref, src: 'liste' };
    // geschätzte Referenz: in einer gemeinsamen Liste für alle dieselbe, auch bei selbst aufgezeichneter Linie
    const std = stdFor(t, lay); if (std && std.own) lay = std.lay;
    return { ref: lapSim(lay, KART) * REAL_CAL, src: 'schätzung' };
  }
  /* Spielzeit → Zeit auf echtem Niveau. GPS-Zacken einer selbst aufgezeichneten Linie verlängern die gerechnete ideale
     Runde, der Faktor würde kleiner und die Zeit geschönt. Darum gilt dort die kürzere ideale Runde aus eigener und
     mitgelieferter Linie: Der Faktor ist nie kleiner als auf der Standardstrecke. */
  function convert(t, lay, lapS, secs) {
    const ri = refInfo(t, lay), std = stdFor(t, lay);
    let ideal = lapSim(lay, gameParams(lay));
    if (std && std.own) ideal = Math.min(ideal, lapSim(std.lay, gameParams(std.lay)));
    const f = ri.ref / ideal;
    return { ms: Math.round(lapS * f * 1000), secMs: (secs || []).map(s => Math.round(s * f * 1000)), ref: ri.ref, src: ri.src, factor: f };
  }
  // Alle Strecken mit eigenem Eintrag: hier gemerkte und die im Konto vermerkten (andere Geräte, Neuinstallation)
  function boardKeys(x) {
    return [...new Set((S.lbTracks || []).concat(Array.isArray(x.lbTracks) ? x.lbTracks : []))].filter(k => typeof k === 'string' && k && k.indexOf('/') < 0);
  }
  /* S.boardPurge: Einträge müssen noch weg, übersteht Neustart und fehlendes Netz. 1 = Nutzer hat ausgeschaltet,
     2 = neuer Zustimmungstext (dann nicht löschen, wenn ein anderes Gerät dem neuen Text schon zugestimmt hat). */
  let boardBusy = null;
  function purgeBoard() {
    if (boardBusy) return boardBusy;
    boardBusy = (async () => {
      try {
        const f = await fb(), u = user(); if (!u || (S.uid && u.uid !== S.uid)) throw errWith('requires-recent-login', 'Bitte erneut anmelden.');
        const ud = f.F.doc(f.db, 'users', u.uid), x = await freshDoc(f, ud), c = x.consent || {};
        if (!(S.boardPurge === 2 && c.leaderboard === true && (c.version || 0) >= CONSENT_VERSION)) {
          // Zustimmung zuerst zurücknehmen: ab dann lehnen die Regeln neue Einträge ab, auch von anderen Geräten
          if (c.leaderboard === true) await f.F.setDoc(ud, { consent: { leaderboard: false, leaderboardOffAt: f.F.serverTimestamp() } }, { merge: true });
          for (const k of boardKeys(await freshDoc(f, ud))) await f.F.deleteDoc(f.F.doc(f.db, 'leaderboard', k, 'entries', u.uid));
          // Vermerk erst jetzt leeren, und nur, wenn kein anderes Gerät inzwischen wieder eingeschaltet hat
          await f.F.runTransaction(f.db, async tx => {
            const d = await tx.get(ud), y = d.exists() ? d.data() : null;
            if (y && Array.isArray(y.lbTracks) && y.lbTracks.length && !(y.consent && y.consent.leaderboard === true)) tx.set(ud, { lbTracks: [] }, { merge: true });
          });
        }
        S.lbTracks = []; S.boardPurge = 0; Object.keys(lbCache).forEach(k => delete lbCache[k]); await saveState();
      } finally { boardBusy = null; render(); }
    })();
    return boardBusy;
  }
  // Vom Nutzer ausgelöst (Ausschalten, Abmelden). true = alles gelöscht
  async function stopBoardUi() {
    S.leaderboard = false; boardSince(false);
    if (!user() && !S.uid && !(S.lbTracks || []).length) { S.boardPurge = 0; await saveState(); return true; }   // nie angemeldet
    try {
      S.boardPurge = 1; await saveState(); setStatus('Bestenlisten-Einträge werden gelöscht …');
      if (!(await ownUser())) { setStatus(''); toast('Vom bisherigen Konto getrennt'); return true; }
      const run = purgeBoard();
      run.then(() => { if (/noch nicht alle gelöscht/.test(status)) setStatus(''); }, () => {});
      await within(run, NET_WAIT()); setStatus(''); return true;
    } catch (e) { console.warn('Bestenliste', e); setStatus('Bestenlisten-Einträge sind noch nicht alle gelöscht. ' + errText(e)); return false; }
  }
  /* Online zählen nur Runden ab dem Einschalten (Entscheidung Steffen, 24.12.2026).
     S.lbSince = Zeitpunkt des Einschaltens auf diesem Gerät, 0 = aus. S.lbWait = je Liste die beste Runde seitdem, die
     noch nicht (sicher) online ist: { ms, sec, drv, since }, Zeiten schon umgerechnet. Hochgeladen wird nur von dort,
     nie aus den gespeicherten Bestzeiten in spiel.js: Die können älter sein, aus einem Backup stammen oder von einem
     anderen Konto. Aus- und Einschalten, Abmelden, Kontowechsel und Konto löschen leeren beides. since bindet jede Runde
     an ihr Einschalten, verglichen wird nur auf gleich – eine verstellte Uhr schadet nicht.
     Schaltet ein anderes Gerät desselben Kontos die Liste aus, gilt das auch hier: S.lbOff = letztes Ausschalten im Konto
     (Serverzeit) beim Einschalten, sendWait vergleicht vor jedem Hochladen. */
  const OFF_ELSE = 'Die Online-Bestenliste ist in deinem Konto ausgeschaltet, zum Beispiel über ein anderes Gerät. Hier ist sie jetzt auch aus. Einschalten kannst du sie in den Einstellungen.';
  const offAt = c => { const x = c && c.leaderboardOffAt; return x ? (x.toMillis ? x.toMillis() : +x || 0) : 0; };
  let turning = false;    // Einschalten läuft, die Zustimmung ist vielleicht noch nicht im Konto
  const ONLY_NEW = 'Es zählen nur Runden ab dem Einschalten.';
  function boardSince(on) { S.lbSince = on ? Date.now() : 0; S.lbWait = {}; delete S.lbOff; delete S.lbOwed; delete S.lateFrom; }   // die letzten beiden: Merker bis 2.18.3
  function newOwner() { S.nickname = ''; boardSince(false); }                    // Spitzname und Runden gehörten dem vorigen Konto
  const sameDrv = (a, b) => String(a || '').trim().toLocaleLowerCase('de') === String(b || '').trim().toLocaleLowerCase('de');
  function waiting(key, counts) {
    const w = S.leaderboard && S.lbSince ? (S.lbWait || {})[key] : null;
    return w && w.since === S.lbSince && (!counts || counts(w.drv)) ? w : null;
  }
  async function settle(key, w) { if (S.lbWait && S.lbWait[key] === w) { delete S.lbWait[key]; await saveState(); } }
  // Spielzeiten eines Fahrers gelöscht (spiel.js): auch seine wartende Runde, auf einer Strecke oder auf allen
  async function forgetLaps(drv, t, lay) {
    const only = t && lay ? boardKey(t, lay) : '', l = S.lbWait || {};
    const gone = Object.keys(l).filter(k => (!only || k === only) && sameDrv(l[k].drv, drv));
    if (gone.length) { gone.forEach(k => delete l[k]); await saveState(); }
  }
  /* Nach jeder gültigen Spielrunde (spiel.js): erst merken, dann hochladen, wenn sie besser ist als der eigene Eintrag.
     Rückgabe: Meldung fürs Zielbild dieser Fahrt oder nichts. Bewusst kein gemeinsamer Merker: Bei langsamem Netz
     kommt sie erst nach dem Ziel und stand sonst beim nächsten Fahrer. */
  async function gameLap(t, lay, lapS, secs, drv, counts) {
    if (!S.leaderboard || !S.lbSince || !t || !lay) return;
    const key = boardKey(t, lay), c = convert(t, lay, lapS, secs);
    if (c.ms < c.ref * 1000 * MIN_SHARE) return 'Diese Runde war unplausibel schnell und kommt nicht in die Online-Bestenliste.';
    if (c.ms <= 10000 || c.ms >= 300000) return 'Die Online-Bestenliste nimmt nur Zeiten zwischen 10 Sekunden und 5 Minuten.';   // wie firestore.rules
    // Es wartet schon eine schnellere: die behalten, außer ihr Fahrer zählt hier nicht mehr
    const old = waiting(key, counts);
    if (!old || c.ms < old.ms) {
      S.lbWait = S.lbWait || {}; S.lbWait[key] = { ms: c.ms, sec: c.secMs.slice(0, 6), drv: String(drv || ''), since: S.lbSince };
      try { await saveState(); } catch (e) { console.warn('Bestenliste', e); }   // Speicher voll: trotzdem hochladen
    }
    if (navigator.onLine) return sendWait(t, key);             // sonst reicht renderBoard nach
  }
  async function sendWait(t, key) {
    const w = waiting(key); if (!w || turning) return;
    const live = () => waiting(key) === w;                      // inzwischen ausgeschaltet, anderes Konto oder schnellere Runde: abbrechen
    try {
      const f = await fb(), u = user(); if (!live() || !u || (S.uid && u.uid !== S.uid) || !NICK_RE.test(S.nickname || '')) return;
      const ref = f.F.doc(f.db, 'leaderboard', key, 'entries', u.uid);
      if (lbCache[key] === undefined) {
        const ex = await f.F.getDoc(ref); if (!live()) return;
        lbCache[key] = ex.exists() ? ex.data().timeMs : Infinity;
      }
      if (w.ms >= lbCache[key]) { await settle(key, w); return; }
      const ud = f.F.doc(f.db, 'users', u.uid), c = (await freshDoc(f, ud)).consent || {}, off = offAt(c);
      if (!live()) return;
      if (c.leaderboard !== true) {                             // auf einem anderen Gerät ausgeschaltet: hier auch, dessen Löschen gilt
        S.leaderboard = false; boardSince(false); S.lbTracks = []; Object.keys(lbCache).forEach(k => delete lbCache[k]); await saveState();
        setStatus(OFF_ELSE); return OFF_ELSE;
      }
      const keep = () => saveState().catch(e => console.warn('Bestenliste', e));   // Speicher voll: trotzdem hochladen
      if (S.lbOff === undefined && off <= S.lbSince) { S.lbOff = off; await keep(); if (!live()) return; }   // vor 2.18.4 eingeschaltet, seit dem Update nicht ausgeschaltet
      // Inzwischen aus- und wieder eingeschaltet: Die Runde kann aus der Zeit dazwischen stammen, es beginnt von vorn
      if (S.lbOff !== off) { boardSince(true); S.lbOff = off; Object.keys(lbCache).forEach(k => delete lbCache[k]); await keep(); return 'Die Online-Bestenliste wurde neu eingeschaltet. Sie zählt ab der nächsten Runde.'; }
      // Strecke und Spitzname im Konto vermerken (die Regeln prüfen beides am Eintrag)
      await f.F.setDoc(ud, { lbTracks: f.F.arrayUnion(key), nickname: S.nickname }, { merge: true });
      if (!live()) return;
      if ((S.lbTracks || []).indexOf(key) < 0) { S.lbTracks = (S.lbTracks || []).concat([key]); await keep(); if (!live()) return; }
      await f.F.setDoc(ref, {
        nickname: S.nickname, timeMs: w.ms, sectorsMs: w.sec,
        track: String(t.name || '').slice(0, 60), createdAt: f.F.serverTimestamp()
      });
      if (S.lbSince !== w.since) return;
      lbCache[key] = Math.min(w.ms, lbCache[key] === undefined ? Infinity : lbCache[key]);
      await settle(key, w);
      return 'Neue Online-Bestzeit: ' + fmt(w.ms);
    } catch (e) { delete lbCache[key]; console.warn('Bestenliste', e); }   // z. B. abgelehnt, weil ein anderes Gerät schneller war: nächstes Mal neu lesen
  }
  const fmt = ms => (typeof fmtLap === 'function' ? String(fmtLap(ms / 1000)) : (ms / 1000).toFixed(3)).replace('.', ',');
  /* Fremden Eintrag melden (Google-Regel für Inhalte anderer Nutzer): öffnet eine vorbereitete Mail an die Kontaktadresse
     der App (app.js, openMail) und blendet den Eintrag auf diesem Gerät aus. Abschicken muss der Nutzer selbst.
     Die Mail nennt nur den gemeldeten Eintrag, nichts über den Meldenden. Gelöscht wird von Hand in der Firebase-Konsole
     (leaderboard/{Liste}/entries). Ausgeblendet wird der Nutzer (Kontokennung) auf allen Strecken; Ausgeblendetes steht nur in meta „lb_hidden“: kein Backup, kein Abgleich. */
  const HIDDEN = 'lb_hidden';
  async function hiddenEntries() {
    const m = await DB.get('meta', HIDDEN);
    return m && Array.isArray(m.v) ? m.v : [];
  }
  async function reportEntry(host, t, lay, counts, key, id, x) {
    const nick = String(x.nickname || '').slice(0, 20) || 'ohne Namen';
    if (!(await askSheet('Eintrag melden?', '„' + nick + '“ mit ' + fmt(x.timeMs) + ' auf ' + t.name + '. Deine Mail-App öffnet sich mit einer fertigen Nachricht an ' + FEEDBACK_MAIL + ', du schickst sie selbst ab. Auf diesem Gerät werden Einträge dieses Nutzers ausgeblendet.', 'Melden'))) return;
    const v = await hiddenEntries();
    if (v.indexOf(id) < 0) await DB.put('meta', { k: HIDDEN, v: v.concat([id]) });
    openMail('KartLab – Eintrag in der Online-Bestenliste melden', [
      'Dieser Eintrag in der Online-Bestenliste soll geprüft werden:', '',
      'Strecke: ' + t.name, 'Spitzname: ' + nick, 'Zeit: ' + fmt(x.timeMs), 'Liste: ' + key, '',
      'Grund (freiwillig):', ''
    ].join('\n'));
    toast('Eintrag ausgeblendet. Bitte schick die Mail noch ab.');
    await renderBoard(host, t, lay, counts);
    const b = host.querySelector('.clback'); if (b) b.focus({ preventScroll: true });   // Fokus nicht verlieren (TalkBack, Tastatur)
  }
  // Bestenliste im Startfeld von „Strecke üben“
  // counts: sagt je Fahrername, ob seine Runden hier online zählen (spiel.js); nur damit wird eine wartende Runde nachgereicht
  async function renderBoard(host, t, lay, counts) {
    if (!host) return;
    host.textContent = ''; host.hidden = true;
    if (!t || !lay) return;
    const head = el('div', 'clbhead');
    const ri = refInfo(t, lay);
    const run = ++boardRun;
    if (!S.leaderboard) return;                // aus: Kinder sehen ein aufgeräumtes Startbild
    host.hidden = false;
    head.appendChild(el('b', null, 'Online-Bestenliste'));
    head.appendChild(el('small', null, 'echtes Niveau · Ref. ' + ri.ref.toFixed(2).replace('.', ',') + ' s' + (ri.src === 'liste' ? '' : ' (geschätzt)')));
    host.appendChild(head);
    const list = el('ol', 'clblist'); host.appendChild(list);
    // Die Liste lädt beim Öffnen: Zeiten, die danach dazukommen, holt „Aktualisieren“ (oder die Rückkehr in die App)
    const addAgain = () => {
      const again = el('button', 'cllink clbre', 'Aktualisieren'); again.type = 'button';
      again.onclick = async () => {
        await renderBoard(host, t, lay, counts);
        const b = host.querySelector('.clbre'); if (b) b.focus({ preventScroll: true });   // Fokus nicht verlieren (TalkBack)
      };
      host.appendChild(again);
    };
    if (!navigator.onLine) {
      host.appendChild(el('div', 'hint', 'Offline – die Bestenliste erscheint, sobald Netz da ist.'));
      if (waiting(boardKey(t, lay), counts)) host.appendChild(el('div', 'hint', 'Deine offline gefahrene Zeit wird dann hochgeladen, wenn sie besser ist als die online.'));
      addAgain(); return;
    }
    const wait = el('div', 'hint', 'Lädt …'); host.appendChild(wait);
    try {
      const f = await fb(), u = user();
      if (!u) { wait.textContent = 'Nicht angemeldet – in den Einstellungen neu einschalten.'; return; }
      const key = boardKey(t, lay);
      // Zeitgrenze: bei schlechtem Netz trotzdem die Liste zeigen
      if (counts && waiting(key, counts)) { try { await within(sendWait(t, key), 8000); } catch (e) { console.warn('Bestenliste', e); } }
      if (run !== boardRun) return;
      if (!S.leaderboard) { wait.textContent = OFF_ELSE; return; }
      const q = f.F.query(f.F.collection(f.db, 'leaderboard', key, 'entries'), f.F.orderBy('timeMs'), f.F.limit(10));
      const snap = await f.F.getDocs(q), hidden = await hiddenEntries();
      if (run !== boardRun) return;            // inzwischen neu aufgerufen
      wait.remove();
      addAgain();
      if (snap.metadata && snap.metadata.fromCache) host.appendChild(el('div', 'hint', 'Server nicht erreicht – letzter bekannter Stand.'));
      if (snap.empty) { if (!(snap.metadata && snap.metadata.fromCache)) lbCache[key] = Infinity; host.appendChild(el('div', 'hint', 'Noch keine Zeiten – fahr die erste! ' + ONLY_NEW)); return; }
      let mine = false; const away = [];
      snap.docs.forEach((d, i) => {
        const x = d.data(); if (typeof x.timeMs !== 'number') return;
        const li = el('li', d.id === u.uid ? 'me' : '');
        li.appendChild(el('span', 'clbpos', String(i + 1)));
        const sending = d.metadata && d.metadata.hasPendingWrites;   // nur hier gespeichert, für andere noch unsichtbar
        li.appendChild(el('span', 'clbnick', String(x.nickname || '').slice(0, 20) + (sending ? ' (wird hochgeladen)' : '')));
        li.appendChild(el('span', 'clbtime', fmt(x.timeMs)));
        if (d.id === u.uid) { mine = true; lbCache[key] = x.timeMs; li.appendChild(el('span', 'clbrep')); }   // Platzhalter: Zeiten bleiben bündig
        else {
          if (hidden.indexOf(d.id) >= 0) { away.push(d.id); return; }   // hier gemeldet: Platznummer der anderen bleibt
          const rep = el('button', 'clbrep', 'Melden'); rep.type = 'button';
          rep.setAttribute('aria-label', 'Eintrag von ' + (x.nickname || 'ohne Namen') + ' melden');
          rep.onclick = () => reportEntry(host, t, lay, counts, key, d.id, x);
          li.appendChild(rep);
        }
        list.appendChild(li);
      });
      if (away.length) {
        const h = el('div', 'hint', (away.length === 1 ? '1 gemeldeter Eintrag' : away.length + ' gemeldete Einträge') + ' ausgeblendet. Mail nicht abgeschickt? Wieder anzeigen und noch einmal melden.');
        h.setAttribute('role', 'status'); host.appendChild(h);
        const back = el('button', 'cllink clback', 'Wieder anzeigen'); back.type = 'button';
        back.onclick = async () => { await DB.put('meta', { k: HIDDEN, v: (await hiddenEntries()).filter(id => away.indexOf(id) < 0) }); renderBoard(host, t, lay, counts); };
        host.appendChild(back);
      }
      // Eigene Zeit steht nicht unter den ersten zehn: nachsehen, ob es eine gibt
      // ganze Liste gelesen: Es gibt keinen eigenen Eintrag. Volle Liste: unten nachsehen, der gemerkte Stand kann veraltet sein
      if (!mine && !(snap.metadata && snap.metadata.fromCache)) lbCache[key] = snap.docs.length < 10 ? Infinity : undefined;
      if (!mine && lbCache[key] === undefined) {
        try {
          const ex = await within(f.F.getDoc(f.F.doc(f.db, 'leaderboard', key, 'entries', u.uid)), 8000);
          if (run !== boardRun) return;
          lbCache[key] = ex.exists() ? ex.data().timeMs : Infinity;
        } catch (e) { console.warn('Bestenliste', e); if (run !== boardRun) return; }
      }
      if (!mine && lbCache[key] !== undefined) host.appendChild(el('div', 'hint', isFinite(lbCache[key]) ? 'Deine Online-Zeit: ' + fmt(lbCache[key]) : 'Du hast hier noch keine Online-Zeit. ' + ONLY_NEW));
    } catch (e) {
      console.warn('Bestenliste', e); if (run !== boardRun) return;
      wait.textContent = 'Bestenliste gerade nicht erreichbar.'; if (!wait.parentNode) host.appendChild(wait);
      if (!host.querySelector('.clbre')) addAgain();
    }
  }

  /* ---------- Konto ---------- */
  async function signOutNow() {
    if (navigator.onLine && user() && !S.share) { try { await within(checkElsewhere(await fb(), user()), NET_WAIT()); } catch (e) {} }
    const lb = S.leaderboard || S.boardPurge || (S.lbTracks || []).length > 0, sh = S.share || S.sharePurge || S.shareElse;
    if (!(await askSheet('Abmelden?', 'Cloud-Sicherung, Online-Bestenliste und Teilen werden ausgeschaltet.' + (sh ? ' Alle geteilten Setups deines Kontos werden aus der Cloud gelöscht, auch die von anderen Geräten.' : '') + (lb ? ' Deine Einträge in der Online-Bestenliste werden gelöscht.' : '') + ' Deine Daten auf diesem Gerät und die Sicherung in der Cloud bleiben erhalten.', 'Abmelden'))) return;
    if (lb) {
      if (!navigator.onLine) { toast('Zum Abmelden brauchst du Netz (deine Bestenlisten-Einträge werden gelöscht)'); return; }
      if (!(await stopBoardUi())) return;                                 // Grund steht in der Statuszeile
    }
    if (sh && (S.share || S.sharePurge || S.shareElse)) {
      if (!navigator.onLine) { toast('Zum Abmelden brauchst du Netz (deine geteilten Setups werden gelöscht)'); return; }
      if (!(await stopShareUi())) return;                                 // Grund steht in der Statuszeile
    }
    const wasCloud = S.cloud;
    S.cloud = false; S.leaderboard = false;
    try {
      if (wasCloud) await writeConsent({ kind: 'cloud', on: false });
    } catch (e) {}
    try {
      const f = await fb(); await f.U.signOut(f.auth);
      // zweite Kopie der Daten im Firestore-Zwischenspeicher entfernen
      if (f.F.terminate && f.F.clearIndexedDbPersistence) { await f.F.terminate(f.db); await f.F.clearIndexedDbPersistence(f.db); FB = null; }
    } catch (e) {}
    // Abgleich-Stand (S.pushed/lastPull/uid) bleibt: meldet sich dasselbe Konto wieder an,
    // gehen auch die inzwischen gemachten Löschungen hoch. Anderes Konto → syncNow setzt zurück.
    S.email = ''; S.lbTracks = []; S.delOpen = false;
    await saveState(); setStatus(''); render(); toast('Abgemeldet');
  }
  async function deleteAccount() {
    if (!(await askSheet('Konto und Cloud-Daten löschen?', 'Alle deine Daten in der Cloud (Sicherung, Bestenlisten-Einträge, geteilte Setups, Zustimmungen) und dein KartLab-Konto werden endgültig gelöscht. Das lässt sich nicht rückgängig machen. Deine Daten auf diesem Gerät bleiben erhalten. Zur Sicherheit meldest du dich gleich noch einmal mit Google an.', 'Endgültig löschen', { danger: true }))) return;
    if (!navigator.onLine) { toast('Zum Löschen brauchst du Netz'); return; }
    setStatus('Konto wird gelöscht …');
    try {
      const f = await fb();
      let u = user();
      // frische Anmeldung ist für das Löschen des Kontos Pflicht
      const tok = await nativeIdToken();
      const cred = f.U.GoogleAuthProvider.credential(tok);
      if (u) await f.U.reauthenticateWithCredential(u, cred); else u = (await f.U.signInWithCredential(f.auth, cred)).user;
      if (S.uid && u.uid !== S.uid) { try { await f.U.signOut(f.auth); } catch (e) {} throw errWith('user-mismatch', 'anderes Konto'); }   // nie ein fremdes Konto löschen
      const step = (p, lang) => within(p, NET_WAIT() * (lang ? 5 : 1));   // ohne Netz wartet Firestore ohne Ende: je Schritt eine Frist, bei vielen Daten eine lange
      // Löschungen aus einem abgebrochenen Versuch können noch warten und stehen dann in keiner Liste mehr: erst wenn sie
      // beim Server sind, dürfen Konto-Dokument und Konto weg (danach lehnen die Regeln sie ab)
      const flush = () => (f.F.waitForPendingWrites ? step(f.F.waitForPendingWrites(f.db), true) : null);
      const ud = await step(f.F.getDoc(f.F.doc(f.db, 'users', u.uid)));
      // Abgleich aus und den laufenden abwarten: sonst lüde er Gelöschtes wieder hoch. Bricht das Löschen ab, bleibt die Sicherung aus (delOpen = Hinweis und Knopf bleiben sichtbar)
      S.cloud = false; S.delOpen = true; S.leaderboard = false; boardSince(false); S.boardPurge = 1; await saveState();
      if (busy) await step(busy, true);
      if (boardBusy) await step(boardBusy.catch(() => {}));
      await step(purgeBoard());
      // Merker zuerst: bricht das Löschen ab, bleibt der Schalter an, und Abmelden oder Neustart räumt auf
      if (S.share || S.shareElse || (ud.exists() && ud.data().shareId)) await markPurge();
      if (sharing) await step(sharing, true);
      await step(purgeShare(f, u), true);                 // vor dem Konto-Dokument: dort steht die Kennung
      for (const st of DB.SYNC_STORES.concat(['settings'])) {
        const snap = await step(fresh(f, colRef(f, u.uid, st)), true);
        for (let i = 0; i < snap.docs.length; i += 400) {
          const b = f.F.writeBatch(f.db);
          const part = snap.docs.slice(i, i + 400);
          part.forEach(d => b.delete(d.ref));
          // Merker vor dem Löschen entfernen: Bricht das Netz weg, liefert Firestore die Löschung evtl. erst nach einem Neustart
          // nach. Blieben die Merker, fehlten diese Daten in einer später wieder eingeschalteten Sicherung.
          part.forEach(d => { delete S.pushed[st + '/' + d.id]; }); await saveState();
          await step(b.commit());
        }
      }
      // Konto-Dokument nur löschen, wenn nicht gerade ein anderes Gerät wieder geteilt oder die Bestenliste eingeschaltet hat (sonst bliebe dessen Eintrag liegen)
      for (let i = 0; ; i++) {
        const me = f.F.doc(f.db, 'users', u.uid);
        await flush();
        if (await step(f.F.runTransaction(f.db, async tx => { const d = await tx.get(me); if (d.exists() && d.data().consent && (d.data().consent.share === true || d.data().consent.leaderboard === true)) return false; tx.delete(me); return true; }))) break;
        if (i > 2) throw new Error('Ein anderes Gerät nutzt gerade Teilen oder Bestenliste.');
        await step(purgeBoard()); await step(purgeShare(f, u), true);
      }
      await f.U.deleteUser(u);
      // Firestore-Zwischenspeicher auf dem Gerät ebenfalls leeren
      try { if (f.F.terminate && f.F.clearIndexedDbPersistence) { await f.F.terminate(f.db); await f.F.clearIndexedDbPersistence(f.db); FB = null; } } catch (e) {}
      S = Object.assign({ cloud: false, leaderboard: false, nickname: '', uid: '', email: '', lastPull: {}, pushed: {}, lbTracks: [], lastSync: 0, consentVersion: 0, sharePurge: false, boardPurge: 0, shareElse: false, sharedAt: 0, shareErr: '' }, shareOff());
      newOwner();                                                // auch danach gilt: alte Runden nicht unter einem neuen Konto
      await saveState(); setStatus(''); render();
      infoSheet('Konto gelöscht', ['Dein KartLab-Konto und alle Cloud-Daten sind gelöscht.', 'Deine Daten auf diesem Gerät sind unverändert da.']);
    } catch (e) {
      console.warn('Konto löschen', e);
      // errText verspricht bei fehlendem Netz „wird nachgeholt“: Das gilt hier nicht, das Konto löscht nur ein neuer Versuch
      const slow = e && e.code === 'timeout', net = e && /network|unavailable|offline/i.test((e.code || '') + (e.message || ''));
      setStatus('Löschen nicht abgeschlossen: ' + (slow || net ? (slow ? 'Der Server antwortet nicht oder das Netz ist sehr langsam.' : 'Keine Verbindung zum Server.') + ' Bitte mit Netz noch einmal auf „Konto und Cloud-Daten löschen“ tippen.' : errText(e) + ' Bitte erneut versuchen.')); render();
    }
  }

  /* ---------- Anzeige in den Einstellungen ---------- */
  function errText(e) {
    const c = (e && e.code) || '', m = (e && e.message) || '';
    if (c === 'timeout') return 'Der Server antwortet gerade nicht. Bitte später noch einmal versuchen.';
    if (/network|unavailable|offline/i.test(c + m)) return 'Keine Verbindung – wird nachgeholt, sobald Netz da ist.';
    if (/permission-denied/.test(c)) return 'Zugriff verweigert – bitte Schalter aus- und wieder einschalten.';
    if (/requires-recent-login/.test(c)) return 'Bitte erneut anmelden.';
    if (/user-mismatch/.test(c)) return 'Bitte mit demselben Google-Konto anmelden, mit dem du KartLab verbunden hast. Gibt es dieses Konto nicht mehr, tippe auf „Abmelden“.';
    if (/invalid-credential|no.?credential|abgebrochen|cancel/i.test(c + m)) return 'Anmeldung abgebrochen.';
    if (/nicht eingerichtet/.test(m)) return m;
    return m ? m.replace(/^Firebase:\s*/, '').slice(0, 160) : 'Unbekannter Fehler.';
  }
  function setStatus(s) { status = s || ''; render(); }
  // Für den Hinweis auf der Startseite: noch nie angemeldet, nichts an, keine offenen Löschungen. Liest nur den lokalen
  // Zustand, lädt kein SDK. S.uid bleibt nach „Abmelden“ stehen: Wer sich bewusst abgemeldet hat, wird nicht wieder gefragt.
  function unused() { return loaded && allowed() && !anyOn() && !S.email && !S.uid && !S.sharePurge && !S.boardPurge; }
  function render() {
    if (typeof renderCloudHint === 'function') renderCloudHint();   // app.js
    const st = document.getElementById('cl_status'); if (!st) return;
    const ver = document.getElementById('x_ver');            // Info: „lokal“ nur, solange nichts online geht
    if (ver) ver.textContent = ver.textContent.replace(/ · .*$/, ' · ' + (S.cloud ? 'mit Cloud-Sicherung' : anyOn() ? 'mit Online-Funktionen' : 'lokal'));
    const u = user();
    const cl = document.getElementById('cl_cloud'), lb = document.getElementById('cl_board');
    cl.checked = !!S.cloud; lb.checked = !!(S.leaderboard || S.boardPurge);
    const bi = document.getElementById('cl_boardinfo');
    if (bi) { bi.textContent = S.boardPurge ? 'Ausgeschaltet, aber deine Einträge sind noch nicht gelöscht. ' + (u ? 'Wird nachgeholt, sobald Netz da ist.' : 'Tippe den Schalter noch einmal an und melde dich an.') : ''; bi.hidden = !S.boardPurge; }
    const sh = document.getElementById('cl_share'); if (sh) sh.checked = !!(S.share || S.sharePurge);   // noch nicht fertig gelöscht: bleibt an, erneut ausschaltbar
    const info = document.getElementById('cl_shareinfo');
    if (info) {
      const n = Object.values(S.shared || {}).filter(o => !o.gone).length, day = S.sharedAt ? new Date(S.sharedAt).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
      info.textContent = S.sharePurge ? 'Ausgeschaltet, aber noch nicht alles gelöscht. ' + (u ? 'Wird nachgeholt, sobald Netz da ist.' : 'Tippe den Schalter noch einmal an und melde dich an.')
        : S.share ? (S.shareErr ? S.shareErr : n ? (n === 1 ? '1 Session geteilt' : n + ' Sessions geteilt') + (day ? ', zuletzt am ' + day : '') + '. Danke!' : 'Noch keine Session geteilt. Die nächste mit Rundenzeiten auf einer Standardstrecke ist dabei.')
        : S.shareElse ? 'Dein Konto teilt schon Setups von einem anderen Gerät. Abmelden löscht auch diese.' : '';
      info.hidden = !info.textContent;
    }
    const none = !anyOn() && !S.sharePurge && !S.boardPurge && !S.delOpen;
    document.getElementById('cl_intro').hidden = !none; document.getElementById('cl_opts').hidden = none;
    let line = '';
    if (status) line = status;
    else if (S.delOpen && !anyOn()) line = 'Das Löschen deines Kontos ist noch nicht abgeschlossen. Bitte erneut versuchen.';
    else if (!anyOn() && !S.email) line = 'Aus. Alles bleibt nur auf diesem Gerät.';
    else if (S.email || u) line = 'Angemeldet als ' + (S.email || (u && u.email) || 'Google-Konto')
      + (S.cloud ? (S.lastSync ? ' · zuletzt abgeglichen ' + new Date(S.lastSync).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ' · noch nicht abgeglichen') : '')
      + (S.cloud && S.skipped ? ' · ' + S.skipped + ' Einträge nicht in der Cloud (zu groß oder alte Kennung), nur auf diesem Gerät – Backup nutzen' : '');
    st.textContent = line;
    document.getElementById('cl_nickrow').hidden = !S.leaderboard;
    const nk = document.getElementById('cl_nick'); if (document.activeElement !== nk) nk.value = S.nickname || '';
    document.getElementById('cl_acct').hidden = !(S.email || S.uid);
    document.getElementById('cl_sync').hidden = !S.cloud;
    trashList().then(l => { const b = document.getElementById('cl_trash'); b.hidden = !l.length; b.textContent = 'Papierkorb (' + l.length + ')'; }).catch(() => {});
  }
  function bind() {
    const cl = document.getElementById('cl_cloud'); if (!cl) return;
    document.getElementById('cl_all').onclick = enableAll;
    cl.onchange = async () => { const on = cl.checked; cl.checked = !!S.cloud; if (on) await enable('cloud'); else await disable('cloud'); };
    const lb = document.getElementById('cl_board');
    lb.onchange = async () => { const on = lb.checked; lb.checked = !!(S.leaderboard || S.boardPurge); if (on) await enable('leaderboard'); else await disable('leaderboard'); };
    const sh = document.getElementById('cl_share');
    sh.onchange = async () => { const on = sh.checked; sh.checked = !!(S.share || S.sharePurge); if (on) await enable('share'); else await disable('share'); };
    document.getElementById('cl_nicksave').onclick = async () => {
      const n = document.getElementById('cl_nick').value.trim();
      if (!NICK_RE.test(n)) { toast('3–20 Zeichen: Buchstaben, Ziffern, Leerzeichen, . - _'); return; }
      S.nickname = n; await saveState();
      try {
        await writeConsent(null);
        // vorhandene eigene Einträge sofort umbenennen (z. B. wenn versehentlich ein echter Name drinstand)
        let miss = 0;
        if (S.leaderboard) {
          const f = await fb(), u = user();
          if (u) for (const k of boardKeys(await freshDoc(f, f.F.doc(f.db, 'users', u.uid)))) {
            try { await f.F.setDoc(f.F.doc(f.db, 'leaderboard', k, 'entries', u.uid), { nickname: n }, { merge: true }); } catch (e) { miss++; }
          }
          Object.keys(lbCache).forEach(k => delete lbCache[k]);
        }
        toast(miss ? 'Spitzname gespeichert – ' + miss + ' ältere Einträge behalten den alten Namen' : 'Spitzname gespeichert');
      } catch (e) { toast('Gespeichert – wird übertragen, sobald Netz da ist'); }
    };
    document.getElementById('cl_sync').onclick = () => syncNow(true);
    document.getElementById('cl_trash').onclick = async () => {
      const l = await trashList(); if (!l.length) { render(); return; }
      const i = await pickSheet('Papierkorb', 'Auf einem anderen Gerät gelöschte Einträge. Antippen stellt wieder her.',
        l.slice(0, 30).map(m => ({ label: (LABEL[m.v.st] || m.v.st) + ': ' + String(m.v.rec.name || m.v.rec.title || m.v.rec.date || m.v.rec.id).slice(0, 50),
          sub: new Date(m.v.at).toLocaleDateString('de-DE') })));
      if (i === null || i === undefined) return;
      await restoreTrash(l[i]);
      if (typeof afterCloudPull === 'function') await afterCloudPull();
      toast('Wiederhergestellt'); render();
    };
    document.getElementById('cl_out').onclick = signOutNow;
    document.getElementById('cl_delacct').onclick = deleteAccount;
    window.addEventListener('online', () => { if (S.cloud) schedule(); scheduleShare(); resumePurge(); render(); });
    window.addEventListener('offline', () => render());
    document.addEventListener('visibilitychange', () => { if (document.hidden && S.cloud && timer) { clearTimeout(timer); syncNow(false); } });
  }

  // Seit 2.18.0 auch in der Store-App (bis 2.17.3 nur in KartLab DEV). Freigegeben heißt nur: Die Karte ist sichtbar.
  // Alles bleibt aus, bis der Nutzer zustimmt. Notbremse für ein Update ohne Cloud: hier false zurückgeben.
  function allowed() { return true; }
  async function newConsent() {
    if (anyOn() && (S.consentVersion || 0) < CONSENT_VERSION) {
      const gone = [];
      if (S.share) { S.sharePurge = true; gone.push('geteilten Setups'); }      // ohne neue Zustimmung auch die Einträge entfernen
      if (S.leaderboard) { S.boardPurge = 2; boardSince(false); gone.push('Bestenlisten-Einträge'); }
      S.cloud = false; S.leaderboard = false; S.share = false; await saveState();
      setStatus('Der Text zu Cloud und Bestenliste hat sich geändert. Bitte schalte wieder ein, was du weiter nutzen möchtest.' + (gone.length ? ' Deine ' + gone.join(' und ') + ' werden bis dahin aus der Cloud entfernt.' : ''));
    } else if (!S.leaderboard && !S.boardPurge && (S.lbTracks || []).length) { S.boardPurge = 2; await saveState(); }   // Rest aus einer früheren Fassung
  }
  async function start() {
    const card = document.getElementById('cl_card');
    const dh = document.getElementById('cl_datahint');   // Satz zur Cloud unter „Daten“
    if (!allowed()) { if (card) card.hidden = true; if (dh) dh.hidden = true; return; }
    if (card) card.hidden = false;
    await loadState();
    bind();
    // neuer Zustimmungstext: erst wieder abgleichen/hochladen, wenn erneut zugestimmt
    await newConsent();
    DB.onChange((st, id) => { if (st !== 'meta' || DB.SYNC_META.indexOf(id) >= 0) schedule(); if (st === 'sessions') scheduleShare(); });
    render();
    if (S.sharePurge || S.boardPurge) setTimeout(resumePurge, 5000);
    if (!anyOn()) return;                      // aus: Firebase wird gar nicht geladen
    if (S.cloud) setTimeout(() => syncNow(false), 3000);   // App-Start nicht bremsen
    if (S.share) setTimeout(shareNow, 6000);
  }

    // für spiel.js (Zielbild) und app.js (Dubletten-Zusammenführung)
  function known(st, id) { return S.pushed[st + '/' + id] !== undefined; }

  window.Cloud = {
    start, syncNow, imported, gameLap, forgetLaps, renderBoard, _newOwner: newOwner, _boardSince: boardSince, known, convert, refFor, lapSim, KART, REF_TIMES, _boardKey: boardKey, _sameShape: sameShape,
    trashList, restoreTrash, loadState, allowed, unused,
    // nur Tests (tests/datenerhalt.html)
    _fb: fb, _newConsent: newConsent, _resume: resumePurge, _enable: enable, _enableAll: enableAll, _disable: disable, _shareNow: shareNow, _stopShare: stopShare, _purgeShare: purgeShare, _signOut: signOutNow, _signIn: signIn, _delAccount: deleteAccount,
    _state: () => S, _strip: strip, _merge: mergeIn, _pull: pull, _push: push,
    _setTestFb: f => { TEST_FB = f; FB = null; }, _setState: o => { S = Object.assign(S, o); }
  };
})();
