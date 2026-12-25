/* spiel.js – „Strecke üben“: kleines Kartspiel für Kinder (seit v2.16.0)
   Draufsicht auf die echte Streckenform: Die Fahrbahn entsteht aus der Mittellinie des
   Layoutbilds (erste <path> im SVG, beginnt an Start/Ziel; Maßstab aus dem 100-m-Balken).
   Drei Runden auf Zeit, Sektorzeiten in den F1-Farben der Stoppuhr, die beste eigene
   Spielrunde fährt halbdurchsichtig als Geist mit.

   Bedienung (seit 2.18.2): eigene Flächen für Gas und Bremse, Loslassen = ausrollen.
   Lenken: Lenkfeld links unten (Daumen, stufenlos) – oder Handy neigen, in jeder Haltung.
   Im Gras wird das Kart langsamer, Wände gibt es nicht.

   Online-Bestenliste (freiwillig, cloud.js): nur die beste Runde je Konto und Strecke, gefahren ab dem Einschalten.
   Daten: lokal im vorhandenen Store „meta“ unter dem Schlüssel
   „spiel|<Strecken-ID>|<Fahrer>“ – kein neuer Store, keine DB-Version, keine Migration.
   Reist im Backup als Feld „spiel“ mit (app.js, fullBackup/doImport → Spiel.importRecords).
   Alle Ausgaben über textContent; importierte Werte werden geprüft, nie ausgeführt.
   Grafik: eigene, schlichte Formen (Canvas 2D), keine Bibliothek, kein Netz. */
(function () {
  const LAPS = 3;
  const FPS = 30;                 // Bildrate begrenzt (Akku)
  const SIM = 1 / 120;            // feste Rechenschrittweite der Fahrphysik
  const HALF = 5;                 // halbe Fahrbahnbreite im Spiel (m) – etwas großzügiger als echt
  const KERB = 1.2;               // Randstreifen (m)
  const STEP = 2;                 // Abstand der Mittellinienpunkte nach dem Umrechnen (m)
  let VMAX = 26;                  // Höchstgeschwindigkeit Asphalt (m/s), je Strecke aus vmaxOf()
  const VGRASS = 7.5;             // Höchstgeschwindigkeit Gras (m/s)
  const ACC = 9, BRAKE = 16, ROLL = 3;   // ACC und BRAKE stehen auch in cloud.js (gameParams)
  const COAST = 5;                // ohne Gas und ohne Bremse: Kart rollt aus (m/s²)
  const GHOST_HZ = 10;            // Geist: 10 Positionen je Sekunde
  const KEY = 'spiel|';

  /* ---------- Layout lesen ---------- */
  function svgOf(src) {
    if (!src || typeof src !== 'string' || src.indexOf('data:image/svg+xml') !== 0) return null;
    try { return decodeURIComponent(src.slice(src.indexOf(',') + 1)); } catch (e) { return null; }
  }
  /* Mittellinie aus dem Layoutbild (OSM-, GPS- und KML-Layouts der App).
     Rückgabe null, wenn das Bild kein Layout mit Linie ist (z. B. eigenes Foto). */
  function parseLayout(src, sectors) {
    const svg = svgOf(src); if (!svg) return null;
    const vb = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    const pm = svg.match(/<path d="(M[^"]+)"[^>]*stroke-width="([\d.]+)"/);
    if (!vb || !pm) return null;
    const W = +vb[1], H = +vb[2];
    const nums = pm[1].match(/-?\d+(?:\.\d+)?/g) || [];
    if (nums.length > 40000) return null;   // kein Layout der App hat so viele Punkte
    let raw = [];
    for (let i = 0; i + 1 < nums.length; i += 2) raw.push({ x: +nums[i], y: +nums[i + 1] });
    if (raw.length < 20) return null;
    // Maßstab: 100-m-Balken; ersatzweise Linienbreite = ca. 8 m echte Fahrbahn
    const bar = svg.match(/<g stroke="#3a3f48" stroke-width="3"><line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)"/);
    let mpp = bar && (+bar[3] - +bar[1]) > 5 ? 100 / (+bar[3] - +bar[1]) : 8 / (+pm[2] || 30);
    raw = raw.map(p => ({ x: p.x * mpp, y: p.y * mpp }));
    // Länge vorab aus den Rohsegmenten: ein kaputtes/manipuliertes Bild darf die App nicht einfrieren
    let rawL = 0;
    for (let i = 0; i < raw.length; i++) { const q = raw[(i + 1) % raw.length]; rawL += Math.hypot(q.x - raw[i].x, q.y - raw[i].y); }
    if (!(rawL >= 150 && rawL <= 6000)) return null;
    let pts = resample(raw);
    const Lraw = pts.length * STEP;
    if (Lraw < 150 || Lraw > 6000) return null;   // keine sinnvolle Kartstrecke
    // Start/Ziel und Sektorgrenzen auf die Linie projizieren (Anteile der Bildfläche wie beim Antippen)
    let secS = [];
    const sp = (sectors || []).filter(p => p && isFinite(p.x) && isFinite(p.y)).map(p => ({ x: p.x * W * mpp, y: p.y * H * mpp }));
    if (sp.length >= 1) {
      const s0 = project(pts, sp[0], -1).i;
      pts = pts.slice(s0).concat(pts.slice(0, s0));       // Linie beginnt am Start/Ziel-Punkt
      let rel = sp.slice(1).map(p => project(pts, p, -1).s);
      // Punkte gegen die Linienrichtung gesetzt? Dann fährt das Kart in Richtung der Sektorpunkte.
      if (rel.length >= 2 && rel.every((v, k) => k === 0 || v < rel[k - 1])) {
        pts = [pts[0]].concat(pts.slice(1).reverse());
        rel = sp.slice(1).map(p => project(pts, p, -1).s);
      }
      secS = rel.filter(v => v > 10 && v < pts.length * STEP - 10).sort((a, b) => a - b);
      secS = secS.filter((v, k) => k === 0 || v - secS[k - 1] > 10).slice(0, 5);
    }
    const L = pts.length * STEP;
    return { pts, L, secS, W: W * mpp, H: H * mpp };
  }
  /* gleichmäßige Punkte im Abstand STEP auf der geschlossenen Linie */
  function resample(raw) {
    const loop = raw.slice();
    const a = loop[0], b = loop[loop.length - 1];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 0.5) loop.pop();
    const out = [{ x: loop[0].x, y: loop[0].y }];
    let carry = 0;
    for (let i = 0; i < loop.length; i++) {
      const p = loop[i], q = loop[(i + 1) % loop.length];
      const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < 1e-6) continue;
      let t = STEP - carry;
      while (t <= d) { out.push({ x: p.x + (q.x - p.x) * t / d, y: p.y + (q.y - p.y) * t / d }); t += STEP; }
      carry = d - (t - STEP);
    }
    if (out.length > 2) { const l = out[out.length - 1]; if (Math.hypot(l.x - out[0].x, l.y - out[0].y) < STEP * 0.5) out.pop(); }
    return out;
  }
  /* nächster Punkt der Linie: i = Segment, s = Strecke ab Start (m), d = seitlicher Abstand.
     near >= 0: nur in der Nähe des letzten Segments suchen (schnell, keine Sprünge an Kreuzungen) */
  function project(pts, p, near) {
    const n = pts.length;
    let best = { d: 1e18, i: 0, s: 0 };
    const look = (i) => {
      const a = pts[i], b = pts[(i + 1) % n];
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
      let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = a.x + dx * t - p.x, ey = a.y + dy * t - p.y, d = ex * ex + ey * ey;
      if (d < best.d) best = { d, i, s: (i + t) * STEP };
    };
    if (near >= 0) for (let k = -12; k <= 12; k++) look((near + k + n) % n);
    if (near < 0 || best.d > 15 * 15) { best = { d: 1e18, i: 0, s: 0 }; for (let i = 0; i < n; i++) look(i); }
    best.d = Math.sqrt(best.d);
    return best;
  }
  /* Höchsttempo je Strecke nach Steffens Faustformel (21.12.2026): lange Geraden ~115 km/h,
     kurvige Strecken wie Walldorf knapp 100 km/h. Maß ist die längste Gerade der Linie
     (Abschnitt mit Kurvenradius über 110 m): bis 40 m -> 98 km/h, ab 150 m -> 115 km/h,
     dazwischen gleitend. Walldorf hat 40 m, Kerpen 134 m, Genk 160 m. */
  function vmaxOf(lay) {
    const p = lay.pts, n = p.length, W = 5;
    const h = p.map((a, i) => { const b = p[(i + 1) % n]; return Math.atan2(b.y - a.y, b.x - a.x); });
    let best = 0, run = 0;
    for (let k = 0; k < 2 * n; k++) {
      const i = k % n;
      let d = h[(i + W) % n] - h[(i - W + n) % n];
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      const straight = 2 * W * STEP / Math.max(1e-6, Math.abs(d)) > 110;
      run = straight ? run + 1 : 0; if (run > best) best = run;
    }
    const g = Math.min(best, n) * STEP;
    const kmh = 98 + 17 * Math.max(0, Math.min(1, (g - 40) / 110));
    return kmh / 3.6;
  }
  function trackSectors(t) {
    if ((t.sectors || []).length >= 1) return t.sectors;
    const is = (typeof imgSectors === 'function') ? imgSectors(t.img) : null;
    return is ? is.pts : null;
  }
  function layoutFor(t) { return t && t.img ? parseLayout(t.img, trackSectors(t)) : null; }
  /* Kennung der Linie: Geist und Bestzeit gelten nur für dieselbe Streckenform */
  function sigOf(lay) { return Math.round(lay.L) + '/' + Math.round(lay.pts[0].x / 5) + ',' + Math.round(lay.pts[0].y / 5); }

  /* ---------- Bestzeiten (meta-Store) ---------- */
  const recKey = (trackId, drv) => KEY + trackId + '|' + drv;
  async function recordsOf(trackId) {
    const all = await DB.all('meta');
    return all.filter(m => m && typeof m.k === 'string' && m.k.indexOf(KEY + trackId + '|') === 0 && validRec(m.v)).map(m => m.v);
  }
  function validRec(v) {
    if (!v || typeof v !== 'object') return false;
    if (typeof v.track !== 'string' || typeof v.driver !== 'string' || v.driver.length > 40 || v.track.length > 64) return false;
    if (!(typeof v.best === 'number' && isFinite(v.best) && v.best > 5 && v.best < 3600)) return false;
    if (v.sec !== undefined && !(Array.isArray(v.sec) && v.sec.length <= 6 && v.sec.every(x => typeof x === 'number' && isFinite(x) && x > 0))) return false;
    if (v.race !== undefined && v.race !== null && !(typeof v.race === 'number' && isFinite(v.race) && v.race > 0)) return false;
    if (v.ghost !== undefined && !(Array.isArray(v.ghost) && v.ghost.length % 3 === 0 && v.ghost.length <= 3 * GHOST_HZ * 3600 && v.ghost.every(x => Number.isInteger(x) && Math.abs(x) < 1e7))) return false;
    if (v.sig !== undefined && !(typeof v.sig === 'string' && v.sig.length <= 40)) return false;
    return true;
  }
  /* Backup: Einträge exportieren / beim Import nur gültige übernehmen; bei vorhandenem
     Eintrag entscheidet mergeRec (gleiche Streckenform: die schnellere Runde bleibt) */
  async function exportRecords() {
    return (await DB.all('meta')).filter(m => m && typeof m.k === 'string' && m.k.indexOf(KEY) === 0);
  }
  async function importRecords(list) {
    if (!Array.isArray(list)) return 0;
    let n = 0;
    for (const m of list) {
      if (!m || typeof m.k !== 'string' || !validRec(m.v)) continue;
      const k = recKey(m.v.track, m.v.driver);
      if (m.k !== k) continue;
      const ex = await DB.get('meta', k), has = ex && validRec(ex.v);
      let v = { track: m.v.track, driver: m.v.driver, best: m.v.best, sec: m.v.sec, race: m.v.race || null,
        ghost: m.v.ghost, sig: m.v.sig, date: typeof m.v.date === 'string' ? m.v.date.slice(0, 10) : '' };
      if (has) v = await mergeRec(ex.v, v);
      if (has && JSON.stringify(v) === JSON.stringify(ex.v)) continue;   // nichts Besseres dabei
      await DB.put('meta', { k, v }); n++;
    }
    return n;
  }

  /* Strecken zusammengeführt (dedupeTracks: alte ID -> bleibende ID): Einträge umhängen.
     Gibt es unter der neuen ID schon einen, entscheidet mergeRec. */
  /* Zwei Einträge desselben Fahrers auf derselben Strecke (ex = vorhandener, nw = dazukommender, beide mit der
     bleibenden Strecken-ID). Gleiche Streckenform: schnellere Runde, bessere Rennzeit. Verschiedene Formen sind nicht
     vergleichbar: Es bleibt der Eintrag zur heutigen Linie, sonst der neuere, bei gleichem Datum der vorhandene. */
  async function mergeRec(ex, nw) {
    if (ex.sig === nw.sig) {
      const w = ex.best <= nw.best ? ex : nw, o = w === ex ? nw : ex, v = Object.assign({}, w);
      if (o.race && (!v.race || o.race < v.race)) v.race = o.race;
      return v;
    }
    const cur = await sigNow(ex.track), day = r => (typeof r.date === 'string' ? r.date : '');
    const nwWins = ex.sig === cur ? false : nw.sig === cur ? true : day(nw) > day(ex);
    return Object.assign({}, nwWins ? nw : ex);
  }
  /* Kennung der heutigen Linie. Aus der Datenbank, denn beim Import und Zusammenführen ist TRACKS noch der alte Stand. */
  async function sigNow(trackId) {
    const lay = layoutFor(await DB.get('tracks', trackId));
    return lay ? sigOf(lay) : null;
  }
  async function remap(moved) {
    const ids = Object.keys(moved || {}); if (!ids.length) return 0;
    let n = 0;
    for (const m of await exportRecords()) {
      if (!validRec(m.v) || !moved[m.v.track]) continue;
      const nk = recKey(moved[m.v.track], m.v.driver);
      const v = Object.assign({}, m.v, { track: moved[m.v.track] });
      const ex = await DB.get('meta', nk);
      await DB.put('meta', { k: nk, v: ex && validRec(ex.v) ? await mergeRec(ex.v, v) : v });   // erst schreiben, dann alten Schlüssel löschen
      await DB.del('meta', m.k); n++;
    }
    return n;
  }

  /* ---------- Ton (neu nach v2.16.0) ----------
     Alles selbst erzeugt mit Web Audio: keine Tondateien, kein Urheberrecht, kein Netz.
     Motor nach Steffens Soundbeispiel eines Rennkarts und seiner Angabe: Einzylinder-Zweitakter,
     dreht bis 14 000/min und „schreit“. Eine Zündung je Umdrehung -> Grundton = Drehzahl/60,
     also bis ca. 233 Hz; das Schreien kommt aus kräftigen Obertönen und der Resonanz des
     Auspuffs um 3 kHz – darum Sägezähne auf 1., 2. und 3. Oberton, Resonanzfilter, offener
     Tiefpass bei Vollgas, etwas Rauschen und ein Flattern im Takt der Zündung.
     Echter Motorklang: „spiel-motor.wav“ (32 KB) ist eine 0,73-s-Schleife aus Steffens eigener
     Aufnahme vom Kart seines Sohns (Rechte bei Steffen, 21.12.2026). Ausschnitt 3,4–4,4 s ohne
     Stimmen, Tonhöhe auf gleichmäßige 240 Hz (= 14 400/min) geglättet, Enden überblendet.
     Gespielt wird sie mit Tempo-abhängiger Abspielrate (Drehzahl/60/240). Lädt die Datei nicht,
     klingt wie bisher der erzeugte Motor.
     Dazu Reifenquietschen in schnellen Kurven, Rumpeln im Gras, Startampel-Pieptöne,
     Sektor-Klick, Runden-Gong, Bestzeit-Melodie, Abgekürzt-Brummen, Zielfanfare.
     An/aus wird lokal gemerkt (localStorage „kl_spiel_ton“), Standard: an. */
  const SND_KEY = 'kl_spiel_ton';
  let sndOn = true;
  try { sndOn = localStorage.getItem(SND_KEY) !== 'aus'; } catch (e) {}
  const Snd = (function () {
    let ac = null, master = null, nbuf = null, eng = null;
    const SMP_HZ = 240;   // Grundton der Schleife
    let smp = null, smpLoad = null;
    /* Schleife einmal laden und entpacken – ohne Ton-Freigabe möglich (OfflineAudioContext) */
    function preload() {
      if (smp || smpLoad) return smpLoad;
      const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!OAC || !window.fetch) return null;
      smpLoad = fetch('spiel-motor.wav').then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status))
        .then(b => new Promise((ok, no) => new OAC(1, 1, 22050).decodeAudioData(b, ok, no)))
        .then(buf => { smp = buf; }).catch(() => { smpLoad = null; });
      return smpLoad;
    }
    function ctx() {
      if (!sndOn) return null;
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
        try { ac = new AC(); } catch (e) { return null; }
        master = ac.createGain(); master.gain.value = 0.55;
        // sanfter Begrenzer: viele Töne gleichzeitig dürfen nicht übersteuern
        const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
        master.connect(comp); comp.connect(ac.destination);
      }
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      return ac;
    }
    function noise() {
      if (nbuf) return nbuf;
      const n = ac.sampleRate; nbuf = ac.createBuffer(1, n, ac.sampleRate);
      const d = nbuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      return nbuf;
    }
    function noiseSrc() { const s = ac.createBufferSource(); s.buffer = noise(); s.loop = true; return s; }
    const osc = (type, f) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; return o; };
    const gain = v => { const g = ac.createGain(); g.gain.value = v; return g; };
    /* kurzer Ton mit Hüllkurve; f2 = Zielfrequenz für Gleiten */
    function tone(f, dur, opt) {
      const a = ctx(); if (!a) return;
      opt = opt || {};
      const t0 = a.currentTime + (opt.at || 0);
      const o = osc(opt.type || 'sine', f), g = gain(0);
      if (opt.f2) o.frequency.exponentialRampToValueAtTime(opt.f2, t0 + dur);
      const v = opt.vol === undefined ? 0.3 : opt.vol;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(v, t0 + 0.012);
      g.gain.setValueAtTime(v, t0 + Math.max(0.012, dur - 0.06)); g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
      o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.02);
    }
    function engineStart() {
      const a = ctx(); if (!a || eng) return;
      const t = a.currentTime;
      const out = gain(0); out.connect(master);
      // Auspuff-Resonanz: Anhebung um 3,2 kHz macht aus dem Brummen das typische Kreischen
      const pk = a.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 3200; pk.Q.value = 1.4; pk.gain.value = 9; pk.connect(out);
      const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800; lp.Q.value = 1.5; lp.connect(pk);
      // Flattern der Zündung: Lautstärke pulst mit halber Grundfrequenz
      const am = gain(0.75); am.connect(lp);
      const lfo = osc('square', 60), lfoG = gain(0.25); lfo.connect(lfoG); lfoG.connect(am.gain);
      const o1 = osc('sawtooth', 100), o2 = osc('square', 100), o3 = osc('sawtooth', 200), o4 = osc('sawtooth', 300);
      const g1 = gain(0.42), g2 = gain(0.12), g3 = gain(0.32), g4 = gain(0.16);
      o2.detune.value = -8; o3.detune.value = 7; o4.detune.value = -5;
      [[o1, g1], [o2, g2], [o3, g3], [o4, g4]].forEach(([o, g]) => { o.connect(g); g.connect(am); });
      // Kratzen des Auspuffs: Rauschen um 2,5 kHz, mit dem Gas lauter
      const ns = noiseSrc(), bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2500; bp.Q.value = 0.8;
      const ng = gain(0); ns.connect(bp); bp.connect(ng); ng.connect(am);
      // Reifenquietschen: Rauschen, schmal gefiltert, dazu ein leicht wackelnder Pfeifton
      const sq = noiseSrc(), sbp = a.createBiquadFilter(); sbp.type = 'bandpass'; sbp.frequency.value = 2200; sbp.Q.value = 9;
      const sw = osc('triangle', 1150), swl = osc('sine', 13), swlG = gain(40); swl.connect(swlG); swlG.connect(sw.frequency);
      const sqG = gain(0), swG = gain(0.35); sq.connect(sbp); sbp.connect(sqG); sw.connect(swG); swG.connect(sqG); sqG.connect(master);
      // Gras: dumpfes Rumpeln
      const gr = noiseSrc(), glp = a.createBiquadFilter(); glp.type = 'lowpass'; glp.frequency.value = 380;
      const grG = gain(0); gr.connect(glp); glp.connect(grG); grG.connect(master);
      const srcs = [sq, sw, swl, gr];
      let sm = null;
      if (smp) {
        // echte Aufnahme statt Oszillatoren; die Resonanz-Anhebung braucht sie nicht
        sm = ac.createBufferSource(); sm.buffer = smp; sm.loop = true; sm.connect(lp);
        pk.gain.value = 0; srcs.push(sm);
      } else srcs.push(lfo, o1, o2, o3, o4, ns);
      srcs.forEach(s => s.start(t));
      out.gain.setTargetAtTime(0.32, t, 0.15);   // Motor springt an
      eng = { out, lp, lfo, o1, o2, o3, o4, ng, sqG, grG, srcs, sm };
    }
    function engineStop(fade) {
      if (!eng || !ac) { eng = null; return; }
      const e = eng; eng = null;
      const t = ac.currentTime, f = fade || 0.25;
      e.out.gain.cancelScheduledValues(t); e.out.gain.setTargetAtTime(0, t, f / 3);
      e.sqG.gain.cancelScheduledValues(t); e.sqG.gain.setTargetAtTime(0, t, 0.03);
      e.grG.gain.cancelScheduledValues(t); e.grG.gain.setTargetAtTime(0, t, 0.03);
      e.srcs.forEach(s => { try { s.stop(t + f + 0.1); } catch (x) {} });
    }
    /* je Bild: Drehzahl folgt dem Tempo (mit Gas etwas höher), Quietschen nach Querbeschleunigung */
    function update(v, gas, steer, off, racing) {
      if (!eng || !ac) return;
      const t = ac.currentTime, k = 0.06;
      const r = Math.min(1, v / VMAX);
      // Direktantrieb: Drehzahl wächst mit dem Tempo bis 14 000/min bei Höchsttempo.
      // Darunter hält die Fliehkraftkupplung mit Gas ~5500/min, ohne Gas Leerlauf ~2600/min.
      const rpm = Math.max(gas && racing ? 5500 : 2600, 14000 * r), f = rpm / 60;
      // Gas: heller und lauter; Gas weg: dumpfer, leiser (Schiebebetrieb)
      if (eng.sm) {
        eng.sm.playbackRate.setTargetAtTime(f / SMP_HZ, t, k);
        eng.lp.frequency.setTargetAtTime(gas ? 9000 : 1100 + 1500 * r, t, 0.08);   // Aufnahme ist Vollgas
        eng.out.gain.setTargetAtTime(gas ? 0.42 + 0.12 * r : 0.2 + 0.08 * r, t, 0.1);
      } else {
        [[eng.o1, 1], [eng.o2, 1], [eng.o3, 2], [eng.o4, 3]].forEach(([o, m]) => o.frequency.setTargetAtTime(f * m, t, k));
        eng.lfo.frequency.setTargetAtTime(f, t, k);
        eng.lp.frequency.setTargetAtTime(gas ? 2400 + 6500 * r : 800 + 1200 * r, t, 0.08);
        eng.out.gain.setTargetAtTime(gas ? 0.26 + 0.12 * r : 0.13 + 0.06 * r, t, 0.1);
      }
      eng.ng.gain.setTargetAtTime(gas ? 0.1 + 0.16 * r : 0.02, t, 0.1);
      const R = 5 + v * 0.32, lat = v * v / R * Math.abs(steer);
      const sq = !off && racing ? Math.max(0, Math.min(1, (lat - 20) / 25)) : 0;
      eng.sqG.gain.setTargetAtTime(sq * 0.22, t, 0.05);
      eng.grG.gain.setTargetAtTime(off && racing ? Math.min(1, v / VGRASS) * 0.5 : 0, t, 0.06);
    }
    return {
      unlock() { ctx(); }, preload,
      engineStart, engineStop, update,
      pause() { if (ac && ac.state === 'running') ac.suspend().catch(() => {}); },
      resume() { if (ac && sndOn && ac.state === 'suspended') ac.resume().catch(() => {}); },
      light() { tone(660, 0.18, { type: 'square', vol: 0.18 }); },
      go() { tone(1320, 0.5, { type: 'square', vol: 0.2 }); },
      sector() { tone(1760, 0.07, { vol: 0.15 }); },
      lap() { tone(880, 0.16, { vol: 0.25 }); tone(1320, 0.3, { vol: 0.25, at: 0.13 }); },
      best() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i === 3 ? 0.45 : 0.14, { type: 'triangle', vol: 0.3, at: i * 0.11 })); },
      cut() { tone(220, 0.4, { type: 'square', vol: 0.14, f2: 140 }); },
      finish() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i === 5 ? 0.7 : 0.13, { type: 'triangle', vol: 0.3, at: i * 0.12 })); },
      setOn(on) { sndOn = on; try { localStorage.setItem(SND_KEY, on ? 'an' : 'aus'); } catch (e) {} if (!on) { engineStop(0.1); this.pause(); } else ctx(); },
      _state: () => ({ on: sndOn, ctx: ac ? ac.state : null, engine: !!eng, sample: !!(eng && eng.sm), loaded: !!smp })
    };
  })();

  /* ---------- Zustand ---------- */
  let G = null;            // laufendes Spiel
  let raf = 0, lastFrame = 0;
  let TRK = null, LAY = null;
  const CTRL_KEY = 'kl_spiel_ctrl';
  let ctrl = 'tap';
  try { ctrl = localStorage.getItem(CTRL_KEY) === 'tilt' ? 'tilt' : 'tap'; } catch (e) {}
  const touches = new Map();   // pointerId -> { x, y } als Anteil des Spielfelds (0..1)
  let tilt = null, tiltSeen = 0;
  let testIn = null;           // nur Tests: feste Eingabe statt der Finger

  const $s = id => document.getElementById(id);
  /* Bildschirm an, solange gefahren wird – aber eine laufende Stoppuhr (oder deren
     Nachlaufzeit) behält ihr Wachhalten */
  function awake(on) {
    if (typeof keepAwake !== 'function') return;
    if (on) { keepAwake(true); return; }
    const watch = (typeof sw !== 'undefined' && sw.run) || (typeof keepTimer !== 'undefined' && keepTimer);
    if (!watch) keepAwake(false);
  }

  /* ---------- Startbildschirm ---------- */
  /* Aus der Auswahl entfernte Namen (nur im Spiel, nur auf diesem Gerät). Sessions behalten ihren
     Fahrer; wer den Namen wieder eintippt und losfährt, bekommt ihn zurück. */
  const GONE = 'spiel_namen_weg';
  async function goneNames() {
    const m = await DB.get('meta', GONE);
    return m && Array.isArray(m.v) ? m.v.filter(x => typeof x === 'string') : [];
  }
  async function recsOfDriver(name) {
    return (await exportRecords()).filter(m => validRec(m.v) && m.v.driver === name);
  }
  /* Name aus dem Spiel nehmen. twin: gleicher Name in anderer Schreibweise („MAX“/„Max“) –
     dann ziehen die Bestzeiten dorthin um, sonst werden sie gelöscht (vorher nachgefragt). */
  async function removeName(name, twin) {
    for (const m of await recsOfDriver(name)) {
      if (twin) {
        const nk = recKey(m.v.track, twin), ex = await DB.get('meta', nk), v = Object.assign({}, m.v, { driver: twin });
        await DB.put('meta', { k: nk, v: ex && validRec(ex.v) ? await mergeRec(ex.v, v) : v });   // erst schreiben, dann löschen
      }
      await DB.del('meta', m.k);
    }
    if (!twin && window.Cloud) await Cloud.forgetLaps(name);
    const g = await goneNames();
    if (g.indexOf(name) < 0) await DB.put('meta', { k: GONE, v: g.concat([name]) });
  }
  async function askRemove(name, all) {
    const n = (await recsOfDriver(name)).length;
    const same = all.filter(d => d !== name && d.toLocaleLowerCase('de') === name.toLocaleLowerCase('de'));
    const own = typeof DRIVER === 'string' ? DRIVER : '';
    const twin = same.indexOf(own) >= 0 ? own : same[0];
    const what = !n ? '' : twin ? ' Seine Spiel-Bestzeiten gehen zu „' + twin + '“. Gibt es dort schon eine, bleibt die schnellere Runde auf der heutigen Streckenform.'
      : ' Seine Spiel-Bestzeiten auf ' + (n === 1 ? 'einer Strecke' : n + ' Strecken') + ' werden gelöscht.';
    if (!(await askSheet('„' + name + '“ entfernen?', 'Der Name verschwindet aus der Auswahl in „Strecke üben“.' + what + ' Sessions und Stoppuhr-Zeiten bleiben.', 'Entfernen', { danger: !!n && !twin }))) return;
    await removeName(name, twin);
    if (DRV === name) DRV = twin || own || '';
    toast('„' + name + '“ entfernt'); refreshTile(); await renderStart();
    const nx = $s('sp_names'); (nx.hidden ? $s('sp_go') : nx).focus({ preventScroll: true });   // Fokus nicht verlieren (TalkBack)
  }
  let editNames = false;
  function knownDrivers(recs, gone) {
    const set = new Set();
    if (typeof DRIVER === 'string' && DRIVER) set.add(DRIVER);
    (typeof SESSIONS !== 'undefined' ? SESSIONS : []).forEach(s => { if (s.driver) set.add(String(s.driver).slice(0, 40)); });
    (gone || []).forEach(n => { if (n !== DRIVER) set.delete(n); });
    recs.forEach(r => set.add(r.driver));
    return Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b, 'de'));
  }
  let DRV = null;
  /* Echte Zeiten (seit 22.12.2026, Okay Steffen): Alle angezeigten Spielzeiten werden mit dem
     Faktor Referenzzeit ÷ ideale Spielrunde umgerechnet – dieselbe Rechnung wie die Online-
     Bestenliste (cloud.js, Cloud.convert, Referenzen in REF_TIMES). Gespeichert bleibt die rohe
     Spielzeit; ändert sich eine Referenz, rechnen alle Bestzeiten einfach neu um.
     Ohne cloud.js oder bei unplausiblem Faktor: Spielzeit wie bisher (FAC = 1). */
  let FAC = 1, REFI = null;
  function facFor(t, lay) {
    try {
      if (window.Cloud && Cloud.convert) {
        const c = Cloud.convert(t, lay, 1, []);
        if (isFinite(c.factor) && c.factor > 0.3 && c.factor < 3) return c;
      }
    } catch (e) {}
    return null;
  }
  async function open(trackId) {
    const t = (typeof TRACKS !== 'undefined' ? TRACKS : []).find(x => x.id === trackId);
    const lay = layoutFor(t);
    if (!lay) { toast('Für diese Strecke gibt es kein Layout zum Fahren'); return; }
    TRK = t; LAY = lay;
    stop();
    LAY.vmax = vmaxOf(LAY); VMAX = LAY.vmax;
    REFI = facFor(t, LAY); FAC = REFI ? REFI.factor : 1;
    Snd.preload();   // Motorklang schon laden, solange das Startbild steht
    show('spiel');
    const top = document.getElementById('top');
    $s('sp_wrap').style.top = (top ? top.getBoundingClientRect().bottom : 56) + 'px';
    LAY.osm = typeof isOsmImg === 'function' && isOsmImg(t.img);
    $s('sp_osm').hidden = !LAY.osm;
    $s('sp_track').textContent = t.name || 'Strecke';
    await renderStart();
  }
  /* Zeiten aller Fahrer auf diesem Handy (ab zwei Fahrern), schnellste zuerst */
  function renderLocal(recs, me) {
    const host = $s('sp_local'), sig = sigOf(LAY); host.textContent = '';
    const l = recs.filter(r => r.sig === sig).sort((a, b) => a.best - b.best);
    host.hidden = l.length < 2 && !(l.length === 1 && l[0] !== me);
    if (host.hidden) return;
    const h = el('div', 'clbhead'); h.appendChild(el('b', null, 'Auf diesem Handy')); host.appendChild(h);
    const ol = el('ol', 'clblist');
    l.slice(0, 10).forEach((r, i) => {
      const li = el('li', r === me ? 'me' : '');
      li.appendChild(el('span', 'clbpos', String(i + 1)));
      li.appendChild(el('span', 'clbnick', r.driver || 'ohne Namen'));
      li.appendChild(el('span', 'clbtime', fmtT(r.best)));
      ol.appendChild(li);
    });
    host.appendChild(ol);
  }
  async function renderStart() {
    $s('sp_start').hidden = false; $s('sp_end').hidden = true; $s('sp_hud').hidden = true;
    // gewählten Namen sofort eintragen: „Los geht's“ liest das Feld, das Laden darunter dauert einen Moment
    if (DRV === null && typeof DRIVER === 'string' && DRIVER) DRV = DRIVER;
    if (DRV !== null) $s('sp_drv').value = DRV;
    const recs = await recordsOf(TRK.id);
    const drv = knownDrivers(recs, await goneNames()), names = await gameDrivers();
    if (DRV === null) DRV = (typeof DRIVER === 'string' && DRIVER) || drv[0] || '';
    const inp = $s('sp_drv'); inp.value = DRV;
    const chips = $s('sp_drvchips'); chips.innerHTML = '';
    const own = typeof DRIVER === 'string' ? DRIVER : '';   // eigener Name kommt aus den Einstellungen, hier nicht löschbar
    const canDel = drv.some(d => d !== own);
    if (!canDel) editNames = false;
    // beim Aufräumen alle Namen zeigen, sonst die ersten sechs
    (editNames ? drv.filter(d => d !== own) : drv.slice(0, 6)).forEach(d => {
      const c = el('button', 'chip' + (d === DRV && !editNames ? ' on' : ''), editNames ? d + '  ×' : d); c.type = 'button';
      if (editNames) { c.setAttribute('aria-label', d + ' entfernen'); c.onclick = () => askRemove(d, drv); }
      else { c.setAttribute('aria-pressed', d === DRV ? 'true' : 'false'); c.onclick = async () => { DRV = d; await renderStart(); const x = chips.querySelector('.on'); if (x) x.focus({ preventScroll: true }); }; }
      chips.appendChild(c);
    });
    const ed = $s('sp_names'); ed.hidden = !canDel;
    ed.textContent = editNames ? 'Fertig' : 'Namen entfernen';
    ed.onclick = () => { editNames = !editNames; renderStart(); };
    const me = recs.find(r => r.driver === DRV.trim());
    renderLocal(recs, me);
    const info = $s('sp_best'); info.textContent = '';
    if (me) {
      info.appendChild(el('span', null, 'Deine Bestzeit'));
      info.appendChild(el('b', null, fmtT(me.best)));
      if (me.ghost && me.sig === sigOf(LAY)) info.appendChild(el('small', null, 'Dein Geist fährt mit'));
    } else info.appendChild(el('span', null, 'Noch keine Runde – fahr deine erste Bestzeit!'));
    // Ist die Bestenliste an, nennt ihre Karte darunter die Referenz („echtes Niveau · Ref. …“), sonst steht sie hier
    if (REFI && !Cloud._state().leaderboard) info.appendChild(el('small', null, 'Zeiten auf echtes Niveau umgerechnet · Ref. ' + REFI.ref.toFixed(2).replace('.', ',') + ' s' + (REFI.src === 'liste' ? '' : ' (geschätzt)')));
    // Eltern können die Spielzeiten eines Fahrers (Name eines Kindes) jederzeit entfernen
    const del = $s('sp_del'); del.hidden = !me;
    del.textContent = me ? 'Spielzeiten von ' + (me.driver || 'ohne Namen') + ' hier löschen' : '';
    del.onclick = async () => {
      if (!me || !(await askSheet('Spielzeiten löschen?', 'Bestzeit und Geist von „' + (me.driver || 'ohne Namen') + '“ auf dieser Strecke werden gelöscht. Sessions und Stoppuhr-Zeiten bleiben.', 'Löschen', { danger: true }))) return;
      await DB.del('meta', recKey(TRK.id, me.driver)); if (window.Cloud) await Cloud.forgetLaps(me.driver, TRK, LAY); toast('Spielzeiten gelöscht'); refreshTile(); renderStart();
    };
    $s('sp_ctap').classList.toggle('on', ctrl === 'tap'); $s('sp_ctilt').classList.toggle('on', ctrl === 'tilt');
    $s('sp_son').classList.toggle('on', sndOn); $s('sp_soff').classList.toggle('on', !sndOn);
    $s('sp_son').setAttribute('aria-pressed', sndOn); $s('sp_soff').setAttribute('aria-pressed', !sndOn);
    sndBtn();
    $s('sp_ctap').setAttribute('aria-pressed', ctrl === 'tap'); $s('sp_ctilt').setAttribute('aria-pressed', ctrl === 'tilt');
    $s('sp_help').textContent = ctrl === 'tap'
      ? 'Linker Daumen lenkt im Feld ‹ ›, rechter Daumen drückt Gas oder Bremse. Ohne Finger rollt das Kart aus.'
      : 'Handy halten, wie es dir passt: Die Haltung beim Start ist geradeaus. Neigen oder drehen lenkt, rechter Daumen Gas, linker Daumen Bremse.';
    loadBoard(names);   // Online-Bestenliste oder Hinweis darauf
    drawPreview();
  }
  /* Wessen Runden online zählen: Ein Konto hat einen Spitznamen, Runden von Mitfahrern stünden sonst darunter.
     Fährt hier jemand unter dem Spitznamen (cur = wer gerade fährt, names = alle mit Spielzeiten auf diesem Handy, egal
     auf welcher Strecke), zählt nur er – der Fahrername in den Einstellungen kann der des Kindes sein. Sonst zählt dieser Fahrername; ohne ihn ('') jeder. */
  const low = s => String(s || '').trim().toLocaleLowerCase('de');
  async function gameDrivers() { return (await exportRecords()).filter(m => validRec(m.v)).map(m => m.v.driver); }
  function onlineDriver(cur, names) {
    const nick = window.Cloud ? low(Cloud._state().nickname) : '';
    const hit = nick && [cur].concat(names).find(n => low(n) === nick);
    return hit || (typeof DRIVER === 'string' ? DRIVER.trim() : '');
  }
  const countsOnline = (drv, owner) => !owner || low(drv) === low(owner);
  // Nachgereicht wird nur eine Runde, die cloud.js seit dem Einschalten gemerkt hat, nie die gespeicherte Bestzeit
  function loadBoard(names) { const own = onlineDriver(DRV, names); if (window.Cloud) Cloud.renderBoard($s('sp_board'), TRK, LAY, d => countsOnline(d, own)); }
  const startOpen = () => !G && !!TRK && !$s('view-spiel').classList.contains('hidden');
  function setSnd(on) { Snd.setOn(on); if (!G) renderStart(); sndBtn(); }
  /* Lautsprecher-Knopf: Symbol und Beschriftung nach Zustand (Feather Icons volume-2 / volume-x, MIT) */
  function sndBtn() {
    const b = $s('sp_snd'); if (!b) return;
    b.hidden = !G || G.phase === 'end';
    b.setAttribute('aria-pressed', sndOn ? 'true' : 'false');
    b.setAttribute('aria-label', 'Ton');   // Zustand sagt aria-pressed (an = gedrückt)
    b.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>'
      + (sndOn ? '<path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>' : '<line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>') + '</svg>';
  }
  function setCtrl(c) { ctrl = c; try { localStorage.setItem(CTRL_KEY, c); } catch (e) {} renderStart(); }

  /* ---------- Rennen ---------- */
  async function startRace() {
    const trk = TRK;
    const name = ($s('sp_drv').value || '').trim().slice(0, 40);
    DRV = name; editNames = false;
    const gone = await goneNames();
    if (gone.indexOf(name) >= 0) await DB.put('meta', { k: GONE, v: gone.filter(n => n !== name) });
    const recs = await recordsOf(TRK.id), names = await gameDrivers();
    if (TRK !== trk || $s('view-spiel').classList.contains('hidden')) return;   // inzwischen zurückgegangen
    const me = recs.find(r => r.driver === name) || null;
    const sig = sigOf(LAY);
    const ghost = me && me.ghost && me.sig === sig && me.ghost.length >= 6 ? me.ghost : null;
    const nsec = LAY.secS.length + 1;
    // Bestwerte für die Farben: persönlich (grün) und über alle Fahrer der Strecke (lila)
    const pbSec = new Array(nsec).fill(Infinity), obSec = new Array(nsec).fill(Infinity);
    recs.filter(r => r.sig === sig && Array.isArray(r.sec) && r.sec.length === nsec).forEach(r => r.sec.forEach((v, i) => {
      obSec[i] = Math.min(obSec[i], v); if (r.driver === name) pbSec[i] = Math.min(pbSec[i], v);
    }));
    const p0 = LAY.pts[0], p1 = LAY.pts[1];
    G = {
      drv: name, owner: onlineDriver(name, names), me, ghost, gS: ghost ? ghostS(ghost) : null, sig, nsec,
      pbSec, obSec, pbLap: me && me.sig === sig ? me.best : Infinity,
      obLap: Math.min.apply(null, recs.filter(r => r.sig === sig).map(r => r.best).concat([Infinity])),
      x: p0.x, y: p0.y, h: Math.atan2(p1.y - p0.y, p1.x - p0.x), v: 0, steer: 0,
      seg: 0, s: 0, lap: 0, lapT: 0, raceT: 0, secStart: 0, nextSec: 0, half: false, cp: 0, save: null,
      laps: [], cur: [], rec: [], recAcc: 0, grass: 0,
      phase: 'count', count: 3.2, zero: 0, noTilt: false, cam: 0, acc: 0, newBest: false, saved: false, news: '', newsLap: 0
    };
    G.cam = G.h;
    $s('sp_start').hidden = true; $s('sp_end').hidden = true; $s('sp_hud').hidden = false;
    renderSecRows();
    awake(true);
    if (ctrl === 'tilt') listenTilt(true);
    lockTurn(true); guardEdges(true); showCtl();
    G.lights = 4; Snd.engineStart(); sndBtn();
    lastFrame = 0; raf = requestAnimationFrame(frame);
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf); raf = 0;
    touches.clear(); listenTilt(false); lockTurn(false); guardEdges(false); hideCtl();
    Snd.engineStop(); Snd.pause();   // außerhalb der Fahrt schläft der Ton (Akku)
    if (G) awake(false);
    G = null;
  }
  /* Geist: Strecke s je Probe einmal vorrechnen (für den Abstand „vor/hinter dem Geist“) */
  function ghostS(g) {
    const out = []; let seg = -1;
    for (let i = 0; i + 2 < g.length; i += 3) {
      const pr = project(LAY.pts, { x: g[i] / 10, y: g[i + 1] / 10 }, seg); seg = pr.i; out.push(pr.s);
    }
    // monoton machen (Rückwärtsrutscher ignorieren), Ende der Runde = L
    for (let i = 1; i < out.length; i++) if (out[i] < out[i - 1] && out[i - 1] - out[i] < LAY.L / 2) out[i] = out[i - 1];
    return out;
  }
  function ghostAt(t) {
    const g = G.ghost; const n = g.length / 3;
    const f = t * GHOST_HZ; let i = Math.floor(f);
    if (i >= n - 1) return null;   // Geist ist schon im Ziel dieser Runde
    const k = f - i, a = i * 3, b = a + 3;
    let dh = g[b + 2] / 100 - g[a + 2] / 100; if (dh > Math.PI) dh -= 2 * Math.PI; if (dh < -Math.PI) dh += 2 * Math.PI;
    return { x: (g[a] + (g[b] - g[a]) * k) / 10, y: (g[a + 1] + (g[b + 1] - g[a + 1]) * k) / 10, h: g[a + 2] / 100 + dh * k };
  }
  /* Zeit des Geists an derselben Stelle der Runde → Abstand in Sekunden */
  function ghostDelta() {
    const gs = G.gS; if (!gs || G.lapT < 1 || G.s > LAY.L - 5) return null;
    let lo = 0, hi = gs.length - 1;
    if (gs[hi] < G.s) return null;
    while (lo < hi) { const m = (lo + hi) >> 1; if (gs[m] < G.s) lo = m + 1; else hi = m; }
    return G.lapT - lo / GHOST_HZ;
  }

  /* ---------- Bedienung: Lenken, Gas, Bremse ----------
     Daumen: links das Lenkfeld (stufenlos, Mitte = geradeaus), rechts Bremse und Gas nebeneinander.
     Neigen: linke Hälfte = Bremse, rechte Hälfte = Gas. Nur die unteren zwei Drittel des
     Spielfelds zählen, damit Finger am oberen Rand beim Halten nichts auslösen. */
  const ZONE_Y = 0.35, WHEEL = 0.46, PED = 0.71;   // Grenzen als Anteil; app.css (.spctl) zeichnet dieselben
  const mode = () => (ctrl === 'tilt' && !(G && G.noTilt) ? 'tilt' : 'tap');
  function zoneOf(p) {
    if (p.y < ZONE_Y) return '';
    if (mode() === 'tilt') return p.x < 0.5 ? 'brake' : 'gas';
    return p.x < WHEEL ? 'wheel' : p.x < PED ? 'brake' : 'gas';
  }
  function input() {
    if (testIn) return testIn;
    const r = { gas: false, brake: false, steer: 0 };
    touches.forEach(p => {
      const z = p.wheel ? 'wheel' : zoneOf(p);   // wer am Lenkfeld angefangen hat, lenkt weiter
      if (z === 'gas') r.gas = true; else if (z === 'brake') r.brake = true;
      else if (z === 'wheel') r.steer = wheelSteer(p.x);
    });
    if (mode() === 'tilt') r.steer = tiltSteer(tilt === null ? 0 : tilt - G.zero);
    if (r.brake) r.gas = false;   // Bremse geht vor
    return r;
  }
  const clamp1 = v => Math.max(-1, Math.min(1, v));
  /* Mitte ruhig, außen voll: kleine Bewegungen lenken fein, das hilft bei hohem Tempo */
  const curve = v => Math.sign(v) * Math.pow(Math.min(1, Math.abs(v)), 1.4);
  function wheelSteer(x) {
    const d = (x - WHEEL / 2) / (WHEEL / 2 * 0.7);
    return curve(Math.abs(d) < 0.1 ? 0 : clamp1(d));
  }
  function tiltSteer(deg) { return Math.abs(deg) < 2 ? 0 : curve(clamp1((deg - Math.sign(deg) * 2) / 20)); }
  /* Seitliche Neigung in Grad aus den Lagewinkeln, für jede Haltung: Anteil der Schwerkraft quer zum
     Bildschirm. Flach gehalten = Kippen, aufrecht = Drehen wie ein Lenkrad. (Bis 2.18.1 zählte nur
     gamma, das stimmt nur bei flachem Handy.) ang = Drehung des Bildschirms. */
  function lean(beta, gamma, ang) {
    const b = beta * Math.PI / 180, g = gamma * Math.PI / 180;
    const dx = Math.cos(b) * Math.sin(g), dy = -Math.sin(b);   // Schwerkraft in Geräteachsen (rechts, oben)
    const a = ((ang % 360) + 360) % 360;
    const q = a === 90 ? -dy : a === 270 ? dy : a === 180 ? -dx : dx;
    return Math.asin(clamp1(q)) * 180 / Math.PI;
  }
  /* Beim Neigen den Bildschirm nicht mitdrehen lassen (MainActivity.lockRotation, seit 2.18.2) */
  function lockTurn(on) {
    try { if (window.Android && Android.lockRotation) Android.lockRotation(!!on && ctrl === 'tilt'); } catch (e) {}
  }
  /* Während der Fahrt (beide Lenkarten) gehört Wischen vom Rand im Bedienfeld dem Spiel, sonst wirft die
     Zurück-Geste den Fahrer aus dem Rennen (MainActivity.guardEdges, ab Android 10) */
  function guardEdges(on) {
    try { if (window.Android && Android.guardEdges) Android.guardEdges(!!on); } catch (e) {}
  }
  function showCtl() { const c = $s('sp_ctl'); c.hidden = false; c.classList.toggle('tilt', mode() === 'tilt'); }
  function hideCtl() { $s('sp_ctl').hidden = true; }
  function drawCtl() {
    const i = input();
    $s('sp_gas').classList.toggle('on', i.gas); $s('sp_brk').classList.toggle('on', i.brake);
    $s('sp_knob').style.left = (50 + clamp1(i.steer) * 36) + '%';
  }
  function physics(dt) {
    const inp = input(), gas = inp.gas;
    G.steer += (inp.steer - G.steer) * Math.min(1, dt * 10);
    const pr = project(LAY.pts, G, G.seg);
    G.seg = pr.i;
    const off = pr.d > HALF + KERB;
    G.off = off;
    if (off) G.grass += dt;
    const vmax = off ? VGRASS : VMAX;
    if (gas) G.v += ACC * Math.max(0, 1 - G.v / vmax) * dt;
    else G.v -= (inp.brake ? BRAKE : COAST) * dt;
    if (G.v > vmax) G.v -= (off ? 20 : ROLL) * dt;   // auch: Kart rollt nach Grasausflug aus
    if (G.v < 0) G.v = 0;
    // Kurvenradius wächst mit dem Tempo: schnelle Kurven verlangen Bremsen
    const R = 5 + G.v * 0.32;
    G.h += G.steer * (G.v / R) * dt;
    G.x += Math.cos(G.h) * G.v * dt; G.y += Math.sin(G.h) * G.v * dt;
    // Fortschritt, Sektoren und Runden
    const prevS = G.s; G.s = pr.s;
    const L = LAY.L;
    if (G.s > L * 0.3 && G.s < L * 0.7) G.half = true;
    // unsichtbare Kontrollpunkte bei 10 %, 20 % … 90 %: nur wer alle durchfährt, hat eine gültige Runde
    // (verhindert Abkürzen durchs Infield und Umdrehen – auch auf Strecken ohne Sektoren)
    const ck = Math.round(G.s / (L / 10));
    if (ck >= 1 && ck <= 9 && Math.abs(G.s - ck * L / 10) < 12) G.cp |= 1 << ck;
    G.lapT += dt; G.raceT += dt;
    if (G.nextSec < LAY.secS.length && prevS < LAY.secS[G.nextSec] && G.s >= LAY.secS[G.nextSec] && G.s - prevS < 30) {
      G.cur.push(G.lapT - G.secStart); G.secStart = G.lapT; G.nextSec++;
      Snd.sector();
      renderSecRows();
    }
    // Ziellinie: von hinten (Ende der Linie) nach vorn (Anfang), nur nach der Rundenhälfte
    if (G.half && prevS > L - 40 && G.s < 40) lapDone();
    // Geist der laufenden Runde aufzeichnen
    if (!G.rec.length) G.rec.push(Math.round(G.x * 10), Math.round(G.y * 10), Math.round(G.h * 100));
    G.recAcc += dt;
    while (G.recAcc >= 1 / GHOST_HZ) { G.recAcc -= 1 / GHOST_HZ; G.rec.push(Math.round(G.x * 10), Math.round(G.y * 10), Math.round(G.h * 100)); }
  }
  function lapDone() {
    const lap = G.lapT;
    const last = G.lap + 1 >= LAPS;   // letzte Runde: statt Gong spielt die Zielfanfare
    // Kontrollpunkt oder Sektorgrenze ausgelassen (abgekürzt/umgedreht): Runde zählt, aber nicht als Bestzeit,
    // und das Rennen bekommt keine Rennzeit
    if (G.nextSec < LAY.secS.length || G.cp !== 0x3FE) {
      G.laps.push({ t: lap, sec: [], cls: '', scls: [], cut: true });
      flash('Abgekürzt – zählt nicht als Bestzeit');
      Snd.cut();
      G.rec = []; G.lap++; G.lapT = 0; G.secStart = 0; G.nextSec = 0; G.half = false; G.cp = 0; G.cur = []; G.recAcc = 0;
      renderSecRows();
      if (G.lap >= LAPS) finish();
      return;
    }
    G.cur.push(lap - G.secStart);
    const secs = G.cur.slice(0, G.nsec);
    G.laps.push({ t: lap, sec: secs, cls: lapCls(lap), scls: secs.map((v, i) => secCls(v, i)) });
    // Farben gelten gegen die Bestwerte VOR dieser Runde, danach Bestwerte nachziehen
    secs.forEach((v, i) => { G.pbSec[i] = Math.min(G.pbSec[i], v); G.obSec[i] = Math.min(G.obSec[i], v); });
    const rec = G.rec; G.rec = [];
    if (lap < G.pbLap) {
      G.pbLap = lap; G.newBest = true;
      // gleich speichern: Bestzeit bleibt auch, wenn das Rennen abgebrochen wird
      G.save = (G.save || Promise.resolve()).then(() => saveBest(lap, secs, rec)).catch(() => toast('Bestzeit nicht gespeichert – Speicher voll?'));
      flash('Neue Bestzeit!');
      if (!last) Snd.best();
    } else if (!last) Snd.lap();
    G.obLap = Math.min(G.obLap, lap);
    // Online-Bestenliste (cloud.js): nur wenn eingeschaltet, nur vom Fahrer dieses Kontos; lädt nur eine bessere Zeit hoch
    if (window.Cloud && countsOnline(G.drv, G.owner)) {
      const g = G, nr = g.lap;   // die Meldung gehört zu dieser Fahrt, auch wenn sie erst nach dem Ziel ankommt
      Cloud.gameLap(TRK, LAY, lap, secs, g.drv, d => countsOnline(d, g.owner)).then(m => {
        if (!m || nr < g.newsLap) return;
        g.news = m; g.newsLap = nr; if (G === g) paintNews();
      }).catch(e => console.warn('Bestenliste', e));
    }
    G.lap++; G.lapT = 0; G.secStart = 0; G.nextSec = 0; G.half = false; G.cp = 0; G.cur = []; G.recAcc = 0;
    renderSecRows();
    if (G.lap >= LAPS) finish();
  }
  function lapCls(v) { return v < G.obLap ? 'ob' : v < G.pbLap ? 'pb' : ''; }
  function secCls(v, i) { return v < G.obSec[i] ? 'ob' : v < G.pbSec[i] ? 'pb' : ''; }
  async function saveBest(lap, secs, ghost) {
    const track = TRK.id, drv = G.drv, sig = G.sig;   // vor dem await festhalten
    const k = recKey(track, drv);
    const ex = await DB.get('meta', k);
    const old = ex && validRec(ex.v) ? ex.v : null;
    // gleiche Streckenform: nur eine schnellere Runde ersetzt die Bestzeit; neue Form (Layout ersetzt): neue Bestzeit
    if (old && old.sig === sig && old.best <= lap) return;
    const v = { track, driver: drv, best: +lap.toFixed(3), sec: secs.map(x => +x.toFixed(3)),
      race: old && old.sig === sig ? old.race || null : null, ghost, sig, date: todayISO() };
    await DB.put('meta', { k, v });
  }
  async function finish() {
    G.phase = 'end';
    touches.clear(); listenTilt(false); lockTurn(false); guardEdges(false); hideCtl();
    // Fanfare nur, wenn die letzte Runde zählt (sonst läuft schon das Abgekürzt-Brummen)
    const lastCut = G.laps.length && G.laps[G.laps.length - 1].cut;
    Snd.engineStop(0.8); if (!lastCut) Snd.finish();
    setTimeout(() => { if (!G || G.phase === 'end') Snd.pause(); }, 2500);   // nach dem Ausklingen schlafen legen
    const g = G;
    const total = g.laps.reduce((a, l) => a + l.t, 0);
    const cut = g.laps.some(l => l.cut);
    const k = recKey(TRK.id, g.drv);
    let raceBest = false;
    try {
      if (g.save) await g.save;   // eben erzielte Bestzeit erst fertig speichern, dann die Rennzeit dazu
      const ex = await DB.get('meta', k);
      if (!cut && ex && validRec(ex.v) && ex.v.sig === g.sig && (!ex.v.race || total < ex.v.race)) {
        raceBest = !!ex.v.race; ex.v.race = +total.toFixed(3); await DB.put('meta', ex);
      }
    } catch (e) { toast('Rennzeit nicht gespeichert'); }
    awake(false);
    refreshTile();
    if (G !== g) return;   // inzwischen verlassen oder neu gestartet
    showEnd(total, raceBest);
  }
  function showEnd(total, raceBest) {
    sndBtn();
    $s('sp_end').hidden = false; $s('sp_hud').hidden = true; $s('sp_flash').hidden = true; clearTimeout(flashT);
    $s('sp_etitle').textContent = G.newBest ? 'Neue Bestzeit!' : 'Im Ziel!';
    $s('sp_etotal').textContent = fmtT(total);
    $s('sp_esub').textContent = G.laps.some(l => l.cut) ? LAPS + ' Runden · abgekürzt, darum keine Rennzeit gespeichert'
      : raceBest ? 'Schnellstes Rennen über ' + LAPS + ' Runden' : LAPS + ' Runden';
    const list = $s('sp_elaps'); list.innerHTML = '';
    list.appendChild(secTable(true));
    if (G.grass > 3) list.appendChild(el('div', 'hint', 'Tipp: ' + Math.round(G.grass) + ' s im Gras. Vor der Kurve kurz bremsen, dann bleibst du auf dem Asphalt.'));
    const nw = el('div', 'hint'); nw.id = 'sp_enews'; nw.setAttribute('role', 'status'); list.appendChild(nw); paintNews();
    if (window.Cloud && Cloud._state().leaderboard && !countsOnline(G.drv, G.owner)) list.appendChild(el('div', 'hint', 'Online zählen auf diesem Handy nur die Runden von ' + G.owner + '.'));
  }

  // Meldung der Online-Bestenliste: erst im Zielbild, nicht mitten in der Fahrt
  function paintNews() { const n = $s('sp_enews'); if (n && G.phase === 'end') { n.textContent = G.news; n.hidden = !G.news; } }

  /* ---------- Anzeige ---------- */
  function fmtLapRaw(v) { return String(fmtLap(v)).replace('.', ','); }
  function fmtT(v) { return fmtLapRaw(v * FAC); }   // Spielzeit -> angezeigte (echte) Zeit
  function secTable(all) {
    const n = G.nsec, box = el('div', 'wsec spsec' + (all ? ' end' : '') + (G.nsec > 4 ? ' many' : ''));
    // im Spiel-HUD knapp (eine Nachkommastelle), im Ziel genau
    const fs = all ? fmtT : (v => (v * FAC).toFixed(1).replace('.', ','));
    const cols = 'grid-template-columns:var(--sl) repeat(' + n + ',minmax(0,1fr)) var(--sr)';   // Randspalten je Breite: app.css, passt sich beim Drehen an
    if (n > 1) {
      const h = el('div', 'wrow'); h.style.cssText = cols; h.appendChild(el('span', 'wh', ''));
      for (let i = 0; i < n; i++) h.appendChild(el('span', 'wh', 'S' + (i + 1)));
      h.appendChild(el('span', 'wh', 'Runde')); box.appendChild(h);
    }
    const rows = G.laps.map((l, i) => ({ n: i + 1, l }));
    if (!all && G.phase === 'race' && G.lap < LAPS) rows.push({ n: G.lap + 1, l: null });
    rows.forEach(r => {
      const row = el('div', 'wrow'); row.style.cssText = n > 1 ? cols : 'grid-template-columns:var(--sl) 1fr';
      row.appendChild(el('span', 'wlab', 'R' + r.n));
      if (r.l && r.l.cut) {
        const c = el('b', 'cut', 'abgekürzt'); if (n > 1) c.style.gridColumn = 'span ' + n; row.appendChild(c);
      } else if (n > 1) for (let i = 0; i < n; i++) {
        const v = r.l ? r.l.sec[i] : G.cur[i];
        const b = el('b', v !== undefined ? (r.l ? r.l.scls[i] : secCls(v, i)) : '', v !== undefined ? fs(v) : '–');
        row.appendChild(b);
      }
      row.appendChild(el('b', 'lap ' + (r.l ? r.l.cls : ''), r.l ? fmtT(r.l.t) : '…'));
      box.appendChild(row);
    });
    return box;
  }
  function renderSecRows() { const h = $s('sp_secs'); h.innerHTML = ''; h.appendChild(secTable(false)); }
  let flashT = 0;
  function flash(msg) { const f = $s('sp_flash'); f.textContent = msg; f.hidden = false; clearTimeout(flashT); flashT = setTimeout(() => { f.hidden = true; }, 1600); }
  let hudT = 0;
  function hud() {
    $s('sp_lap').textContent = 'Runde ' + Math.min(G.lap + 1, LAPS) + '/' + LAPS;
    $s('sp_time').textContent = G.phase === 'count' ? '0,0' : fmtT(G.lapT).replace(/(\d)\d\d$/, '$1');
    const d = G.phase === 'race' ? ghostDelta() : null;
    const de = $s('sp_delta');
    if (d === null || !isFinite(d)) { de.textContent = ''; de.className = 'spdelta'; }
    else { de.textContent = (d <= 0 ? '−' : '+') + fmtT(Math.abs(d)).replace(/(\d)\d\d$/, '$1'); de.className = 'spdelta ' + (d <= 0 ? 'ahead' : 'behind'); }
    $s('sp_speed').textContent = Math.round(G.v * 3.6) + ' km/h';
  }

  /* ---------- Zeichnen ---------- */
  let cvs = null, ctx = null, grassPat = null, mini = null, trackPath = null, secMarks = [];
  function setupCanvas() {
    cvs = $s('sp_cv'); ctx = cvs.getContext('2d');
    // Mähstreifen im Gras: 8 m breit, in Weltkoordinaten (bewegen sich mit der Strecke)
    const pc = document.createElement('canvas'); pc.width = 16; pc.height = 16;
    const pg = pc.getContext('2d'); pg.fillStyle = '#2f7d3b'; pg.fillRect(0, 0, 16, 16); pg.fillStyle = '#358a42'; pg.fillRect(0, 0, 8, 16);
    grassPat = ctx.createPattern(pc, 'repeat');
  }
  function buildPaths() {
    trackPath = new Path2D();
    LAY.pts.forEach((p, i) => i ? trackPath.lineTo(p.x, p.y) : trackPath.moveTo(p.x, p.y));
    trackPath.closePath();
    // Linien quer zur Fahrbahn: Start/Ziel und Sektorgrenzen
    secMarks = [0].concat(LAY.secS).map(s => {
      const i = Math.floor(s / STEP) % LAY.pts.length, a = LAY.pts[i], b = LAY.pts[(i + 1) % LAY.pts.length];
      const h = Math.atan2(b.y - a.y, b.x - a.x);
      return { x: a.x, y: a.y, h };
    });
    // Übersichtskarte einmal vorzeichnen
    const xs = LAY.pts.map(p => p.x), ys = LAY.pts.map(p => p.y);
    const minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs), minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
    const S = 96, sc = (S - 12) / Math.max(maxX - minX, maxY - minY);
    const mc = document.createElement('canvas'); const dpr = Math.min(2, window.devicePixelRatio || 1);
    mc.width = S * dpr; mc.height = S * dpr;
    const m = mc.getContext('2d'); m.scale(dpr, dpr);
    const ox = (S - (maxX - minX) * sc) / 2 - minX * sc, oy = (S - (maxY - minY) * sc) / 2 - minY * sc;
    m.fillStyle = 'rgba(11,26,44,.72)'; roundRect(m, 0, 0, S, S, 12); m.fill();
    m.strokeStyle = '#cfd8e3'; m.lineWidth = 3; m.lineJoin = 'round'; m.beginPath();
    LAY.pts.forEach((p, i) => i ? m.lineTo(ox + p.x * sc, oy + p.y * sc) : m.moveTo(ox + p.x * sc, oy + p.y * sc));
    m.closePath(); m.stroke();
    mini = { c: mc, S, sc, ox, oy };
  }
  function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function fitCanvas() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cvs.clientWidth, h = cvs.clientHeight;
    if (cvs.width !== Math.round(w * dpr) || cvs.height !== Math.round(h * dpr)) { cvs.width = Math.round(w * dpr); cvs.height = Math.round(h * dpr); }
    return { w, h, dpr };
  }
  function drawWorld(cx, cy, rot, z, w, h, dpr) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#2f7d3b'; ctx.fillRect(0, 0, w, h);
    ctx.translate(cx, cy); ctx.rotate(rot); ctx.scale(z, z);
    return true;
  }
  function drawTrack(fx, fy, R) {
    R = R || 400;
    ctx.fillStyle = grassPat; ctx.fillRect(fx - R, fy - R, 2 * R, 2 * R);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Randstreifen rot/weiß, darauf Asphalt, dünne weiße Randlinie
    ctx.lineWidth = 2 * (HALF + KERB); ctx.strokeStyle = '#d93a2b'; ctx.setLineDash([]); ctx.stroke(trackPath);
    ctx.strokeStyle = '#f4f4f4'; ctx.setLineDash([2, 2]); ctx.lineCap = 'butt'; ctx.stroke(trackPath);
    ctx.setLineDash([]); ctx.lineCap = 'round';
    ctx.lineWidth = 2 * HALF + 0.5; ctx.strokeStyle = '#e8e8e8'; ctx.stroke(trackPath);
    ctx.lineWidth = 2 * HALF - 0.3; ctx.strokeStyle = '#43474f'; ctx.stroke(trackPath);
    // Start/Ziel als Schachbrett, Sektorgrenzen als gelbe Linie
    secMarks.forEach((m, k) => {
      ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(m.h);
      if (k === 0) {
        for (let r = 0; r < 2; r++) for (let c = -HALF; c < HALF; c++) {
          ctx.fillStyle = ((r + c + 10) % 2) ? '#111' : '#fff'; ctx.fillRect(r - 1, c, 1, 1);
        }
      } else { ctx.fillStyle = 'rgba(255,214,10,.85)'; ctx.fillRect(-0.3, -HALF, 0.6, 2 * HALF); }
      ctx.restore();
    });
  }
  /* Kart von oben – nach der Kart-Skizze der App (app.js, kartSvg): gleiche Geometrie
     (Frontverkleidung, Rahmen, Achsschenkel, Hinterachse, Sitz, Lenkrad, Seitenkästen,
     Heckschutz, Kettenrad), hier farbig gefüllt und mit Fahrerhelm. Einmal als Bild
     vorgezeichnet (schnell, und der Geist wird gleichmäßig halbdurchsichtig).
     Skizzen-Einheiten: Front oben (y klein), Länge 58…370 = echte 1,85 m. */
  const KU = 1.85 / 312;          // Meter je Skizzen-Einheit
  const KVIS = 2.4;               // zur Lesbarkeit größer gezeichnet (Kinder, kleiner Bildschirm)
  const KR = 0.6;                 // Bildpunkte je Skizzen-Einheit im Vorratsbild
  const sprites = {};
  function kartSprite(ghost) {
    const key = ghost ? 'g' : 'k';
    if (sprites[key]) return sprites[key];
    const c = document.createElement('canvas'); c.width = Math.ceil(330 * KR); c.height = Math.ceil(240 * KR);
    const k = c.getContext('2d');
    // Skizze (x nach rechts, y nach hinten) -> Bild (Front zeigt nach rechts)
    k.setTransform(0, KR, -KR, 0, 375 * KR, -60 * KR);
    const C = ghost
      ? { tire: '#e6eef8', tread: '#c3d2e6', body: '#cfe0f5', body2: '#b3cbea', frame: '#ffffff', floor: '#dfe9f6', seat: '#a9bfdc', helm: '#ffffff', visor: '#8fb0d8', stripe: '#cfe0f5' }
      : { tire: '#16181c', tread: '#3a3f48', body: '#f2690c', body2: '#c24e00', frame: '#cfd8e3', floor: '#2b313a', seat: '#14304f', helm: '#f7f8fa', visor: '#14304f', stripe: '#f2690c' };
    k.lineCap = 'round'; k.lineJoin = 'round';
    // Achsen
    k.strokeStyle = C.frame; k.lineWidth = 10;
    k.beginPath(); k.moveTo(104, 320); k.lineTo(256, 320); k.moveTo(122, 118); k.lineTo(238, 118); k.stroke();
    // Räder (Positionen wie in der Skizze), mit Profilrillen
    [[98, 92, 24, 52], [238, 92, 24, 52], [72, 290, 32, 60], [256, 290, 32, 60]].forEach(([x, y, w, h]) => {
      k.fillStyle = C.tire; roundRect(k, x, y, w, h, 6); k.fill();
      k.strokeStyle = C.tread; k.lineWidth = 3; k.beginPath();
      for (let ty = y + 8; ty < y + h - 4; ty += 10) { k.moveTo(x + 5, ty); k.lineTo(x + w - 5, ty); }
      k.stroke();
    });
    // Bodenblech im Rahmen, Rahmenrohre
    k.fillStyle = C.floor; k.beginPath(); k.moveTo(150, 96); k.lineTo(210, 96); k.lineTo(222, 300); k.lineTo(138, 300); k.closePath(); k.fill();
    k.strokeStyle = C.frame; k.lineWidth = 9; k.stroke();
    // Seitenkästen (in der Skizze die Linien bei x 112/248)
    k.fillStyle = C.body; roundRect(k, 98, 212, 28, 84, 12); k.fill(); roundRect(k, 234, 212, 28, 84, 12); k.fill();
    // Frontverkleidung und Heckschutz
    k.beginPath(); k.moveTo(132, 58); k.quadraticCurveTo(180, 34, 228, 58); k.lineTo(222, 84); k.quadraticCurveTo(180, 72, 138, 84); k.closePath(); k.fill();
    k.fillStyle = C.body2; roundRect(k, 118, 360, 124, 22, 11); k.fill();
    k.strokeStyle = C.frame; k.lineWidth = 6; k.beginPath(); k.moveTo(150, 300); k.lineTo(140, 362); k.moveTo(210, 300); k.lineTo(220, 362); k.stroke();
    // Kettenrad
    k.fillStyle = C.frame; k.beginPath(); k.arc(200, 320, 12, 0, Math.PI * 2); k.fill();
    // Sitz, Lenkrad mit Lenksäule
    k.fillStyle = C.seat; roundRect(k, 152, 216, 56, 74, 16); k.fill();
    k.strokeStyle = C.seat; k.lineWidth = 7; k.beginPath(); k.arc(180, 176, 20, 0, Math.PI * 2); k.moveTo(180, 156); k.lineTo(180, 124); k.stroke();
    // Fahrer: Schultern, Helm mit Streifen und Visier nach vorn
    k.fillStyle = C.seat; k.beginPath(); k.ellipse(180, 236, 40, 18, 0, 0, Math.PI * 2); k.fill();
    k.fillStyle = C.helm; k.beginPath(); k.arc(180, 222, 26, 0, Math.PI * 2); k.fill();
    k.fillStyle = C.stripe; k.fillRect(174, 197, 12, 50);
    k.fillStyle = C.visor; k.beginPath(); k.ellipse(180, 204, 19, 8, 0, 0, Math.PI * 2); k.fill();
    sprites[key] = c;
    return c;
  }
  function drawKart(x, y, h, ghost) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(h);
    ctx.globalAlpha = ghost ? 0.5 : 1;
    const u = KU * KVIS;
    // Bild: Front bei Skizzen-y 45, Mitte bei y 230 -> 145 Einheiten hinter der Mitte beginnt das Heck
    ctx.drawImage(kartSprite(ghost), -145 * u, -120 * u, 330 * u, 240 * u);
    ctx.restore();
  }
  function drawMini(w) {
    if (!mini) return;
    const x0 = w - mini.S - 10, y0 = 10;
    ctx.drawImage(mini.c, x0, y0, mini.S, mini.S);
    const dot = (x, y, c, r) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x0 + mini.ox + x * mini.sc, y0 + mini.oy + y * mini.sc, r, 0, Math.PI * 2); ctx.fill(); };
    const s0 = secMarks[0]; dot(s0.x, s0.y, '#ffffff', 2.5);
    if (G && G.ghost && G.phase === 'race') { const g = ghostAt(G.lapT); if (g) dot(g.x, g.y, 'rgba(188,211,240,.9)', 3.5); }
    if (G) dot(G.x, G.y, '#f2690c', 4.5);
  }
  function render() {
    const { w, h, dpr } = fitCanvas();
    // Kamera: Kart unten in der Mitte, Fahrtrichtung zeigt nach oben; bei Tempo etwas weiter heraus
    let dh = G.h - G.cam; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
    G.cam += dh * 0.18;
    const z = Math.min(w, h) / 46 * (1 - 0.22 * Math.min(1, G.v / VMAX));
    drawWorld(w / 2, h * 0.68, -Math.PI / 2 - G.cam, z, w, h, dpr);
    ctx.translate(-G.x, -G.y);
    drawTrack(G.x, G.y);
    if (G.ghost && G.phase === 'race') { const g = ghostAt(G.lapT); if (g) drawKart(g.x, g.y, g.h, true); }
    drawKart(G.x, G.y, G.h, false);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawMini(w);
    if (G.phase === 'count') drawLights(w, h);
    if (LAY.osm) {   // ODbL-Namensnennung bleibt auch während der Fahrt sichtbar
      ctx.font = '10px system-ui,sans-serif'; ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,.8)';
      const c = $s('sp_ctl');   // über den Pedalen, nicht darunter
      ctx.fillText('© OpenStreetMap-Mitwirkende', w - 8, (c.hidden ? h : c.offsetTop) - 8); ctx.textAlign = 'left';
    }
  }
  /* Startampel: drei Lichter gehen nacheinander an, dann „Los!“ */
  function drawLights(w, h) {
    const n = Math.ceil(G.count - 0.2), on = 4 - n; const y = h * 0.3;
    ctx.fillStyle = 'rgba(11,26,44,.8)'; roundRect(ctx, w / 2 - 96, y - 34, 192, 68, 34); ctx.fill();
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = n <= 0 ? '#34c759' : i < on ? '#ff453a' : '#3a4a60';
      ctx.beginPath(); ctx.arc(w / 2 - 56 + i * 56, y, 20, 0, Math.PI * 2); ctx.fill();
    }
  }
  /* Vorschau im Startbildschirm: ganze Strecke, Start/Ziel markiert */
  function drawPreview() {
    if (!cvs) setupCanvas();
    buildPaths();
    const { w, h, dpr } = fitCanvas();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#2f7d3b'; ctx.fillRect(0, 0, w, h);
    const xs = LAY.pts.map(p => p.x), ys = LAY.pts.map(p => p.y);
    const minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs), minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
    // nur die freie Fläche über dem Startfeld nutzen
    const panel = $s('sp_start'), free = panel && !panel.hidden && panel.offsetTop > 120 ? panel.offsetTop : h;
    const z = Math.min((w - 32) / (maxX - minX + 16), (free - 32) / (maxY - minY + 16));
    ctx.translate(w / 2, free / 2); ctx.scale(z, z); ctx.translate(-(minX + maxX) / 2, -(minY + maxY) / 2);
    drawTrack((minX + maxX) / 2, (minY + maxY) / 2, Math.max(maxX - minX, maxY - minY) + 200);
    const p0 = LAY.pts[0], p1 = LAY.pts[1];
    drawKart(p0.x, p0.y, Math.atan2(p1.y - p0.y, p1.x - p0.x), false);
  }

  function frame(ts) {
    if (!G) return;
    raf = requestAnimationFrame(frame);
    if (lastFrame && ts - lastFrame < 1000 / FPS - 2) return;   // höchstens 30 Bilder/s
    let dt = lastFrame ? (ts - lastFrame) / 1000 : 0; lastFrame = ts;
    if (dt > 0.1) dt = 0.1;   // nach Hängern nicht durch die Wiese springen
    if (G.phase === 'count') {
      G.count -= dt;
      // Startampel: Piepton je Licht, hoher Ton bei Grün (gleiche Rechnung wie drawLights)
      const n = Math.ceil(G.count - 0.2);
      if (n !== G.lights) { G.lights = n; if (n > 0) Snd.light(); else Snd.go(); }
      // Haltung beim Start = geradeaus (gleitend über den Countdown; grobe Schräglage zählt nur bis 15°)
      if (tilt !== null) G.zero += (Math.max(-15, Math.min(15, tilt)) - G.zero) * Math.min(1, dt * 4);
      if (G.count <= 0) { G.phase = 'race'; flash('Los!'); renderSecRows(); }
    } else if (G.phase === 'race') {
      G.acc += dt;
      while (G.acc >= SIM && G.phase === 'race') { G.acc -= SIM; physics(SIM); }
    }
    if (G.phase !== 'end') drawCtl();
    if (G.phase !== 'end') Snd.update(G.v, input().gas, G.steer, !!G.off, G.phase === 'race');
    render();
    if (ts - hudT > 90) { hudT = ts; if (G.phase !== 'end') hud(); }
    if (G.phase === 'end') { cancelAnimationFrame(raf); raf = 0; }   // Ziel: kein Zeichnen mehr im Hintergrund
  }

  /* ---------- Eingaben ---------- */
  function onDown(e) {
    if (!G || G.phase === 'end') return;
    e.preventDefault();
    try { cvs.setPointerCapture(e.pointerId); } catch (x) {}
    const p = at(e); p.wheel = zoneOf(p) === 'wheel';
    touches.set(e.pointerId, p);
  }
  function at(e) { const r = cvs.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; }
  function onMove(e) { const o = touches.get(e.pointerId); if (o) touches.set(e.pointerId, Object.assign(at(e), { wheel: o.wheel })); }
  function onUp(e) { touches.delete(e.pointerId); }
  function onTilt(e) {
    if (typeof e.gamma !== 'number' || typeof e.beta !== 'number') return;
    tiltSeen = Date.now();
    const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    tilt = lean(e.beta, e.gamma, ang);
  }
  function listenTilt(on) {
    window.removeEventListener('deviceorientation', onTilt);
    tilt = null;
    if (on) {
      window.addEventListener('deviceorientation', onTilt);
      tiltSeen = 0;
      setTimeout(() => { if (G && G.phase !== 'end' && ctrl === 'tilt' && !tiltSeen) { G.noTilt = true; touches.clear(); showCtl(); flash('Neigen geht hier nicht – lenke mit dem Daumen'); } }, 1500);
    }
  }
  // Rennen pausieren, wenn die App in den Hintergrund geht
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) Snd.pause();   // im Hintergrund nie Motorgeräusch
    // zurück in der App: Bestenliste neu holen (jemand anderes kann inzwischen gefahren sein)
    if (!document.hidden && startOpen()) {
      const i = $s('sp_drv'); if (DRV !== null && i === document.activeElement) DRV = i.value.trim().slice(0, 40);   // halb getippter Name bleibt
      renderStart();
    }
    if (document.hidden && G && G.phase !== 'end') { touches.clear(); if (raf) cancelAnimationFrame(raf); raf = 0; }
    else if (!document.hidden && G && G.phase !== 'end' && !raf) { Snd.resume(); lastFrame = 0; raf = requestAnimationFrame(frame); }
  });

  function bind() {
    if (!$s('sp_cv')) return;
    setupCanvas();
    cvs.addEventListener('pointerdown', onDown);
    cvs.addEventListener('pointermove', onMove);
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => cvs.addEventListener(t, onUp));
    cvs.addEventListener('contextmenu', e => e.preventDefault());
    $s('sp_go').onclick = () => { Snd.unlock(); startRace().catch(e => toast('Start nicht möglich: ' + (e && e.message || 'Fehler'))); };
    $s('sp_again').onclick = () => { Snd.unlock(); startRace().catch(e => toast('Start nicht möglich: ' + (e && e.message || 'Fehler'))); };
    $s('sp_back').onclick = () => { stop(); renderStart(); };
    $s('sp_ctap').onclick = () => setCtrl('tap');
    $s('sp_ctilt').onclick = () => setCtrl('tilt');
    $s('sp_son').onclick = () => setSnd(true);
    $s('sp_soff').onclick = () => setSnd(false);
    // Lautsprecher-Knopf während der Fahrt: eigener Finger, darf kein Gas geben
    const sb = $s('sp_snd');
    sb.addEventListener('pointerdown', e => e.stopPropagation());
    sb.onclick = () => { setSnd(!sndOn); if (sndOn && G && G.phase !== 'end') Snd.engineStart(); };
    $s('sp_drv').addEventListener('change', e => { DRV = e.target.value.trim().slice(0, 40); renderStart(); });
    window.addEventListener('resize', () => { if (startOpen()) drawPreview(); });
    // Netz wieder da: Liste laden und offline gefahrene Bestzeit nachreichen (nur die Liste, ein halb getippter Name bleibt)
    window.addEventListener('online', async () => {
      if (!startOpen()) return;
      const trk = TRK, names = await gameDrivers();
      if (startOpen() && TRK === trk) loadBoard(names);
    });
  }

  /* ---------- Kachel in der Streckenansicht ---------- */
  async function renderTile(trackId) {
    const host = $s('t_game'); if (!host) return;
    host.innerHTML = ''; host.hidden = true;
    const t = (typeof TRACKS !== 'undefined' ? TRACKS : []).find(x => x.id === trackId);
    const lay = layoutFor(t);
    if (!lay) return;
    host.hidden = false;
    const b = el('button', 'sptile'); b.type = 'button';
    // Fahne: Pfad aus Feather Icons „flag“ (MIT-Lizenz), wie das Zahnrad oben
    b.insertAdjacentHTML('beforeend', '<svg class="ic spflag" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>');
    const tx = el('span', 'sptx');
    tx.appendChild(el('b', null, 'Strecke üben'));
    let sub = LAPS + ' Runden auf Zeit – mit Geist';
    try {
      const recs = (await recordsOf(trackId)).filter(r => r.sig === sigOf(lay));
      const me = recs.find(r => r.driver === (DRIVER || '')) || recs.sort((a, c) => a.best - c.best)[0];
      const rf = facFor(t, lay);   // Kachel: Faktor dieser Strecke (nicht der zuletzt geöffneten)
      if (me) sub = 'Bestzeit ' + fmtLapRaw(me.best * (rf ? rf.factor : 1)) + (me.driver ? ' · ' + me.driver : '');
    } catch (e) {}
    tx.appendChild(el('span', null, sub));
    b.appendChild(tx);
    b.appendChild(el('span', 'spchev', '›'));
    b.onclick = () => open(trackId);
    host.appendChild(b);
  }
  let lastTile = null;
  function refreshTile() { if (lastTile) renderTile(lastTile); }

  bind();
  window.Spiel = {
    parseLayout, layoutFor, vmaxOf, _fac: () => FAC, project, validRec, exportRecords, importRecords, remap, recordsOf, open, stop,
    tile: id => { lastTile = id; return renderTile(id); },
    // nur für den Rauchtest: Zustand und ein Rechenschritt
    _state: () => G, _step: (n, opts) => { testIn = Object.assign({ gas: false, brake: false, steer: 0 }, opts); try { for (let i = 0; i < n; i++) { physics(SIM); if (!G || G.phase !== 'race') break; } } finally { testIn = null; } },
    _lean: lean, _input: () => input(), _remove: removeName, _gone: goneNames, _sig: sigOf,
    _start: () => { G.phase = 'race'; renderSecRows(); },
    _sprite: kartSprite,
    _snd: () => Snd._state()
  };
})();
