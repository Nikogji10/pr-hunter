// PR Hunter · Hänger-Erkennung (327). Anlass 28.12.: Im Training hing die App, nichts reagierte, nach dem Neustart war der
// Speicher leer – auf dem PC nicht nachzustellen. Damit sich so etwas beim nächsten Mal eingrenzen lässt, merkt sich die App
// auf dem Gerät (localStorage, nichts geht raus), was passiert ist; Einstellungen → Konto und Daten zeigt es zum Kopieren.
//  - Puls alle 2 s: Zeit, letztes gemaltes Bild (requestAnimationFrame), sichtbar, Ansicht, Training läuft
//  - nächster Start: endete die Sitzung sichtbar ohne Abschied (pagehide) → „App endete unerwartet“; kam der Puls weiter,
//    aber keine Bilder mehr → „Bild eingefroren“ (Grafik hing, der Code lief)
//  - zwei Pulse mehr als 5 s auseinander, obwohl sichtbar → „App stockte x s“
//  - lange Aufgaben ab 1 s (PerformanceObserver) und Fehler (error/unhandledrejection, höchstens 5 je Sitzung)
const LISTE = 'prh-diagnose', PULS = 'prh-puls', MAX = 20;

const lies = (k) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const schreib = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* Speicher voll: egal */ } };

/** Einträge, neueste zuerst: { zeit, art: 'ende' | 'bild' | 'stockt' | 'lang' | 'fehler', … } */
export const diagnose = () => (Array.isArray(lies(LISTE)) ? lies(LISTE) : []);
export function diagnoseLeeren() { try { localStorage.removeItem(LISTE); } catch { /* egal */ } }
function vermerke(e) { const zeit = new Date().toISOString(); schreib(LISTE, [{ zeit, ...e }, ...diagnose()].slice(0, MAX)); return zeit; }

/** Auswertung der letzten Sitzung (rein, für Tests): Puls → Eintrag oder null. */
export function letzteSitzung(alt, jetzt = Date.now()) {
  if (!alt?.t || alt.zu || !alt.sichtbar) return null;
  const bildSeit = alt.t - (alt.bild ?? alt.t);
  if (bildSeit > 4000) return { art: 'bild', um: new Date(alt.t).toISOString(), seit: Math.round(bildSeit / 1000), ansicht: alt.ansicht ?? null, training: !!alt.training };
  if (jetzt - alt.t > 8000) return { art: 'ende', um: new Date(alt.t).toISOString(), ansicht: alt.ansicht ?? null, training: !!alt.training };
  return null;
}

let gestartet = false;
/** Einmal beim Start der App; zustand() liefert { ansicht, training } für die Einträge. */
export function starteWaechter(zustand = () => ({})) {
  if (gestartet || typeof document === 'undefined') return;
  gestartet = true;
  const z = () => { try { return zustand() ?? {}; } catch { return {}; } };
  const alt = letzteSitzung(lies(PULS));
  if (alt) vermerke({ ...alt, version: lies(PULS)?.version ?? null });
  const version = document.querySelector('meta[name="prh-version"]')?.content ?? null;
  let letzter = Date.now(), bild = Date.now(), sichtbar = document.visibilityState === 'visible', fehler = 0, bildHaengt = null;
  const puls = (zu = false) => {
    const jetzt = Date.now(), nun = document.visibilityState === 'visible';
    if (!zu && sichtbar && nun && jetzt - letzter > 5000) {                 // Code stand still (dann kamen auch keine Bilder)
      vermerke({ art: 'stockt', dauer: Math.round((jetzt - letzter) / 1000), ...z() });
      bild = jetzt;
    } else if (!zu && sichtbar && nun && jetzt - bild > 4500 && !bildHaengt) {   // Code läuft, aber es wird nichts mehr gemalt
      bildHaengt = vermerke({ art: 'bild', seit: Math.round((jetzt - bild) / 1000), ...z() });
    }
    letzter = jetzt; sichtbar = nun;
    schreib(PULS, { t: jetzt, bild, sichtbar: nun, zu, version, ...z() });
    if (nun && !zu) requestAnimationFrame(() => {
      if (bildHaengt) {                                                   // wieder Bilder: Dauer nachtragen
        const id = bildHaengt, dauer = Math.round((Date.now() - bild) / 1000);
        schreib(LISTE, diagnose().map((e) => (e.zeit === id ? { ...e, dauer } : e)));
        bildHaengt = null;
      }
      bild = Date.now();
    });
  };
  setInterval(() => puls(), 2000);
  puls();
  document.addEventListener('visibilitychange', () => { bild = Date.now(); puls(); });
  addEventListener('pagehide', () => puls(true));
  addEventListener('pageshow', () => { bild = Date.now(); puls(); });
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.duration >= 1000) vermerke({ art: 'lang', dauer: Math.round(e.duration), ...z() }); })
      .observe({ type: 'longtask', buffered: true });
  } catch { /* Browser kennt longtask nicht (iPhone) */ }
  const melde = (text) => { if (++fehler <= 5) vermerke({ art: 'fehler', text: String(text ?? '').slice(0, 200), ...z() }); };
  addEventListener('error', (e) => melde(e.message || e.error?.message));
  addEventListener('unhandledrejection', (e) => melde(`Promise: ${e.reason?.message ?? e.reason}`));
}
