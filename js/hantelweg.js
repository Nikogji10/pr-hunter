// PR Hunter · Satz-Video mit Hantelweg und Tempo (Wunsch 268). Rechenkern ohne Browser-Abhängigkeiten:
// 1. Scheibe verfolgen: Vorlagenvergleich (normierte Kreuzkorrelation) eines Ausschnitts um die angetippte Scheibenmitte,
//    Bild für Bild im Umkreis der letzten Position, grob (Schritt 2) und dann fein, Subpixel über eine Parabel.
// 2. Maßstab: Scheibendurchmesser (Standard 45 cm) ÷ angetippter Durchmesser in Pixeln.
// 3. Wiederholungen: Zickzack über die Höhe (Umkehrpunkte mit Mindesthub), konzentrisch = Tiefpunkt → Hochpunkt.
//    Tempo = mittlere konzentrische Geschwindigkeit (Hub ÷ Zeit), dazu Spitzentempo und Geschwindigkeitsverlust.
// 4. RPE-Abgleich: eigenes Profil je Lift (lineare Regression RPE ↔ Tempo der letzten Wiederholung).
// Richtwerte, kein Messgerät: Kamera schräg, Weitwinkel und Bewegungsunschärfe verfälschen die Werte.

export const SCHEIBE_M = 0.45;

/** Graustufen (Float32Array, Breite b, Höhe h) aus RGBA-Bilddaten. */
export function grau(rgba, b, h) {
  const g = new Float32Array(b * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
  return g;
}

/** Ausschnitt (Seitenlänge s, ungerade) um (cx, cy); null, wenn er aus dem Bild ragt. */
export function ausschnitt(bild, b, h, cx, cy, s) {
  const r = (s - 1) / 2, x0 = Math.round(cx) - r, y0 = Math.round(cy) - r;
  if (x0 < 0 || y0 < 0 || x0 + s > b || y0 + s > h) return null;
  const t = new Float32Array(s * s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) t[y * s + x] = bild[(y0 + y) * b + x0 + x];
  return t;
}

function normiert(t) {
  let m = 0; for (const v of t) m += v; m /= t.length;
  let q = 0; const n = new Float32Array(t.length);
  for (let i = 0; i < t.length; i++) { n[i] = t[i] - m; q += n[i] * n[i]; }
  return { n, norm: Math.sqrt(q) };
}

/** Normierte Kreuzkorrelation der Vorlage (normiert) an Position (cx, cy) – −1 … 1, null außerhalb. */
function ncc(bild, b, h, vorlage, s, cx, cy) {
  const r = (s - 1) / 2, x0 = cx - r, y0 = cy - r;
  if (x0 < 0 || y0 < 0 || x0 + s > b || y0 + s > h) return null;
  let summe = 0, q = 0, kreuz = 0;
  for (let y = 0; y < s; y++) { const z = (y0 + y) * b + x0; for (let x = 0; x < s; x++) summe += bild[z + x]; }
  const m = summe / (s * s);
  for (let y = 0; y < s; y++) {
    const z = (y0 + y) * b + x0, zt = y * s;
    for (let x = 0; x < s; x++) { const v = bild[z + x] - m; q += v * v; kreuz += v * vorlage.n[zt + x]; }
  }
  const nenner = Math.sqrt(q) * vorlage.norm;
  return nenner > 0 ? kreuz / nenner : 0;
}

/** Seitenlänge der Vorlage aus dem Scheibenradius in Pixeln: ungerade, 15–51. */
export const vorlagenGroesse = (radiusPx) => { const s = Math.max(15, Math.min(51, Math.round(radiusPx * 1.1))); return s % 2 ? s : s + 1; };

/**
 * Verfolger: start(bild, b, h, x, y, radiusPx) mit dem ersten Bild, dann schritt(bild) je weiteres Bild →
 * { x, y, guete } oder null (verloren). Vorlage = 70 % Original + 30 % letzter Treffer (Licht ändert sich, Drift bleibt klein).
 */
export function verfolger({ suchFaktor = 0.6, minGuete = 0.45 } = {}) {
  let b, h, s, roh, vorlage, x, y, such;
  return {
    start(bild, breite, hoehe, sx, sy, radiusPx) {
      b = breite; h = hoehe; s = vorlagenGroesse(radiusPx); x = sx; y = sy;
      such = Math.max(6, Math.round(radiusPx * suchFaktor));
      roh = ausschnitt(bild, b, h, sx, sy, s);
      if (!roh) return false;
      vorlage = normiert(roh);
      return true;
    },
    schritt(bild) {
      const bx = Math.round(x), by = Math.round(y);
      let best = -2, px = bx, py = by;
      for (let dy = -such; dy <= such; dy += 2) for (let dx = -such; dx <= such; dx += 2) {
        const v = ncc(bild, b, h, vorlage, s, bx + dx, by + dy);
        if (v != null && v > best) { best = v; px = bx + dx; py = by + dy; }
      }
      const fein = {};
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const v = ncc(bild, b, h, vorlage, s, px + dx, py + dy);
        fein[`${dx},${dy}`] = v;
        if (v != null && v > best) best = v;
      }
      let fx = px, fy = py;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (fein[`${dx},${dy}`] === best) { fx = px + dx; fy = py + dy; }
      if (best < minGuete) return null;
      // Subpixel: Parabel durch die Nachbarn
      const nb = (dx, dy) => ncc(bild, b, h, vorlage, s, fx + dx, fy + dy);
      const sub = (a, m, c) => (a == null || c == null || a - 2 * m + c >= 0 ? 0 : Math.max(-0.5, Math.min(0.5, (a - c) / (2 * (a - 2 * m + c)))));
      x = fx + sub(nb(-1, 0), best, nb(1, 0));
      y = fy + sub(nb(0, -1), best, nb(0, 1));
      const neu = ausschnitt(bild, b, h, fx, fy, s);
      if (neu && best > 0.7) { const t = new Float32Array(roh.length); for (let i = 0; i < t.length; i++) t[i] = 0.7 * roh[i] + 0.3 * neu[i]; vorlage = normiert(t); }
      return { x, y, guete: Math.round(best * 100) / 100 };
    },
  };
}

// #################################################################
// 314: Scheibe automatisch finden – Kreissuche (Hough über die Gradientenrichtung) auf dem ersten Bild, dazu Bewegung
// über einige Bilder des Satzes: die Scheibe an der Hantel bewegt sich, Scheiben im Regal und Kreise im Hintergrund nicht.
// Unter mehreren Kreisen um dieselbe Mitte (Nabe, Ring, Rand) zählt der äußere Rand (Durchmesser = Maßstab).
// #################################################################

/** Sobel-Gradienten: { gx, gy, m } (Betrag), Rand 0. */
export function sobel(g, b, h) {
  const gx = new Float32Array(b * h), gy = new Float32Array(b * h), m = new Float32Array(b * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < b - 1; x++) {
    const i = y * b + x;
    const a = g[i - b - 1], c = g[i - b + 1], d = g[i - 1], f = g[i + 1], k = g[i + b - 1], l = g[i + b + 1];
    const sx = c + 2 * f + l - a - 2 * d - k, sy = k + 2 * g[i + b] + l - a - 2 * g[i - b] - c;
    gx[i] = sx; gy[i] = sy; m[i] = Math.hypot(sx, sy);
  }
  return { gx, gy, m };
}

/** Halbe Größe (Mittel aus 2 × 2). */
export function halbiere(g, b, h) {
  const B = Math.floor(b / 2), H = Math.floor(h / 2), o = new Float32Array(B * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < B; x++) {
    const i = 2 * y * b + 2 * x;
    o[y * B + x] = (g[i] + g[i + 1] + g[i + b] + g[i + b + 1]) / 4;
  }
  return { g: o, b: B, h: H };
}

/** Kreise im Bild: [{ x, y, r, wert }] (wert ≈ Anteil des Umfangs mit passender Kante), nach wert absteigend. */
export function kreisKandidaten(g, b, h, { rMin = 6, rMax = Math.min(b, h) * 0.45, anzahl = 14 } = {}) {
  const { gx, gy, m } = sobel(g, b, h);
  let s = 0, q = 0, n = 0;
  for (let i = 0; i < m.length; i++) { s += m[i]; q += m[i] * m[i]; n++; }
  const mittel = s / n, sd = Math.sqrt(Math.max(0, q / n - mittel * mittel)), schwelle = Math.max(24, mittel + 1.2 * sd);
  const radien = [];
  for (let r = rMin; r <= rMax; r *= 1.07) radien.push(r);
  const bh = b * h, acc = new Float32Array(radien.length * bh);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < b - 1; x++) {
    const i = y * b + x;
    if (m[i] < schwelle) continue;
    const ux = gx[i] / m[i], uy = gy[i] / m[i];
    for (let k = 0; k < radien.length; k++) {
      const r = radien[k];
      for (const v of [1, -1]) {                       // helle Scheibe auf dunklem Grund oder umgekehrt
        const cx = Math.round(x + v * ux * r), cy = Math.round(y + v * uy * r);
        if (cx >= 0 && cy >= 0 && cx < b && cy < h) acc[k * bh + cy * b + cx] += 1;
      }
    }
  }
  // Stimmen je Radius über 5 × 5 Pixel sammeln (Rundung, Radius zwischen zwei Stufen), dann Spitzen suchen
  const tmp = new Float32Array(bh), kand = [];
  for (let k = 0; k < radien.length; k++) {
    const o = k * bh, r = radien[k], umfang = 2 * Math.PI * r;
    for (let y = 0; y < h; y++) { let z = 0; for (let x = -2; x < b; x++) { if (x + 2 < b) z += acc[o + y * b + x + 2]; if (x - 3 >= 0) z -= acc[o + y * b + x - 3]; if (x >= 0) tmp[y * b + x] = z; } }
    for (let x = 0; x < b; x++) { let z = 0; for (let y = -2; y < h; y++) { if (y + 2 < h) z += tmp[(y + 2) * b + x]; if (y - 3 >= 0) z -= tmp[(y - 3) * b + x]; if (y >= 0) acc[o + y * b + x] = z / umfang; } }
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < b - 1; x++) {
      const i = o + y * b + x, w = acc[i];
      if (w < 0.3 || x - r < -r * 0.15 || y - r < -r * 0.15 || x + r > b + r * 0.15 || y + r > h + r * 0.15) continue;
      if (w >= acc[i - 1] && w > acc[i + 1] && w >= acc[i - b] && w > acc[i + b]) kand.push({ x, y, r, wert: w });
    }
  }
  kand.sort((p, q2) => q2.wert * Math.sqrt(q2.r) - p.wert * Math.sqrt(p.r));        // kleine Kreise aus Kantenknicken nicht vorziehen
  const aus = [];
  for (const c of kand) {
    // gleicher Kreis (Mitte nah, Radius ähnlich) zählt einmal; Kreise um dieselbe Mitte mit anderem Radius bleiben
    if (aus.some((a) => Math.hypot(a.x - c.x, a.y - c.y) < Math.max(a.r, c.r) * 0.35 && c.r / a.r > 0.8 && c.r / a.r < 1.25)) continue;
    aus.push(c);
    if (aus.length >= anzahl * 3) break;
  }
  return aus.slice(0, anzahl * 3);
}

/** Mittlere Kantenstärke entlang eines Kreises (radialer Anteil des Gradienten), 72 Punkte. */
function kreisKante(gr, b, h, cx, cy, r) {
  let s = 0, n = 0;
  for (let k = 0; k < 72; k++) {
    const w = (k / 72) * 2 * Math.PI, c = Math.cos(w), sn = Math.sin(w);
    const x = Math.round(cx + c * r), y = Math.round(cy + sn * r);
    if (x < 1 || y < 1 || x >= b - 1 || y >= h - 1) continue;
    const i = y * b + x;
    s += Math.abs(gr.gx[i] * c + gr.gy[i] * sn); n++;
  }
  return n >= 36 ? s / n : 0;
}

/**
 * Scheibe finden. erstes: Graubild (b × h) am Satzbeginn, proben: weitere Graubilder aus dem Satz (gleiche Größe).
 * Rückgabe { x, y, r, guete (0–1), bewegt } in Pixeln von erstes oder null (nichts Kreisförmiges gefunden).
 */
export function findeScheibe(erstes, proben, b, h) {
  const k = halbiere(erstes, b, h), kp = proben.map((p) => halbiere(p, b, h).g);
  const kand = kreisKandidaten(k.g, k.b, k.h);
  if (!kand.length) return null;
  // Bewegung je Pixel: mittlere Abweichung der Proben vom ersten Bild
  const bew = new Float32Array(k.g.length);
  for (const p of kp) for (let i = 0; i < bew.length; i++) bew[i] += Math.abs(p[i] - k.g[i]) / kp.length;
  const bewegung = (c) => {
    let s = 0, n = 0;
    const r = c.r * 0.85;
    for (let y = Math.max(0, Math.round(c.y - r)); y <= Math.min(k.h - 1, Math.round(c.y + r)); y += 2)
      for (let x = Math.max(0, Math.round(c.x - r)); x <= Math.min(k.b - 1, Math.round(c.x + r)); x += 2)
        if ((x - c.x) ** 2 + (y - c.y) ** 2 <= r * r) { s += bew[y * k.b + x]; n++; }
    return n ? s / n : 0;
  };
  for (const c of kand) c.bew = kp.length ? bewegung(c) : 0;
  const maxBew = Math.max(...kand.map((c) => c.bew)), maxR = Math.max(...kand.map((c) => c.r));
  const mitBew = maxBew >= 3;                        // unter 3 Graustufen: nichts bewegt sich (Standbild) → nur Form und Größe
  for (const c of kand) c.punkte = Math.min(1.2, c.wert) * Math.sqrt(c.r / maxR) * (mitBew ? 0.15 + c.bew / maxBew : 1);
  const best = kand.reduce((a, c) => (c.punkte > a.punkte ? c : a));
  // äußerer Rand: größter Kreis um dieselbe Mitte, der fast so deutlich ist und sich ebenso bewegt
  const rand = kand.filter((c) => Math.hypot(c.x - best.x, c.y - best.y) < best.r * 0.3 && c.r >= best.r && c.wert >= Math.min(1, best.wert) * 0.5 && (!mitBew || c.bew >= best.bew * 0.5))
    .reduce((a, c) => (c.r > a.r ? c : a), best);
  // fein auf voller Größe: Mitte ±2 px, Radius ±10 % mit der stärksten Kante
  const gr = sobel(erstes, b, h);
  let fx = rand.x * 2 + 0.5, fy = rand.y * 2 + 0.5, fr = rand.r * 2, beste = -1;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) for (let f = 0.9; f <= 1.101; f += 0.02) {
    const cx = rand.x * 2 + 0.5 + dx, cy = rand.y * 2 + 0.5 + dy, r = rand.r * 2 * f, w = kreisKante(gr, b, h, cx, cy, r);
    if (w > beste) { beste = w; fx = cx; fy = cy; fr = r; }
  }
  return { x: fx, y: fy, r: fr, guete: Math.round(Math.min(1, rand.wert) * 100) / 100, bewegt: mitBew };
}

/** Gleitender Mittelwert (Fenster ungerade) über Werte ohne Lücken. */
export function glaette(werte, fenster = 3) {
  const r = (fenster - 1) / 2;
  return werte.map((_, i) => { let s = 0, n = 0; for (let k = i - r; k <= i + r; k++) if (k >= 0 && k < werte.length) { s += werte[k]; n++; } return s / n; });
}

/** Umkehrpunkte mit Mindesthub h: [{ i, art: 'tief' | 'hoch' }] im Wechsel. */
export function umkehrpunkte(y, h) {
  const aus = [];
  let lo = 0, hi = 0, richtung = 0;              // 1 = steigt (sucht Hochpunkt), −1 = fällt (sucht Tiefpunkt)
  for (let i = 1; i < y.length; i++) {
    if (!richtung) {
      if (y[i] > y[hi]) hi = i;
      if (y[i] < y[lo]) lo = i;
      if (y[hi] - y[lo] >= h) {
        if (lo < hi) { aus.push({ i: lo, art: 'tief' }); richtung = 1; } else { aus.push({ i: hi, art: 'hoch' }); richtung = -1; }
      }
    } else if (richtung === 1) {
      if (y[i] > y[hi]) hi = i;
      else if (y[hi] - y[i] >= h) { aus.push({ i: hi, art: 'hoch' }); richtung = -1; lo = i; }
    } else if (y[i] < y[lo]) lo = i;
    else if (y[i] - y[lo] >= h) { aus.push({ i: lo, art: 'tief' }); richtung = 1; hi = i; }
  }
  if (richtung === 1) aus.push({ i: hi, art: 'hoch' });
  else if (richtung === -1) aus.push({ i: lo, art: 'tief' });
  return aus;
}

/**
 * Wiederholungen aus der Bahn. punkte [{ t (s), x, y (Pixel, y nach unten) }], mProPx = Meter je Pixel.
 * Rückgabe { wdh: [{ von, bis, hub (m), mcv (m/s), spitze (m/s) }], verlust (% vom besten zum letzten Tempo) | null }.
 */
export function wiederholungen(punkte, mProPx) {
  if (punkte.length < 5 || !(mProPx > 0)) return { wdh: [], verlust: null };
  const t = punkte.map((p) => p.t);
  const hoehe = glaette(punkte.map((p) => -p.y * mProPx), 3);
  const spanne = Math.max(...hoehe) - Math.min(...hoehe);
  const ump = umkehrpunkte(hoehe, Math.max(0.05, spanne * 0.25));
  const kandidaten = [];
  for (let k = 0; k + 1 < ump.length; k++) {
    if (ump[k].art !== 'tief' || ump[k + 1].art !== 'hoch') continue;
    // Start = letzter Punkt höchstens 1 cm über dem Tiefpunkt (Pause am Boden zählt nicht), Ende = erster Punkt
    // höchstens 1 cm unter dem Hochpunkt (Wackeln im Lockout zählt nicht)
    const tol = 0.01, ua = ump[k].i, ue = ump[k + 1].i;
    let a = ua, e = ue;
    for (let i = ua; i <= ue; i++) if (hoehe[i] <= hoehe[ua] + tol) a = i;
    for (let i = ue; i >= a; i--) if (hoehe[i] >= hoehe[ue] - tol) e = i;
    const hub = hoehe[ue] - hoehe[ua], dauer = t[e] - t[a];
    if (!(dauer > 0) || !(e > a)) continue;
    let spitze = 0;
    for (let i = a + 1; i <= e; i++) spitze = Math.max(spitze, (hoehe[i] - hoehe[i - 1]) / (t[i] - t[i - 1] || Infinity));
    kandidaten.push({ von: t[a], bis: t[e], hub, mcv: (hoehe[e] - hoehe[a]) / dauer, spitze, ia: a, ie: e });
  }
  const groesster = Math.max(0, ...kandidaten.map((w) => w.hub));
  const wdh = kandidaten.filter((w) => w.hub >= Math.max(0.1, groesster * 0.5))
    .map((w) => ({ ...w, mcv: Math.round(w.mcv * 100) / 100, spitze: Math.round(w.spitze * 100) / 100, hub: Math.round(w.hub * 100) / 100 }));
  const beste = Math.max(0, ...wdh.map((w) => w.mcv));
  const verlust = wdh.length >= 2 && beste > 0 ? Math.round(((beste - wdh.at(-1).mcv) / beste) * 100) : null;
  return { wdh, verlust };
}

/** 294: Tempo über die Zeit (m/s, aufwärts positiv) aus der Bahn, geglättet: [{ t, v }]. */
export function tempoKurve(punkte, mProPx) {
  if (punkte.length < 3 || !(mProPx > 0)) return [];
  const t = punkte.map((p) => p.t), hoehe = glaette(punkte.map((p) => -p.y * mProPx), 5);
  const v = hoehe.map((_, i) => { const a = Math.max(0, i - 1), b = Math.min(hoehe.length - 1, i + 1); return t[b] > t[a] ? (hoehe[b] - hoehe[a]) / (t[b] - t[a]) : 0; });
  return glaette(v, 3).map((x, i) => ({ t: t[i], v: Math.round(x * 100) / 100 }));
}

/**
 * RPE aus dem Tempo der letzten Wiederholung über das eigene Profil (Paare { v, rpe } derselben Lift-Familie).
 * Mindestens 4 Paare mit Spanne (RPE ≥ 1, Tempo ≥ 0,05 m/s) und fallender Gerade (schneller = leichter), sonst null.
 * Rückgabe { rpe (auf 0,5), n } oder { rpe: null, n, fehlen }.
 */
export function rpeAusTempo(v, paare, { minimum = 4 } = {}) {
  const p = paare.filter((x) => x.v > 0 && x.rpe >= 5 && x.rpe <= 10);
  const n = p.length;
  if (!(v > 0) || n < minimum) return { rpe: null, n, fehlen: Math.max(0, minimum - n) };
  const mv = p.reduce((a, x) => a + x.v, 0) / n, mr = p.reduce((a, x) => a + x.rpe, 0) / n;
  let sxy = 0, sxx = 0;
  for (const x of p) { sxy += (x.v - mv) * (x.rpe - mr); sxx += (x.v - mv) ** 2; }
  const rpeSpanne = Math.max(...p.map((x) => x.rpe)) - Math.min(...p.map((x) => x.rpe));
  const vSpanne = Math.max(...p.map((x) => x.v)) - Math.min(...p.map((x) => x.v));
  if (rpeSpanne < 1 || vSpanne < 0.05 || !(sxx > 0) || sxy >= 0) return { rpe: null, n, fehlen: 0 };
  const steigung = sxy / sxx, wert = mr + steigung * (v - mv);
  return { rpe: Math.max(5, Math.min(10, Math.round(wert * 2) / 2)), n };
}

/**
 * Plausibilität einer Analyse (280): Bahn zu kurz, Treffer zu unsicher oder Werte außerhalb dessen, was eine Hantel macht
 * → Liste von Gründen (leer = plausibel). punkte mit guete (0–1) aus dem Verfolger.
 */
export function plausibel({ punkte = [], wdh = [] }) {
  const gruende = [];
  if (punkte.length < 10) gruende.push('kurz');
  const g = punkte.filter((p) => p.guete != null).map((p) => p.guete);
  if (g.length && g.reduce((a, b) => a + b, 0) / g.length < 0.6) gruende.push('unsicher');
  if (!wdh.length) gruende.push('keineWdh');
  if (wdh.some((w) => w.mcv > 2.5 || w.hub > 1.3)) gruende.push('unrealistisch');
  return gruende;
}

// #################################################################
// Ansicht (271): Zoom z ≥ 1 und Verschiebung (tx, ty) in Bühnen-Pixeln; der Inhalt deckt die Bühne immer ganz ab.
// #################################################################
export function begrenze({ z, tx, ty }, b, h) {
  const zz = Math.max(1, Math.min(6, z));
  return { z: zz, tx: Math.min(0, Math.max(b * (1 - zz), tx)), ty: Math.min(0, Math.max(h * (1 - zz), ty)) };
}
/** Zoom um den Punkt (px, py) der Bühne mit Faktor f. */
export function zoomeUm(a, f, px, py, b, h) {
  const z = Math.max(1, Math.min(6, a.z * f)), k = z / a.z;
  return begrenze({ z, tx: px - (px - a.tx) * k, ty: py - (py - a.ty) * k }, b, h);
}
/** Bühnen-Punkt (px, py) → Videopixel bei Ansicht a, Bühne b × h, Video vb × vh. */
export const inVideo = (px, py, a, b, h, vb, vh) => ({ x: ((px - a.tx) / a.z / b) * vb, y: ((py - a.ty) / a.z / h) * vh });
/** Videopixel → Bühnen-Punkt (Umkehrung von inVideo). */
export const ausVideo = (x, y, a, b, h, vb, vh) => ({ x: (x / vb) * b * a.z + a.tx, y: (y / vh) * h * a.z + a.ty });
/** Bühnengröße: Video vollständig, höchstens maxB breit und maxH hoch, Seitenverhältnis bleibt (kein Rand → kein Versatz, 270). */
export function buehnenGroesse(vb, vh, maxB, maxH) {
  if (!(vb > 0) || !(vh > 0)) return { b: maxB, h: Math.round((maxB * 9) / 16) };
  const s = Math.min(maxB / vb, maxH / vh);
  return { b: Math.round(vb * s), h: Math.round(vh * s) };
}

/** Hinweis-Schlüssel zum RPE-Abgleich: 'schwerer' (Tempo sagt mehr als eingetragen), 'leichter', 'passt' oder null. */
export function rpeVergleich(eingetragen, ausTempo) {
  if (eingetragen == null || ausTempo == null) return null;
  const d = ausTempo - eingetragen;
  return d >= 1 ? 'schwerer' : d <= -1 ? 'leichter' : 'passt';
}

/** 297: je Wdh Hub (cm) und seitliche Abweichung der Bahn während der konzentrischen Phase (cm, Spanne der x-Werte). */
export function wdhDetails(punkte, wdh, mProPx) {
  return (wdh ?? []).map((w) => {
    const xs = (punkte ?? []).filter((p) => p.t >= w.von - 1e-6 && p.t <= w.bis + 1e-6).map((p) => p.x);
    const seit = xs.length >= 2 && mProPx > 0 ? Math.round((Math.max(...xs) - Math.min(...xs)) * mProPx * 1000) / 10 : null;
    return { hubCm: Math.round((w.hub ?? 0) * 100), seitCm: seit };
  });
}
