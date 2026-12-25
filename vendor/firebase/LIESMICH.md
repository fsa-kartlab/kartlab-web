# Firebase JS SDK (lokal gebündelt)

- Version **13.5.1**, nur `firebase-app.js`, `firebase-auth.js`, `firebase-firestore.js`
  (ES-Module). Lizenz: Apache-2.0 (Kopf jeder Datei).
- Herkunft: offizielle Fertig-Module von `https://www.gstatic.com/firebasejs/13.5.1/`,
  geholt am 21.12.2026. Einzige Änderung: die Importe von `firebase-app.js` zeigen auf
  `./firebase-app.js` statt auf gstatic, und die `sourceMappingURL`-Zeilen sind entfernt.
  Zur Laufzeit wird nichts von einem CDN geladen.
- Prüfsummen der geänderten Dateien: `SHA256SUMS.txt`.
- Nicht enthalten: Analytics, Messaging, Storage.
- Warum nicht per npm + esbuild: Node.js ließ sich auf dem Rechner am 21.12.2026 nicht
  installieren. Sobald Node da ist, kann man auf `npm install firebase` + esbuild umstellen
  (eine Datei, Tree-Shaking, ca. halb so groß).
- **Wartung:** etwa einmal im Jahr auf eine neue Version prüfen (Sicherheitskorrekturen),
  Dateien tauschen, Importe wie oben anpassen, Prüfsummen neu schreiben, Anmeldung und
  Abgleich im Emulator testen.
