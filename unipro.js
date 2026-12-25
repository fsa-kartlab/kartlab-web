/* Unipro-Laptimer (UniGo, Dateiendung .uni) lesen – offline, ohne Fremdsoftware.
   Das Format ist nicht offiziell dokumentiert. Aufbau aus echten Dateien (UniGo, Dez. 2026) ermittelt:
   "UUni" + 4 Byte, danach Blöcke "RECR" + Name(4) + Version(1) + Länge(3, big endian).
     DATE  Jahr(2, ab 2000) Monat Tag Stunde Minute Sekunde
     GLOS  Streckenname (ab Byte 13, 32 Zeichen), danach Messpunkte (lat/lon in 1e-7 Grad)
     LOCS  Fahrername (Byte 215, 16 Zeichen)
     TRIG  Anzahl Sektoren je Runde (Byte 0)
     SMRY  bis zu 200 Rundendatensätze à (396 + 4*Sektoren) Byte:
           Rundenzeit, Sektorzeiten (je uint32, 1/10000 s). Ab o = 4*(n+1):
           o+16/18 Drehzahl min/max (uint16), o+24/28 Temperatur min/max (uint32, 1/100 °C),
           o+40/44 Geschwindigkeit min/max (uint32, 1/100 km/h). o+8..14: Akku-Spannung und
           Gerätetemperatur (nicht übernommen).
     DATA  Datensätze 0xDA7A + Zeit (uint32, 1/10000 s) + Typ-Bitmaske, Felder in Bitreihenfolge:
           0x80 setzt 4 Byte Vorspann; 0x02 4 B (leer); 0x04/0x08 je 2 B (Akku/Gerätetemp., 1 Hz);
           0x10 Drehzahl (uint16, 30 Hz); 0x20 4 B (leer); 0x40 Temperatur (uint16, 1/100 °C);
           0x80 GPS (10 Hz): Uhrzeit 4, Datum 4, lat 4, lon 4 (int32, 1e-7 °), Höhe 4 (mm),
           Geschwindigkeit 4 (1/100 km/h), danach Füllbytes. Typ 0x01 ohne Nutzdaten = Sektor-/
           Zielauslösung (Grundlage für die Rundengrenzen im Verlauf).
           Gegengeprüft: Maxima aus DATA = Werte aus SMRY (Drehzahl, Temperatur, km/h).
   Liefert ein neutrales Objekt; das Anlegen der Session macht die App selbst. */
const Unipro = (() => {
  const td = new TextDecoder('latin1');

  function chunks(dv) {
    const out = {};
    let i = 8;
    while (i + 12 <= dv.byteLength && str(dv, i, 4) === 'RECR') {
      const name = str(dv, i + 4, 4);
      const len = (dv.getUint8(i + 9) << 16) | (dv.getUint8(i + 10) << 8) | dv.getUint8(i + 11);
      out[name] = { off: i + 12, len: Math.min(len, dv.byteLength - i - 12) };
      i += 12 + len;
    }
    return out;
  }
  function str(dv, off, n) {
    return td.decode(new Uint8Array(dv.buffer, dv.byteOffset + off, n));
  }
  function cstr(dv, off, n) {
    return str(dv, off, n).split('\0')[0].trim();
  }

  function isUnipro(buf) {
    return buf.byteLength > 64 && str(new DataView(buf), 0, 4) === 'UUni';
  }

  function parse(buf) {
    if (!isUnipro(buf)) throw new Error('Keine Unipro-Datei (.uni)');
    const dv = new DataView(buf), c = chunks(dv);
    if (!c.SMRY || !c.TRIG || c.TRIG.len < 1) throw new Error('Die Unipro-Datei ist unvollständig (keine Rundenübersicht). Bitte am Laptimer neu herunterladen.');
    const p2 = n => String(n).padStart(2, '0');
    let date = '', time = '';
    if (c.DATE && c.DATE.len >= 7) {
      const o = c.DATE.off;
      date = (2000 + dv.getUint16(o)) + '-' + p2(dv.getUint8(o + 2)) + '-' + p2(dv.getUint8(o + 3));
      time = p2(dv.getUint8(o + 4)) + ':' + p2(dv.getUint8(o + 5));
    }
    const track = c.GLOS && c.GLOS.len >= 45 ? cstr(dv, c.GLOS.off + 13, 32) : '';
    const driver = c.LOCS && c.LOCS.len > 232 ? cstr(dv, c.LOCS.off + 215, 16) : '';
    // Start/Ziel: erstes plausibles lat/lon-Paar (1e-7 Grad, lon 8 Byte nach lat)
    let start = null;
    if (c.GLOS && c.GLOS.len >= 57) {
      for (let k = c.GLOS.off + 45; k + 12 <= c.GLOS.off + c.GLOS.len; k++) {
        const la = dv.getInt32(k) / 1e7, lo = dv.getInt32(k + 8) / 1e7;
        if (la > 30 && la < 72 && Math.abs(lo) > 0.01 && Math.abs(lo) < 40 && dv.getInt32(k + 4) === 0) {
          start = { lat: +la.toFixed(6), lon: +lo.toFixed(6) }; break;
        }
      }
    }
    const n = dv.getUint8(c.TRIG.off) || 1, rs = 396 + 4 * n, laps = [];
    for (let k = 0; k < 200 && (k + 1) * rs <= c.SMRY.len; k++) {
      const o = c.SMRY.off + k * rs, t = dv.getUint32(o);
      if (!t || t >= 0xd8f00000) break;
      if (t < 50000 || t > 9000000) continue;          // < 5 s oder > 15 min: keine echte Runde
      const sec = [];
      for (let j = 1; j <= n; j++) sec.push(dv.getUint32(o + 4 * j) / 1e4);
      const r = o + 4 * (n + 1) + 16;
      const lap = { n: k + 1, idx: k, t: t / 1e4, sec: n > 1 ? sec : [] };
      if (dv.getUint16(r + 2) > 0) {
        lap.rpmMax = dv.getUint16(r + 2);
        if (dv.getUint16(r) >= 1000) lap.rpmMin = dv.getUint16(r);   // Boxrunde: Motor aus = 0, kein Messwert
      }
      const tMin = dv.getUint32(r + 8) / 100, tMax = dv.getUint32(r + 12) / 100;
      if (tMax > 0 && tMax < 400) { lap.wtMin = tMin; lap.wtMax = tMax; }
      const vMin = dv.getUint32(r + 24) / 100, vMax = dv.getUint32(r + 28) / 100;
      if (vMax > 0 && vMax < 300) { lap.vMin = vMin; lap.vMax = vMax; }
      laps.push(lap);
    }
    if (!laps.length) throw new Error('Keine Runden in der Datei gefunden');
    // Verlauf je Runde aus DATA (Rundengrenzen = jede n-te Zielauslösung)
    try {
      const st = c.DATA ? stream(dv, c.DATA) : null;
      if (st && st.trig.length > n) laps.forEach(l => {
        const a = st.trig[l.idx * n], b = st.trig[(l.idx + 1) * n];
        if (a !== undefined && b !== undefined && Math.abs((b - a) - l.t) < 0.5) l.samples = samplesOf(st, a, b);
      });
    } catch (e) { console.warn('Unipro: Verlauf nicht lesbar', e); /* Zugabe – Runden und Min/Max bleiben */ }
    return { device: 'Unipro UniGo', date, time, track, driver, start, nsec: n, laps };
  }

  function stream(dv, d) {
    const end = d.off + d.len, out = { trig: [], rpm: [], temp: [], gps: [] };
    const next = i => { while (i + 1 < end && !(dv.getUint8(i) === 0xda && dv.getUint8(i + 1) === 0x7a)) i++; return i; };
    let i = next(d.off);
    while (i + 7 <= end) {
      const t = dv.getUint32(i + 2) / 1e4, ty = dv.getUint8(i + 6);
      let o = i + 7;
      const need = (ty & 0x80 ? 4 + 24 : 0) + (ty & 0x02 ? 4 : 0) + (ty & 0x04 ? 2 : 0) + (ty & 0x08 ? 2 : 0)
        + (ty & 0x10 ? 2 : 0) + (ty & 0x20 ? 4 : 0) + (ty & 0x40 ? 2 : 0);
      if (o + need > end) break;
      if (ty === 0x01) out.trig.push(t);
      if (ty & 0x80) o += 4;
      if (ty & 0x02) o += 4;
      if (ty & 0x04) o += 2;
      if (ty & 0x08) o += 2;
      if (ty & 0x10) { out.rpm.push(t, dv.getUint16(o)); o += 2; }
      if (ty & 0x20) o += 4;
      if (ty & 0x40) { out.temp.push(t, dv.getUint16(o) / 100); o += 2; }
      if (ty & 0x80) {
        const la = dv.getInt32(o + 8) / 1e7, lo = dv.getInt32(o + 12) / 1e7, v = dv.getUint32(o + 20) / 100;
        if (Math.abs(la) <= 90 && Math.abs(lo) <= 180 && (la || lo) && v < 300) out.gps.push(t, la, lo, v);
        o += 24;
      }
      i = next(Math.max(o, i + 2));
    }
    return out;
  }
  // Werte einer flachen Liste [t, w, t, w …] im Zeitfenster
  function win(arr, step, a, b) {
    const t = [], w = [];
    for (let k = 0; k < arr.length; k += step) if (arr[k] >= a && arr[k] <= b) { t.push(arr[k] - a); w.push(arr.slice(k + 1, k + step)); }
    return { t, w };
  }
  // Rundenverlauf im GPS-Takt (10 Hz), Drehzahl/Temperatur auf diese Zeitpunkte gelegt
  function samplesOf(st, a, b) {
    const g = win(st.gps, 4, a, b), r = win(st.rpm, 2, a, b), w = win(st.temp, 2, a, b);
    if (g.t.length < 20) return null;
    const near = (src, tt) => { let j = 0; return tt.map(x => { while (j + 1 < src.t.length && src.t[j + 1] <= x) j++; return src.t.length ? src.w[j][0] : undefined; }); };
    // Drehzahl: Maximum im Fenster ±50 ms, damit kurze Spitzen nicht verloren gehen
    let k0 = 0;
    const rpm = g.t.map(x => {
      while (k0 < r.t.length && r.t[k0] < x - 0.05) k0++;
      let m;
      for (let k = k0; k < r.t.length && r.t[k] <= x + 0.05; k++) m = Math.max(m || 0, r.w[k][0]);
      return m;
    });
    return { t: g.t, lat: g.w.map(x => x[0]), lon: g.w.map(x => x[1]), v: g.w.map(x => x[2]), rpm, wt: w.t.length ? near(w, g.t) : null };
  }

  return { isUnipro, parse };
})();
