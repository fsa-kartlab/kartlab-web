/* IndexedDB-Wrapper – alle Daten liegen lokal auf dem Gerät (Cloud-Sicherung nur auf Wunsch, cloud.js) */
const DB = (() => {
  const NAME = 'kartlab', VER = 2;
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(NAME, VER);
      r.onupgradeneeded = e => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('sessions')) {
          const s = db.createObjectStore('sessions', { keyPath: 'id' });
          s.createIndex('date', 'date');
        }
        if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('baselines')) db.createObjectStore('baselines', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
        if (!db.objectStoreNames.contains('wiki')) db.createObjectStore('wiki', { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }

  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      try { out = fn(s); } catch (e) { rej(e); return; }
      // Achtung: bei einem nicht vorhandenen Schluessel ist request.result undefined.
      // Frueher wurde dann das Request-Objekt selbst zurueckgegeben - das ist truthy
      // und hat alle "if (!wert)"-Pruefungen (Migrationen, Meta-Flags) unwirksam gemacht.
      t.oncomplete = () => res(out && typeof out === 'object' && 'result' in out ? out.result : out);
      t.onerror = () => rej(t.error);
    });
  }

  /* Seit der Cloud-Sicherung (Migration sync_v1 in app.js):
     - In den gesicherten Stores bekommt jeder Datensatz beim Schreiben updatedAt.
     - Löschen hinterlässt dort eine Löschmarke { id, deleted: true, updatedAt } statt
       den Datensatz zu entfernen – sonst käme er beim nächsten Abgleich von einem
       anderen Gerät zurück. all/get blenden Löschmarken aus, der übrige Code merkt nichts.
     - Im Store meta bekommen nur die abgeglichenen Einstellungen (SYNC_META) updatedAt.
     - raw* liest/schreibt unverändert (nur für den Abgleich in cloud.js).
     - Jede Änderung meldet sich bei onChange (Cloud plant dann einen Abgleich). */
  const SYNC_STORES = ['sessions', 'tracks', 'baselines', 'wiki'];
  const SYNC_META = ['driver', 'checklist', 'relevant', 'grid2', 'sketch', 'basics'];
  const synced = st => SYNC_STORES.indexOf(st) >= 0;
  const live = v => !!v && !v.deleted;
  let changed = null;
  const note = (st, id) => { try { if (changed) changed(st, id); } catch (e) {} };

  const all = st => tx(st, 'readonly', s => s.getAll()).then(l => synced(st) ? l.filter(live) : l);
  const get = (st, id) => tx(st, 'readonly', s => s.get(id)).then(v => synced(st) && !live(v) ? undefined : v);
  function put(st, v) {
    if (v && (synced(st) || (st === 'meta' && SYNC_META.indexOf(v.k) >= 0))) {
      v.updatedAt = Date.now();
      if (v.deleted) delete v.deleted;    // Wiederherstellen (Rückgängig) überschreibt die Löschmarke
    }
    return tx(st, 'readwrite', s => s.put(v)).then(r => { if (v) note(st, v.id || v.k); return r; });
  }
  // extra: z. B. { into: <bleibende ID> } beim Zusammenführen von Strecken (reist mit in die Cloud)
  function del(st, id, extra) {
    if (!synced(st)) return tx(st, 'readwrite', s => s.delete(id));
    const mark = Object.assign({}, extra || {}, { id, deleted: true, updatedAt: Date.now() });
    return tx(st, 'readwrite', s => s.put(mark)).then(r => { note(st, id); return r; });
  }
  const clear = st => tx(st, 'readwrite', s => s.clear());
  const rawAll = st => tx(st, 'readonly', s => s.getAll());
  const rawGet = (st, id) => tx(st, 'readonly', s => s.get(id));
  const rawPut = (st, v) => tx(st, 'readwrite', s => s.put(v));

  return { open, all, get, put, del, clear, rawAll, rawGet, rawPut, SYNC_STORES, SYNC_META, onChange: fn => { changed = fn; } };
})();

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
