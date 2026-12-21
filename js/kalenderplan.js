// PR Hunter · Geplante Tage für das Kalender-Abo und den Feed-Kalender (Wunsch 316).
// profiles.plan_tage = Krafttage, profiles.plan_inhalt = { [Datum]: [Übungsschlüssel], cardio: { [Datum]: [{ s, t, z }] } }.
// Der Feed-Kalender (feed_kalender) liest nur die Krafttage; „cardio“ sieht allein das eigene Kalender-Abo.

/** Krafttage ({ datum, keys }) und Cardio-Einheiten ({ datum, sport, titel, zeile }) → Stand für das Profil. */
export function planFuerServer(kraft = [], cardio = []) {
  const jeTag = {};
  for (const e of cardio) (jeTag[e.datum] ??= []).push({ s: e.sport, t: e.titel, z: e.zeile });
  return { tage: kraft.map((x) => x.datum),
    inhalt: { ...Object.fromEntries(kraft.map((x) => [x.datum, x.keys])), ...(cardio.length ? { cardio: jeTag } : {}) } };
}

// jsonb ordnet die Schlüssel um – deshalb sortiert vergleichen
const sortiert = (x) => (Array.isArray(x) ? x.map(sortiert) : x && typeof x === 'object'
  ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sortiert(x[k])])) : x);
/** Steht auf dem Server (Zeile aus profiles) schon genau dieser Plan? */
export const planGleich = (zeile, { tage, inhalt }) => JSON.stringify(sortiert([zeile?.plan_tage ?? [], zeile?.plan_inhalt ?? {}])) === JSON.stringify(sortiert([tage, inhalt]));
