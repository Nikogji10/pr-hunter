// PR Hunter · Lokaler Speicher (IndexedDB). Eine Datenbank je Nutzer, damit sich bei einem Kontowechsel nichts mischt.
// trainings: lokale Trainings (Format siehe js/daten.js); meta: Schlüssel/Wert (Serverstand, Block, Einstellungen, laufendes Training).

const VERSION = 1;
const anfrage = (r) => new Promise((ok, fehler) => { r.onsuccess = () => ok(r.result); r.onerror = () => fehler(r.error); });

function oeffne(name, merke) {
  const r = indexedDB.open(name, VERSION);
  r.onupgradeneeded = (e) => {
    const db = r.result;
    if (!e.oldVersion) merke.neu = true; // 322 d: Datenbank wurde gerade erst angelegt
    if (!db.objectStoreNames.contains('trainings')) db.createObjectStore('trainings', { keyPath: 'id' });
    if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
  };
  return anfrage(r);
}

/** Speicher für einen Nutzer: { alle, schreibe, entferne, meta, setzeMeta, leeren } (Schnittstelle wie in js/sync.js erwartet). */
export async function speicherFuer(nutzerId) {
  const merke = { neu: false };
  const db = await oeffne(`pr-hunter-${nutzerId}`, merke);
  const store = (name, modus = 'readonly') => db.transaction(name, modus).objectStore(name);
  return {
    neu: merke.neu,
    alle: () => anfrage(store('trainings').getAll()),
    schreibe: (w) => anfrage(store('trainings', 'readwrite').put(w)),
    // 327: viele Trainings in EINER Transaktion (Abgleich nach leerem Speicher: ~700 einzeln dauerten auf dem Handy Sekunden)
    schreibeAlle: (liste) => new Promise((ok, fehler) => {
      if (!liste.length) { ok(); return; }
      const t = db.transaction('trainings', 'readwrite'), st = t.objectStore('trainings');
      for (const w of liste) st.put(w);
      t.oncomplete = () => ok(); t.onerror = () => fehler(t.error); t.onabort = () => fehler(t.error);
    }),
    entferne: (id) => anfrage(store('trainings', 'readwrite').delete(id)),
    meta: async (k) => (await anfrage(store('meta').get(k))) ?? null,
    setzeMeta: (k, v) => anfrage(v == null ? store('meta', 'readwrite').delete(k) : store('meta', 'readwrite').put(v, k)),
    async leeren() {
      const t = db.transaction(['trainings', 'meta'], 'readwrite');
      t.objectStore('trainings').clear();
      t.objectStore('meta').clear();
      await new Promise((ok, fehler) => { t.oncomplete = ok; t.onerror = () => fehler(t.error); });
    },
    schliessen: () => db.close(),
  };
}

/** Speicher dauerhaft machen (Browser darf ihn dann nicht bei Platzmangel räumen). iOS ignoriert das teils. */
export async function dauerhaft() {
  try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
}

/** 322 d: Ist der Speicher schon dauerhaft? (ohne nachzufragen; null = Browser kann es nicht sagen) */
export async function istDauerhaft() {
  try { return navigator.storage?.persisted ? await navigator.storage.persisted() : null; } catch { return null; }
}
