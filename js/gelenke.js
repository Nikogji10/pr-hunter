// 314c: Gelenkwinkel aus Posen-Punkten (MediaPipe Pose, 33 Punkte, x/y normiert 0..1, visibility 0..1).
// Reine Rechnung ohne Browser – die Erkennung selbst steckt in js/pose.js.
// Gefilmt wird von der Seite: eine Körperseite wird für den ganzen Satz gewählt (die besser sichtbare), damit die
// Linien nicht zwischen links und rechts springen.

export const PUNKTE = { links: [11, 23, 25, 27, 31], rechts: [12, 24, 26, 28, 32] };   // Schulter, Hüfte, Knie, Sprunggelenk, Fußspitze
const MIN_SICHT = 0.5;

/** Winkel in Grad am Punkt b (zwischen den Strecken b→a und b→c); verh = Breite/Höhe des Bildes (x normiert). */
export function winkel(a, b, c, verh = 1) {
  const ux = (a[0] - b[0]) * verh, uy = a[1] - b[1], vx = (c[0] - b[0]) * verh, vy = c[1] - b[1];
  const n = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  if (!(n > 0)) return null;
  return (Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / n))) * 180) / Math.PI;
}

/** Hüfte (Schulter–Hüfte–Knie), Knie (Hüfte–Knie–Sprunggelenk), Sprunggelenk (Knie–Sprunggelenk–Fußspitze). */
export function winkelAus(p, verh = 1) {
  const [s, h, k, a, f] = p;
  return [winkel(s, h, k, verh), winkel(h, k, a, verh), winkel(k, a, f, verh)].map((w) => (w == null ? null : Math.round(w)));
}

/**
 * Aus den Roh-Bildern [{ t, lm: [{x,y,visibility}…33] | null }] die Reihe für die Anzeige.
 * Rückgabe { seite, verh, bilder: [{ t, p: [[x,y]×5], w: [hüfte, knie, sprung] }] } oder null (keine Person).
 */
export function gelenkReihe(roh, verh = 1) {
  const mit = roh.filter((r) => r.lm?.length >= 33);
  if (mit.length < 3) return null;
  const sicht = (seite) => mit.reduce((a, r) => a + PUNKTE[seite].reduce((b, i) => b + (r.lm[i].visibility ?? 1), 0), 0);
  const seite = sicht('links') >= sicht('rechts') ? 'links' : 'rechts';
  const idx = PUNKTE[seite];
  let bilder = mit.filter((r) => idx.slice(0, 4).every((i) => (r.lm[i].visibility ?? 1) >= MIN_SICHT))
    .map((r) => ({ t: r.t, p: idx.map((i) => [r.lm[i].x, r.lm[i].y]) }));
  if (bilder.length < Math.max(3, mit.length * 0.3)) return null;
  // leicht glätten (Mittel aus drei Nachbarn), das Modell zittert von Bild zu Bild um ein paar Pixel
  bilder = bilder.map((b, i) => {
    const n = [bilder[i - 1], b, bilder[i + 1]].filter((x) => x && Math.abs(x.t - b.t) < 0.25);
    return { t: b.t, p: b.p.map((_, j) => [0, 1].map((d) => n.reduce((s, x) => s + x.p[j][d], 0) / n.length)) };
  });
  return { seite, verh, bilder: bilder.map((b) => ({ ...b, w: winkelAus(b.p, verh) })) };
}

/** Haltung zur Zeit t: zwischen den Nachbarbildern linear; mehr als 0,3 s ohne Bild → null. */
export function gelenkeBei(reihe, t) {
  const l = reihe?.bilder;
  if (!l?.length) return null;
  let i = l.findIndex((b) => b.t >= t);
  if (i === -1) return t - l.at(-1).t <= 0.3 ? l.at(-1) : null;
  if (i === 0) return l[0].t - t <= 0.3 ? l[0] : null;
  const a = l[i - 1], b = l[i];
  if (b.t - a.t > 0.6) return t - a.t < b.t - t ? (t - a.t <= 0.3 ? a : null) : (b.t - t <= 0.3 ? b : null);
  const u = (t - a.t) / (b.t - a.t);
  const p = a.p.map((q, j) => [q[0] + (b.p[j][0] - q[0]) * u, q[1] + (b.p[j][1] - q[1]) * u]);
  return { t, p, w: winkelAus(p, reihe.verh) };
}

/** Je Wdh der kleinste Knie- und Hüftwinkel (= tiefster Punkt) zwischen dem Ende der vorigen und dem Ende dieser Wdh. */
export function tiefsteWinkel(reihe, wdh) {
  if (!reihe?.bilder?.length || !wdh?.length) return null;
  return wdh.map((w, i) => {
    const von = i ? wdh[i - 1].bis : w.von - 2.5;
    const im = reihe.bilder.filter((b) => b.t >= von && b.t <= w.bis);
    const min = (j) => { const x = im.map((b) => b.w[j]).filter((v) => v != null); return x.length ? Math.min(...x) : null; };
    return { huefte: min(0), knie: min(1) };
  });
}
