/* web.js – nur in der Browser-Fassung (von build-web.js vor allen anderen Skripten eingebunden).
   Ersetzt, was sonst die Android-Hülle liefert. window.Android wird bewusst NICHT nachgebaut:
   die App erkennt daran die Hülle und nimmt ohne sie ihre Browser-Wege. */
(function () {
  const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const INSTALLED = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const FLAG = 'kl_web_anmeldung';     // Umleitung zu Google läuft (Zeitpunkt)
  let second = null, waiting = null;   // waiting: nach der Umleitung zurückbekommenes ID-Token

  /* ---------- Google-Anmeldung ----------
     Läuft über eine zweite, flüchtige Firebase-App: sie liefert nur das ID-Token, die Prüfungen in
     cloud.js (anderes Konto, erneute Anmeldung vor dem Löschen) bleiben gültig.
     Browser-Tab: Google-Fenster. iPhone-App vom Home-Bildschirm: Fenster verlieren dort die Verbindung
     zur App, deshalb Umleitung. Die braucht die Anmelde-Hilfsseiten unter der eigenen Adresse (/__/auth/). */
  function helper(f, config) {
    if (second) return second;
    const app = f.A.initializeApp(Object.assign({}, config, LOCAL ? {} : { authDomain: location.host }), 'web-anmeldung');
    second = f.U.initializeAuth(app, { persistence: f.U.inMemoryPersistence, popupRedirectResolver: f.U.browserPopupRedirectResolver });
    second.languageCode = 'de';
    return second;
  }
  const provider = f => { const p = new f.U.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return p; };
  function explain(e) {
    const c = (e && e.code) || '';
    if (/popup-blocked/.test(c)) return new Error('Der Browser hat das Anmeldefenster blockiert. Bitte Pop-ups für diese Seite erlauben und noch einmal tippen.');
    if (/popup-closed|cancelled-popup/.test(c)) return new Error('Anmeldung abgebrochen.');
    if (/unauthorized-domain/.test(c)) return new Error('Diese Adresse ist für die Google-Anmeldung noch nicht freigegeben.');
    if (/internal-error|network-request-failed/.test(c)) return new Error('Google-Anmeldung nicht erreichbar. Bitte Netz und Werbeblocker prüfen und noch einmal versuchen.');
    return e;
  }
  function tokenOf(f, r) {
    const c = r && f.U.GoogleAuthProvider.credentialFromResult(r);
    if (!c || !c.idToken) throw new Error('Google hat keine Anmeldung geliefert.');
    return c.idToken;
  }
  async function googleIdToken(f, config) {
    if (waiting && Date.now() - waiting.t < 4 * 60000) { const t = waiting.tok; waiting = null; return t; }
    const auth = helper(f, config);
    if (INSTALLED && IOS && !LOCAL) {
      localStorage.setItem(FLAG, String(Date.now()));
      try { await f.U.signInWithRedirect(auth, provider(f)); } catch (e) { localStorage.removeItem(FLAG); throw explain(e); }
      return new Promise(() => {});    // die Seite wird gerade verlassen
    }
    // Safari öffnet Fenster nur direkt auf einen Tipp. Bis hierher wurde schon geladen, also noch einmal tippen lassen.
    if (IOS || /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent)) {
      const ok = askSheet('Mit Google anmelden', 'Es öffnet sich ein Fenster von Google.', 'Weiter zu Google');
      const btn = [...document.querySelectorAll('.sheet button')].find(b => b.textContent === 'Weiter zu Google');
      let r = null;
      if (btn) btn.addEventListener('click', () => { r = f.U.signInWithPopup(auth, provider(f)); r.catch(() => {}); }, true);
      if (!(await ok)) throw new Error('Anmeldung abgebrochen.');
      try { return tokenOf(f, await (r || f.U.signInWithPopup(auth, provider(f)))); } catch (e) { throw explain(e); } finally { f.U.signOut(auth).catch(() => {}); }
    }
    try { return tokenOf(f, await f.U.signInWithPopup(auth, provider(f))); } catch (e) { throw explain(e); } finally { f.U.signOut(auth).catch(() => {}); }
  }
  // Rückkehr von der Umleitung
  async function afterRedirect(config) {
    const t = +localStorage.getItem(FLAG) || 0; if (!t) return;
    localStorage.removeItem(FLAG);
    if (Date.now() - t > 15 * 60000) return;
    try {
      await Cloud.loadState();
      const f = await Cloud._fb(), auth = helper(f, config), r = await f.U.getRedirectResult(auth);
      if (!r) { toast('Anmeldung abgebrochen'); return; }
      waiting = { tok: tokenOf(f, r), t: Date.now() };
      f.U.signOut(auth).catch(() => {});
      if (f.auth.currentUser) { infoSheet('Mit Google bestätigt', [], 'Bitte tippe jetzt noch einmal auf das, was du gerade tun wolltest.'); return; }
      const u = await Cloud._signIn();
      infoSheet('Angemeldet' + (u.email ? ' als ' + u.email : ''), [], 'Schalte jetzt unter Einstellungen → Cloud und Bestenliste ein, was du nutzen möchtest.');
    } catch (e) { console.warn('Anmeldung', e); infoSheet('Anmeldung nicht abgeschlossen', [], (explain(e) || {}).message || 'Bitte noch einmal versuchen.'); }
  }
  window.KartLabWeb = { googleIdToken, afterRedirect };

  /* ---------- Neigen im Spiel: iPhone fragt je Start einmal nach Erlaubnis, nur direkt auf einen Tipp ---------- */
  const DOE = window.DeviceOrientationEvent;
  let tiltAsked = false;
  if (DOE && typeof DOE.requestPermission === 'function') document.addEventListener('click', e => {
    const t = e.target.closest && e.target; if (!t || tiltAsked) return;
    let on = false; try { on = localStorage.getItem('kl_spiel_ctrl') === 'tilt'; } catch (x) {}
    if (t.closest('#sp_ctilt') || (on && t.closest('#view-spiel'))) {
      tiltAsked = true;
      DOE.requestPermission().then(r => { if (r !== 'granted') toast('Neigen ist nicht erlaubt – lenke mit dem Daumen'); }).catch(() => { tiltAsked = false; });
    }
  }, true);

  /* ---------- iPhone: auf den Home-Bildschirm ----------
     Safari löscht Daten von Webseiten nach sieben Tagen ohne Nutzung; die App vom Home-Bildschirm hat
     zudem einen eigenen Speicher. Deshalb vor den ersten Eingaben darauf hinweisen. */
  addEventListener('load', () => {
    if (IOS && !INSTALLED && !localStorage.getItem('kl_web_home')) setTimeout(() => {
      infoSheet('KartLab auf den Home-Bildschirm', ['Unten auf „Teilen“ tippen', '„Zum Home-Bildschirm“ wählen', 'KartLab ab dann nur über das neue Symbol öffnen'],
        'Bitte vor den ersten Eingaben: Das Symbol hat einen eigenen Speicher, und Safari kann Daten nach sieben Tagen ohne Nutzung löschen.');
      localStorage.setItem('kl_web_home', '1');
    }, 1200);
  });

  if ('serviceWorker' in navigator) {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => console.warn('Offline-Speicher', e)));
  }
  // Bittet den Browser, die Daten bei Platzmangel nicht von selbst zu löschen
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})();
