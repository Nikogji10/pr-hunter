// PR Hunter · Training (läuft im Hintergrund weiter), Satz-Sheets, Übung tauschen.
// Oben stehen immer Trainingszeit und Pause bis zum nächsten Satz.
import { html, useState, useRef, fmt, mmss, uhr, LIFT, liftVon, nameVon, pauseVon, stangeVon, incVon, uebung, koerperUebung, rollenText, rpeText,
  I, Sheet, Scheiben, Hantel, useTakt, useSekundenTakt, PausenTimer, KopfZeit, KopfPause, gw, gwE, einheit, inKg, inAnzeige, anpassung, stangeKg, scheibenKg, satzExtras, formel, tonnage as tonnageText } from './basis.js';
import { UebungsBild, useEffect, leseZahl, deEn, datumKurz, bilderVon, zeigeBild, sprache, langhantel, mitZusatzLast, kgSicht, koerperVon, useKgModus, KgModusSchalter } from './basis.js';
import { technikVon } from '../js/technik.js';
import { NOTIZ_CHIPS, chipsAus, mitChips } from '../js/notizchips.js';
import { AufwaermRoutine } from './aufwaermroutine.js';
import { kuerzeTraining, restMinuten } from '../js/kuerzen.js';
import { PartnerLeiste } from './zusammen.js';
import { zweiGewichte } from '../js/scheibenwechsel.js';
import { SatzVideo, SatzVideoKnopf, TempoZeile, ZielTempo } from './satzvideo.js';
import { e1rm, lastFuer, lastFuerWeit, e1rmWeit, mround, rtsPct, aufwaermen, e1rmKoerper, zusatzFuer } from '../js/rechnen.js';
import { UebungSuche } from './suche.js';
import { programmText } from './programmtexte.js';
import { BEST_E1RM, E1RM_AKTUELL, LETZTES, E1RM_QUELLE, AUSRUESTUNG as GEAR_ZULETZT, DIENSTE } from './stand.js';
import { AnpassenSheet } from './uebung.js';
import { Portal } from './basis.js';
import { InfoKnopf } from './glossar.js';
// 163 f: Vorschlag aus dem letzten Mal – obere Wdh-Zahl geschafft → mehr Gewicht, sonst eine Wdh mehr
function naechstesMal(letzter, wdhText, inc) {
  if (!(letzter?.kg > 0) || !(letzter.wdh > 0)) return null;
  const z = String(wdhText ?? '').match(/(\d+)\D+(\d+)/) ?? String(wdhText ?? '').match(/(\d+)/);
  if (!z) return null;
  const unten = Number(z[1]), oben = Number(z[2] ?? z[1]);
  return letzter.wdh >= oben ? { kg: letzter.kg + inc, wdh: unten, text: `+${gw(inc)} ${einheit()}` } : { kg: letzter.kg, wdh: letzter.wdh + 1, text: '1 Wdh mehr' };
}
// 170: Satz, aus dem ein e1RM stammt („ (160 × 6)“)
const quelleText = (q) => (q?.satz?.kg > 0 && q.satz.wdh > 0 ? ` (${gw(q.satz.kg)} × ${q.satz.wdh}${q.satz.rpe != null ? ` @ ${fmt(q.satz.rpe)}` : ''})` : '');

const e1rmFuer = (key) => E1RM_AKTUELL[key] ?? BEST_E1RM[key] ?? null;   // aktuelle Form, sonst Bestwert
const wdhText = (w) => !w ? '1' : w.amrap ? (w.ziel ? `max (Ziel ${w.ziel})` : 'max') : w.text ? w.text : w.plus ? `${w.min}+` : w.min !== w.max ? `${w.min}–${w.max}` : String(w.min);

/** Vorschlag aus e1RM und Ziel-RPE; bei Körpergewichtsübungen das Zusatzgewicht. */
function vorschlag(key, wdh, rpe, koerperKg) {
  const basis = e1rmFuer(key);
  if (!basis || !rpe) return null;
  return koerperUebung(key) ? zusatzFuer(basis, wdh, rpe, koerperKg) : lastFuerWeit(basis, wdh, rpe, incVon(key));
}

/** e1RM eines Satzes; bei Körpergewichtsübungen über die Gesamtlast. Für Rekorde ohne RPE (wie die Auswertung),
 *  mitRpe = Schätzung aus der eingetragenen RPE (Anzeige am Satz). */
export function satzE1rm(key, s, koerperKg, mitRpe = false) {
  if (!(s.wdh > 0)) return null;
  if (s.typ === 'warmup') return null;                   // Aufwärmsätze zählen nicht fürs e1RM
  const rpe = mitRpe ? s.rpe : null;
  return koerperUebung(key) ? e1rmKoerper(s.kg ?? 0, s.wdh, rpe, koerperKg, formel())?.gesamt ?? null : (mitRpe ? e1rmWeit : e1rm)(s.kg, s.wdh, rpe, formel());
}

/** Trainingstag aus planeBlock in Karten mit Sätzen; gleiche Übung hintereinander = eine Karte (Top-Satz + Back-offs). */
export function baueTraining(tag, { leichter = false, koerperKg = 88, autoFuer = null } = {}) {
  const karten = [];
  for (const u of tag.uebungen) {
    if (!u.gruppen.length) continue;                  // optionale Übung ohne Vorgabe (Candito-Kniebeugetage)
    const letzte = karten.at(-1);
    const gleich = letzte && u.key && letzte.key === u.key;
    const karte = gleich ? letzte : { id: karten.length, key: u.key, slot: !u.key && u.slot ? u.slot : null, gruppen: [] };
    if (!gleich) karten.push(karte);
    for (const g of u.gruppen) {
      const n = g.saetze?.min ?? 1;                 // Bereich „5-10“: mit 5 starten, weitere per „+ Satz“
      const wdh = g.wdh?.min ?? g.wdh?.ziel ?? 1;
      let kg = g.kg != null ? (leichter ? mround(g.kg * 0.95) : g.kg) : null;
      const kgBis = g.kgBis != null ? (leichter ? mround(g.kgBis * 0.95) : g.kgBis) : null;
      let ausE1rm = false;
      if (kg == null && u.key) { kg = vorschlag(u.key, wdh, g.rpe?.max, koerperKg); ausE1rm = kg != null; }
      // 183: Autoregulation (Option) für Zubehör – nicht für Kniebeuge/Bank/Kreuzheben und ihre Wettkampf-Varianten
      const auto = autoFuer && u.key && liftVon(u.key) === 'andere' && !koerperUebung(u.key)
        ? autoFuer(u.key, { rpe: g.rpe?.max ?? 8, wdhOben: g.wdh?.max ?? g.wdh?.min ?? null, inc: incVon(u.key) }) : null;
      if (auto) { kg = leichter ? mround(auto.kg * 0.95) : auto.kg; ausE1rm = false; }
      karte.gruppen.push({
        rolle: g.rolle ?? u.rolle, wdhText: wdhText(g.wdh), rpe: g.rpe, notiz: g.notiz, vorschlag: ausE1rm, saetzeText: g.saetze?.text ?? null,
        gekuerzt: g.gekuerzt, kgBis, ...(auto ? { auto } : {}),
        saetze: Array.from({ length: n }, () => ({ kg, kgPlan: kg, wdh, rpe: null, erledigt: false, e1rm: null, pr: false, geaendert: false })),
      });
    }
  }
  return karten;
}

export const alleSaetze = (t) => t.karten.flatMap((k) => k.gruppen.flatMap((g) => g.saetze));

/** 216: Beschwerden – betroffene Übungen ersetzen (Gewicht aus der eigenen Form) oder 20 % leichter; Hinweis als Notiz in der Karte. */
export function beschwerdenAnwenden(karten, anpassung, koerperKg, regionName) {
  return karten.map((k) => {
    const a = k.key && anpassung.get(k.key);
    if (!a) return k;
    const n = structuredClone(k), alt = k.key;
    if (a.ersatz) {
      n.key = a.ersatz;
      for (const g of n.gruppen) {
        const kg = vorschlag(a.ersatz, g.saetze[0]?.wdh ?? 8, g.rpe?.max ?? 8, koerperKg);
        g.vorschlag = kg != null;
        for (const s of g.saetze) { s.kg = kg; s.kgPlan = kg; s.geaendert = false; }
      }
      n.notiz = `🩹 ${regionName(a.region)}: ${nameVon(a.ersatz)} statt ${nameVon(alt)}`;
    } else if (a.leichter) {
      for (const g of n.gruppen) for (const s of g.saetze) if (s.kg > 0) { s.kg = mround(s.kg * 0.8, incVon(alt)); s.kgPlan = s.kg; }
      n.notiz = `🩹 ${regionName(a.region)}: 20 % leichter`;
    }
    return n;
  });
}

/** 194: Karten aus dem Stand eines Trainingspartners – gleiche Übungen, Satzzahl und Wdh, Gewicht aus der eigenen Form (RPE 8). */
export function kartenAusStand(stand, koerperKg) {
  return stand.filter((u) => u.k && u.s?.length).map((u, i) => {
    const wdh0 = u.s[0][1] || 8, kg = vorschlag(u.k, wdh0, 8, koerperKg);
    return { id: i, key: u.k, slot: null, gruppen: [{ rolle: null, wdhText: String(wdh0), rpe: null, notiz: null, vorschlag: kg != null, saetzeText: null,
      saetze: u.s.map(([, wdh]) => ({ kg, kgPlan: kg, wdh: wdh || wdh0, rpe: null, erledigt: false, e1rm: null, pr: false, geaendert: false })) }] };
  });
}

/** 248: Ausrüstung vom letzten Mal (Gürtel, Bandagen …) je Arbeitssatz übernehmen; mehr Sätze als letztes Mal → wie der
 *  letzte. Nur offene Sätze ohne eigene Angabe; ersetzen = bisherige Angabe offener Sätze vorher entfernen (Übung getauscht). */
export function ausruestungUebernehmen(karte, { ersetzen = false } = {}) {
  const letzte = GEAR_ZULETZT[karte.key];
  let n = 0;
  for (const g of karte.gruppen ?? []) for (const s of g.saetze) {
    if (s.typ === 'warmup' || s.erledigt) continue;
    if (ersetzen && s.extra?.gear) { const { gear, ...rest } = s.extra; s.extra = rest; }
    const gear = letzte?.length ? letzte[Math.min(n, letzte.length - 1)] : null;
    n++;
    if (gear?.length && !s.extra?.gear?.length) s.extra = { ...(s.extra ?? {}), gear: [...gear] };
  }
  return karte;
}

/** 249: Cues, Rack und Geräte-Einstellungen in der Karte – antippen öffnet „Übung anpassen“; bei Geräten, Kabel und
 *  Langhantel ohne Eintrag ein kleiner Knopf, damit Sitzhöhe & Co. gleich im Training gespeichert werden können. */
function GeraetZeile({ k, a }) {
  const [auf, setAuf] = useState(false), [, neu] = useState(0);
  const geraet = Object.entries(a?.geraet ?? {}), hat = !!(a?.cues || a?.rack || geraet.length);
  const kann = !!DIENSTE.speichereAnpassung && !!k.key;
  const passt = ['machine', 'cable', 'barbell', 'smith machine'].includes(uebung(k.key)?.eq);
  if (!hat && !(kann && passt)) return null;
  const inhalt = html`${a?.cues ? html`<span>${a.cues}</span>` : null}${a?.rack ? html`<span class="rack">Rack ${a.rack}</span>` : null}
    ${geraet.map(([n, w]) => html`<span key=${n} class="rack" translate="no">${`${n} ${w}`}</span>`)}`;
  return html`${hat ? (kann ? html`<button class="cue cue-knopf" onClick=${() => setAuf(true)} aria-label=${deEn('Einstellungen bearbeiten', 'Edit settings')}>${inhalt}</button>` : html`<div class="cue">${inhalt}</div>`)
      : html`<button class="ex-geraet" onClick=${() => setAuf(true)}>⚙ ${deEn('Sitzhöhe & Co. speichern', 'Save seat height etc.')}</button>`}
    ${auf ? html`<${Portal}><${AnpassenSheet} schluessel=${k.key} zu=${() => { setAuf(false); neu((x) => x + 1); }}/><//>` : null}`;
}

/** Übung außerhalb des Plans: 3 × 8, Gewicht aus der aktuellen Form für RPE 8 (ohne e1RM leer). */
function neueKarte(key, karten, koerperKg) {
  const kg = vorschlag(key, 8, 8, koerperKg);
  return ausruestungUebernehmen({ id: Math.max(-1, ...karten.map((k) => k.id)) + 1, key, slot: null, gruppen: [{
    rolle: null, wdhText: '8', rpe: null, notiz: null, vorschlag: kg != null, saetzeText: null,
    saetze: Array.from({ length: 3 }, () => ({ kg, wdh: 8, rpe: null, erledigt: false, e1rm: null, pr: false, geaendert: false })),
  }] });
}

function setzeUebung(karte, key, koerperKg) {
  karte.key = key; karte.slot = null;
  for (const g of karte.gruppen) {
    const kg = vorschlag(key, g.saetze[0].wdh, g.rpe?.max ?? 8, koerperKg);
    g.vorschlag = kg != null;
    for (const s of g.saetze) if (!s.erledigt) { s.kg = kg; s.geaendert = false; }   // ohne e1RM leer lassen statt 0 kg
  }
  ausruestungUebernehmen(karte, { ersetzen: true });
}

// Trainingszeit im Kopf: tickt als eigener Baustein jede Sekunde – früher zeichnete dafür das ganze Training jede Sekunde neu
function TrainingsUhr({ start }) {
  useSekundenTakt(start);
  return html`<div class="row" style="gap:8px;align-items:baseline"><span class="clock">${uhr((Date.now() - start) / 1000)}</span><span class="muted" style="font-size:12px">Trainingszeit</span></div>`;
}

export function Training({ t, setT, timer, setTimer, einst, toast, lichter, minimieren, beenden, zuVerlauf, partner = [] }) {
  const [sheet, setSheet] = useState(null);
  const aktuell = (() => {
    for (const [ki, k] of t.karten.entries()) if (k.key) for (const [gi, g] of k.gruppen.entries()) for (const [si, x] of g.saetze.entries()) if (!x.erledigt) return [ki, gi, si];
    return null;
  })();
  // Fokus: die Übung mit dem nächsten offenen Satz; die übrigen treten zurück, solange sie aufgeklappt ist
  const fokus = !t.bearbeiten && aktuell && !t.karten[aktuell[0]].zu ? aktuell[0] : null;
  const kg = einst.koerpergewicht;
  const aendere = (f) => setT((alt) => { const karten = structuredClone(alt.karten); f(karten); return { ...alt, karten }; });
  const satz = (ki, gi, si, f) => aendere((ks) => f(ks[ki].gruppen[gi].saetze[si], ks[ki].gruppen[gi], ks[ki]));
  const pauseFuer = (k, g) => pauseVon(k.key, g.rolle, einst.pausen), istHaupt = (key) => liftVon(key) !== 'andere';   // 192

  const abhaken = (ki, gi, si) => {
    const k = t.karten[ki], g = k.gruppen[gi], s = g.saetze[si];
    if (s.erledigt) { satz(ki, gi, si, (x) => { x.erledigt = false; x.pr = false; x.e1rm = null; }); return; }
    const wert = satzE1rm(k.key, s, kg);
    const heute = t.karten.filter((kk) => kk.key === k.key).flatMap((kk) => kk.gruppen.flatMap((gg) => gg.saetze)).filter((x) => x.erledigt && x.e1rm).map((x) => x.e1rm);
    const bisher = Math.max(BEST_E1RM[k.key] ?? Infinity, ...heute);
    const pr = wert != null && (s.kg > 0 || koerperUebung(k.key)) && wert > bisher;
    satz(ki, gi, si, (x) => { x.erledigt = true; x.e1rm = wert; x.pr = pr; x.zeit = new Date().toISOString(); });
    if (pr) lichter({ gold: true, titel: 'Neuer Rekord', text: `${nameVon(k.key)} · e1RM ${gwE(wert, 1)}` });
    else if (['top', 'test'].includes(g.rolle) && s.wdh > 0) lichter({ gold: false, titel: 'Gültiger Versuch', text: `${gwE(s.kg)} × ${s.wdh}` });
    // Supersatz: ohne Pause zur nächsten Übung der Gruppe; die Pause läuft erst nach der letzten Übung der Runde
    if (k.supersatz) {
      const gruppe = t.karten.map((kk, i) => [kk, i]).filter(([kk]) => kk.supersatz === k.supersatz);
      const weiter = gruppe.filter(([, i]) => i > ki).map(([kk]) => kk).find((kk) => kk.gruppen.some((gg) => gg.saetze.some((x) => !x.erledigt)));
      if (weiter) { setTimer(null); toast({ titel: 'Supersatz', text: `Weiter mit ${nameVon(weiter.key)}` }); return; }
    }
    const naechster = g.saetze[si + 1] ?? k.gruppen[gi + 1]?.saetze[0] ?? t.karten[ki + 1]?.gruppen[0]?.saetze[0];
    const naechsteKarte = g.saetze[si + 1] || k.gruppen[gi + 1] ? k : t.karten[ki + 1];
    let pause = pauseVon(k.key, g.rolle, einst.pausen), grund = null;
    if (t.kurz && liftVon(k.key) === 'andere') { pause = Math.round(pause * 0.7); grund = deEn('Wenig Zeit', 'Short on time'); }   // 192
    // 195: Pause nach Anstrengung (Einstellung) – RPE 9,5/10 länger, RPE ≤ 6 kürzer; Aufwärmsätze nicht
    if (einst.pauseNachRpe && s.rpe != null && s.typ !== 'warmup') {
      if (s.rpe >= 10) { pause += 60; grund = '+60 s · RPE 10'; }
      else if (s.rpe >= 9.5) { pause += 30; grund = '+30 s · RPE 9,5'; }
      else if (s.rpe <= 6) { pause = Math.max(30, pause - 30); grund = `−30 s · RPE ${fmt(s.rpe)}`; }
    }
    setTimer({ beginn: Date.now(), anfang: Date.now(), ende: Date.now() + pause * 1000, dauer: pause, start0: pause, fertig: false, grund,   // anfang: 312 Gesamtpause
      naechster: naechster ? `${gwE(naechster.kg)} × ${naechster.wdh}` : 'letzter Satz geschafft',
      naechsterUebung: naechster && naechsteKarte?.key ? nameVon(naechsteKarte.key) : null, naechsterKg: naechster?.kg ?? null, naechsterWdh: naechster?.wdh ?? null });
    // Letzter Satz der Übung: einklappen, die nächste offene Übung aufklappen – 252: mit Technik-Bewertung erst nach der Bewertung
    if (k.gruppen.every((gg, gj) => gg.saetze.every((x, sj) => x.erledigt || (gj === gi && sj === si)))
      && !(einst.technikBewertung && s.typ !== 'warmup')) aendere(weiterZurNaechsten(ki));
  };

  const gesamt = alleSaetze(t);
  return html`<div class="screen">
    <header class="topbar kopf-training">
      <div class="row" style="width:100%">
        <button class="iconbtn" onClick=${minimieren} aria-label="Training im Hintergrund weiterlaufen lassen">${I.runter}</button>
        <div style="flex:1;min-width:0"><div class="eyebrow">${t.titel}${einst.cut ? ' · Cut' : ''}</div>
          ${t.bearbeiten ? html`<div class="muted" style="font-size:13px">Gespeichertes Training ändern</div>`
            : timer ? html`<${KopfZeit} timer=${timer} start=${t.start}/>`
            : html`<${TrainingsUhr} start=${t.start}/>`}</div>
        <button class="btn btn-chalk btn-sm" onClick=${() => setSheet({ art: 'ende' })}>${t.bearbeiten ? 'Fertig' : 'Beenden'}</button>
      </div>
      ${timer ? html`<div style="width:100%"><${KopfPause} timer=${timer} setTimer=${setTimer}/></div>` : null}
      <div class="fortschritt" style="width:100%" role="progressbar" aria-valuemin="0" aria-valuemax=${gesamt.length} aria-valuenow=${gesamt.filter((s) => s.erledigt).length}
        aria-label="Erledigte Sätze">${t.karten.map((k) => {
          const s = k.gruppen.flatMap((g) => g.saetze);
          const f = s.filter((x) => x.erledigt).length / s.length;   // 320: Lichtpunkt nur an der Übung, die gerade läuft
          return html`<div key=${k.id} style=${`flex:${s.length}`}><i class=${f > 0 && f < 1 ? 'spitze' : null} style=${`width:${f * 100}%`}></i></div>`;
        })}</div>
    </header>

    ${partner.map((p) => html`<${PartnerLeiste} key=${p.id} p=${p}/>`)}
    ${!t.bearbeiten && t.karten.some((k) => k.key) && alleSaetze(t).some((s) => !s.erledigt) ? html`<div class="zeit-leiste">
      <span class="muted">${deEn(`Noch ca. ${restMinuten(t.karten, pauseFuer, { kurz: t.kurz, istHaupt })} min`, `About ${restMinuten(t.karten, pauseFuer, { kurz: t.kurz, istHaupt })} min left`)}</span>
      <button class="chip" onClick=${() => setSheet({ art: 'zeit' })}>${t.kurz ? deEn('⏱ Gekürzt', '⏱ Shortened') : deEn('⏱ Wenig Zeit?', '⏱ Short on time?')}</button></div>` : null}
    ${einst.mobility === true && !t.bearbeiten && !t.aufwaermFertig && t.karten.some((k) => k.key) && !alleSaetze(t).some((s) => s.erledigt)
      ? html`<${AufwaermRoutine} keys=${t.karten.map((k) => k.key).filter(Boolean)} fertig=${() => setT((alt) => ({ ...alt, aufwaermFertig: true }))}/>` : null}
    ${t.karten.map((k, ki) => k.slot ? html`<section class=${`card ex ${fokus != null ? 'gedimmt' : ''}`} key=${k.id}>
        <div class="ex-head"><div class="badge" style="background:var(--raised);color:var(--muted)">+</div>
          <div style="min-width:0"><p class="ex-title">${k.slot.label}</p>
            <div class="ex-meta">${k.gruppen[0].saetze.length} × ${k.gruppen[0].wdhText}${k.gruppen[0].rpe ? ` · ${rpeText(k.gruppen[0].rpe)}` : ''} · Übung wählen</div></div></div>
        <div class="slot"><${UebungSuche} id=${`slot-${ki}`} familien=${k.slot.families?.length ? k.slot.families : null} onWahl=${(key) => aendere((ks) => setzeUebung(ks[ki], key, kg))}/></div>
      </section>`
      : html`<${Karte} key=${k.id} k=${k} ki=${ki} karten=${t.karten} abhaken=${abhaken} aendere=${aendere} setSheet=${setSheet} einst=${einst} zuVerlauf=${zuVerlauf} bearbeiten=${!!t.bearbeiten} aktuell=${aktuell}
          gedimmt=${fokus != null && fokus !== ki}/>`)}

    <section class="card pad stack">
      <span class="viz-t">${t.karten.length ? 'Weitere Übung' : 'Erste Übung wählen'}</span>
      <${UebungSuche} id="neue-uebung" platzhalter="Übung suchen, z. B. Rudern" onWahl=${(key) => {
        aendere((ks) => ks.push(neueKarte(key, ks, kg)));
        toast({ titel: 'Übung hinzugefügt', text: nameVon(key) });
      }}/>
    </section>

    ${sheet?.art === 'kg' && html`<${KgSheet} t=${t} s=${sheet} zu=${() => setSheet(null)} satz=${satz} koerperKg=${kg}/>`}
    ${sheet?.art === 'wdh' && html`<${WdhSheet} t=${t} s=${sheet} zu=${() => setSheet(null)} satz=${satz}/>`}
    ${sheet?.art === 'rpe' && html`<${SatzSheet} t=${t} s=${sheet} zu=${() => setSheet(null)} satz=${satz} aendere=${aendere} koerperKg=${kg}/>`}
    ${sheet?.art === 'video' && t.karten[sheet.ki]?.gruppen[sheet.gi]?.saetze[sheet.si] && html`<${SatzVideo} satz=${t.karten[sheet.ki].gruppen[sheet.gi].saetze[sheet.si]}
      uebungKey=${t.karten[sheet.ki].key} uebungName=${nameVon(t.karten[sheet.ki].key)} lift=${liftVon(t.karten[sheet.ki].key)} zu=${() => setSheet(null)}
      geschwister=${t.karten[sheet.ki].gruppen.flatMap((g) => g.saetze).filter((s) => s.erledigt)}
      speichern=${(patch) => aendere((ks) => { const x = ks[sheet.ki]?.gruppen[sheet.gi]?.saetze[sheet.si]; if (!x) return; const e = { ...(x.extra ?? {}), ...patch };
        for (const k of Object.keys(e)) if (e[k] == null) delete e[k]; x.extra = Object.keys(e).length ? e : undefined; })}/>`}
    ${sheet?.art === 'unotiz' && html`<${UebungNotizSheet} t=${t} ki=${sheet.ki} zu=${() => setSheet(null)} aendere=${aendere}/>`}
    ${sheet?.art === 'tausch' && html`<${Sheet} zu=${() => setSheet(null)} label="Übung tauschen">
      <div><div class="eyebrow">Übung tauschen</div><h2 class="h2">${nameVon(t.karten[sheet.ki].key)}</h2></div>
      <${UebungSuche} id="tausch" familien=${[uebung(t.karten[sheet.ki].key)?.f].filter(Boolean)}
        onWahl=${(key) => { aendere((ks) => setzeUebung(ks[sheet.ki], key, kg)); setSheet(null); toast({ titel: 'Übung getauscht', text: nameVon(key) }); }}/>
    <//>`}
    ${sheet?.art === 'zeit' && html`<${Sheet} zu=${() => setSheet(null)} label="Wenig Zeit">
      <h2 class="h2">${deEn('Wie viel Zeit hast du noch?', 'How much time do you have left?')}</h2>
      <p class="muted" style="margin:0;font-size:13.5px">${deEn('Kniebeuge, Bank und Kreuzheben bleiben wie geplant. Beim Zubehör: höchstens 2 Sätze, paarweise als Supersatz, kürzere Pausen – und wenn es nicht reicht, fallen die letzten Übungen weg.',
        'Squat, bench and deadlift stay as planned. Accessories: at most 2 sets, paired as supersets, shorter rests – and if that is not enough, the last exercises are dropped.')}</p>
      <div class="zeit-wahl">${[20, 30, 45, 60].map((m) => html`<button key=${m} class="btn btn-soft" onClick=${() => {
        const r = kuerzeTraining(t.karten, m, pauseFuer, istHaupt);
        setT((alt) => ({ ...alt, karten: r.karten, kurz: alt.kurz || r.kurz })); setSheet(null);
        toast(r.schritte.length ? { titel: deEn(`Auf ca. ${r.minuten} min gekürzt`, `Shortened to about ${r.minuten} min`), text: r.entfernt.length
          ? deEn(`Weggelassen: ${r.entfernt.map((x) => nameVon(x)).join(', ')}`, `Dropped: ${r.entfernt.map((x) => nameVon(x)).join(', ')}`) : deEn('Zubehör gekürzt, Hauptübungen unverändert.', 'Accessories shortened, main lifts unchanged.') }
          : r.minuten > m ? { titel: deEn('Nur Hauptübungen offen', 'Only main lifts left'), text: deEn(`Die bleiben wie geplant (ca. ${r.minuten} min). Kürzer nur, wenn du selbst Sätze streichst.`, `They stay as planned (about ${r.minuten} min). Shorter only if you remove sets yourself.`) }
          : { titel: deEn('Passt schon', 'Fits already'), text: deEn(`Das Training dauert nur noch ca. ${r.minuten} min.`, `The workout only takes about ${r.minuten} more min.`) });
      }}>${`${m} min`}</button>`)}</div>
    <//>`}
    ${sheet?.art === 'ende' && html`<${EndeSheet} t=${t} zu=${() => setSheet(null)} beenden=${beenden}/>`}
    ${sheet?.art === 'entfernen' && t.karten[sheet.ki] && html`<${Sheet} zu=${() => setSheet(null)} label="Übung entfernen">
      <div><div class="eyebrow">Übung entfernen</div><h2 class="h2">${nameVon(t.karten[sheet.ki].key)}</h2></div>
      <p style="margin:0">${t.karten[sheet.ki].gruppen.some((g) => g.saetze.some((s) => s.erledigt)) ? 'Auch die schon abgehakten Sätze dieser Übung fallen weg.' : 'Die Übung verschwindet aus diesem Training.'}</p>
      <div class="row"><button class="btn btn-soft" style="flex:1" onClick=${() => setSheet(null)}>Behalten</button>
        <button class="btn btn-gefahr" style="flex:1" onClick=${() => { const name = nameVon(t.karten[sheet.ki].key); aendere((ks) => ks.splice(sheet.ki, 1)); setSheet(null); toast({ titel: 'Übung entfernt', text: name }); }}>Entfernen</button></div>
    <//>`}
  </div>`;
}

/** Wischen auf einer Übung: nach links = entfernen (mit Rückfrage), nach rechts = ein-/ausklappen. Senkrecht scrollt normal.
 *  Die Karte folgt dem Finger 1:1 (hinter der Schwelle mit Widerstand); beim Loslassen gleitet sie zurück bzw. hinaus. */
const SCHWELLE = 90;
function useWischen(links, rechts) {
  const z = useRef(null), el = useRef(null);
  const start = (e) => { const p = e.touches[0]; z.current = { x: p.clientX, y: p.clientY, dx: 0, an: false, aus: false }; };
  const zug = (e) => {
    const s = z.current; if (!s || s.aus) return;
    const p = e.touches[0], dx = p.clientX - s.x, dy = p.clientY - s.y;
    if (!s.an) { if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return; if (Math.abs(dx) < 1.5 * Math.abs(dy) || e.target.closest?.('.slot, input')) { s.aus = true; return; } s.an = true; s.x = p.clientX; }
    s.dx = p.clientX - s.x;
    const weg = Math.abs(s.dx) <= SCHWELLE ? s.dx : Math.sign(s.dx) * (SCHWELLE + (Math.abs(s.dx) - SCHWELLE) * 0.35);
    const k = el.current;
    k.style.transition = 'none';
    k.style.transform = `translateX(${weg}px)`;
    k.dataset.wisch = s.dx < 0 ? 'links' : 'rechts';
    k.dataset.scharf = String(Math.abs(s.dx) > SCHWELLE);
  };
  const ende = () => {
    const s = z.current; z.current = null;
    const k = el.current;
    if (!k || !s?.an) return;
    delete k.dataset.wisch; delete k.dataset.scharf;
    const ausloesen = Math.abs(s.dx) > SCHWELLE;
    if (ausloesen && s.dx > 0) {
      // Einklappen: kurz weiter nach rechts gleiten, dann umschalten und zurückfedern
      k.style.transition = 'transform .14s ease-out'; k.style.transform = `translateX(${SCHWELLE * 1.4}px)`;
      setTimeout(() => { k.style.transition = 'transform .28s cubic-bezier(.2, .9, .3, 1.2)'; k.style.transform = ''; rechts(); }, 140);
      return;
    }
    k.style.transition = 'transform .3s cubic-bezier(.2, .9, .3, 1.15)';
    k.style.transform = '';
    if (ausloesen) links();
  };
  return { ref: el, onTouchStart: start, onTouchMove: zug, onTouchEnd: ende, onTouchCancel: ende };
}

// Akkordeon (159): eine Übung aufklappen klappt alle anderen zu
const nurOffen = (ki) => (ks) => { ks.forEach((x, j) => { if (x.key) x.zu = j !== ki; }); };
// Übung zuklappen und die nächste mit offenen Sätzen aufklappen
const weiterZurNaechsten = (ki) => (ks) => {
  ks[ki].zu = true;
  const n = ks.findIndex((kk, j) => j > ki && kk.key && kk.gruppen.some((gg) => gg.saetze.some((x) => !x.erledigt)));
  if (n >= 0) ks[n].zu = false;
};

function Karte({ k, ki, karten, abhaken, aendere, setSheet, einst, zuVerlauf, bearbeiten = false, aktuell = null, gedimmt = false }) {
  const wisch = useWischen(() => setSheet({ art: 'entfernen', ki }), () => aendere(k.zu ? nurOffen(ki) : (ks) => { ks[ki].zu = true; }));
  const [technik, setTechnik] = useState(false);             // 163 e: Technik (Bilder + Hinweise) in der Karte aufgeklappt
  useKgModus();                                              // 309: Schalter Gesamt/Zusatz zeichnet die Karte neu
  const videoAn = einst.satzVideo !== false && typeof indexedDB !== 'undefined';   // 268: Satz-Video, Standard an
  if (k.zu) {
    const alle = k.gruppen.flatMap((g) => g.saetze), fertig = alle.filter((s) => s.erledigt).length;
    return html`<section class=${`card ex eingeklappt ${gedimmt ? 'gedimmt' : ''}`} ...${wisch}>
      <button class="ex-zu" onClick=${() => aendere(nurOffen(ki))} aria-label=${`${nameVon(k.key)} aufklappen`}>
        <${UebungsBild} schluessel=${k.key} groesse=${32}/><b>${nameVon(k.key)}</b>
        <span class=${fertig === alle.length ? 'ok' : 'muted'}>${fertig}/${alle.length} ${fertig === alle.length ? '✓' : 'Sätze'}</span></button>
    </section>`;
  }
  const lift = liftVon(k.key), letzte = LETZTES[k.key], g0 = k.gruppen[0], koerper = koerperUebung(k.key), a = anpassung(k.key);
  const aufw = !bearbeiten && langhantel(k.key) && g0.saetze[0].kg > 40 ? aufwaermen(g0.saetze[0].kg, { stange: stangeKg(), inventar: scheibenKg() }) : [];
  const naechste = karten[ki + 1];
  // Errechnetes 1RM heute: bester abgehakter Satz, sonst der aktuelle Satz dieser Übung (live beim Ändern)
  const heute1rm = (() => {
    const kand = k.gruppen.flatMap((g, gi) => g.saetze.map((s, si) => ({ s, jetzt: aktuell && aktuell[0] === ki && aktuell[1] === gi && aktuell[2] === si })))
      .filter(({ s, jetzt }) => (s.erledigt || jetzt) && s.wdh > 0 && (s.kg > 0 || koerper) && s.typ !== 'warmup');
    const werte = kand.map(({ s }) => satzE1rm(k.key, s, einst.koerpergewicht, true)).filter((v) => v != null);
    return werte.length ? Math.max(...werte) : null;
  })();
  const supersatz = (an) => aendere((ks) => {
    if (an) { const gruppe = ks[ki].supersatz ?? ks[ki + 1]?.supersatz ?? Math.max(0, ...ks.map((x) => x.supersatz ?? 0)) + 1; ks[ki].supersatz = gruppe; ks[ki + 1].supersatz = gruppe; }
    else { const gruppe = ks[ki].supersatz; for (const x of ks) if (x.supersatz === gruppe) x.supersatz = undefined; }
  });
  return html`<section class=${`card ex ${k.supersatz ? 'supersatz' : ''} ${gedimmt ? 'gedimmt' : ''}`} ...${wisch}>
    ${k.supersatz ? html`<div class="ss-marke">Supersatz ${String.fromCharCode(64 + k.supersatz)}</div>` : null}
    <div class="ex-head">
      <button class="bild-knopf" onClick=${() => zuVerlauf(k.key)} aria-label="Verlauf und Chart dieser Übung" style=${lift === 'andere' ? '' : `--c:${LIFT[lift].farbe}`}><${UebungsBild} schluessel=${k.key} groesse=${48}/></button>
      <div style="min-width:0;flex:1"><button class="ex-title titel-knopf" onClick=${() => aendere((ks) => { ks[ki].zu = true; })} aria-label=${`${nameVon(k.key)} zuklappen`}>${nameVon(k.key)}</button>
        <div class="ex-meta">${letzte ? html`Letztes Mal <b>${letzte[2] ? `${gw(letzte[2].kg ?? 0)} × ${letzte[2].wdh}${letzte[2].rpe != null ? ` @ ${fmt(letzte[2].rpe)}` : ''}` : letzte[0]}</b> · ${letzte[1]}` : 'Noch kein Eintrag'}</div>
        ${/* 175: Bestwert und heutiger Wert als eigene Zeile mit Pillen statt einer langen Textzeile */ ''}
        ${einst.trainingsart === 'einfach' ? (() => {
          // 151/163: einfache Ansicht – statt 1RM-Werten ein klarer Vorschlag bzw. beim ersten Mal ein Starthinweis
          const m = !letzte?.[2] && String(letzte?.[0] ?? '').match(/([\d.,]+) × (\d+)/);     // Demo/alte Daten: nur Text
          const v = naechstesMal(letzte?.[2] ?? (m ? { kg: Number(m[1].replace(',', '.')), wdh: Number(m[2]) } : null), g0?.wdhText, incVon(k.key));
          return v ? html`<div class="ex-werte"><span class="vorschlag">${`Heute: ${gw(v.kg)} × ${v.wdh} (${v.text})`}</span></div>`
            : !letzte ? html`<div class="ex-werte"><span class="erstes-mal">Erstes Mal: leicht anfangen – ein Gewicht, mit dem alle Wdh sauber gehen</span></div>` : null;
        })()
        : BEST_E1RM[k.key] || heute1rm ? html`<div class="ex-werte">${BEST_E1RM[k.key] ? html`<span class="best-1rm" title=${E1RM_QUELLE[k.key]?.best ? datumKurz(E1RM_QUELLE[k.key].best.datum) : ''}>1RM ${gwE(kgSicht(k.key, BEST_E1RM[k.key], koerperVon(E1RM_QUELLE[k.key]?.best?.satz) ?? einst.koerpergewicht), 1)}${quelleText(E1RM_QUELLE[k.key]?.best)}</span>` : null}${heute1rm ? html`<span class="heute-1rm" title="Errechnet aus Gewicht × Wdh (mit RPE, falls eingetragen)">heute ≈ ${gwE(kgSicht(k.key, heute1rm, einst.koerpergewicht), 1)}</span>` : null}${mitZusatzLast(k.key) ? html`<${KgModusSchalter} klein=${true}/>` : null}</div>` : null}
        ${(() => {   // 207: beim aktuellen Satz – ab wie vielen Wdh wäre das ein neues e1RM (nicht bei Powerlifting: dort wird geplant getestet)
          if (einst.trainingsart !== 'einfach' || bearbeiten || !aktuell || aktuell[0] !== ki || !BEST_E1RM[k.key]) return null;
          const s = k.gruppen[aktuell[1]]?.saetze[aktuell[2]];
          if (!(s?.kg > 0) && !koerperUebung(k.key)) return null;
          const ab = Array.from({ length: 30 }, (_, i) => i + 1).find((r) => (satzE1rm(k.key, { kg: s.kg ?? 0, wdh: r }, einst.koerpergewicht) ?? 0) > BEST_E1RM[k.key]);
          return ab ? html`<div class="ex-werte"><span class="rekord-ab">${deEn(`🏆 Mit ${gw(s.kg ?? 0)} ${einheit()} × ${ab} wäre das ein neuer Rekord`, `🏆 ${gw(s.kg ?? 0)} ${einheit()} × ${ab} would be a new PR`)}</span></div>` : null;
        })()}
        ${(() => { const au = k.gruppen.find((g) => g.auto)?.auto; return au ? html`<div class="ex-werte"><span class=${`vorschlag auto ${au.art}`}>${`Auto: ${au.text[sprache() === 'en' ? 1 : 0]}`}</span></div>` : null; })()}
        <${GeraetZeile} k=${k} a=${a}/>
        ${k.notiz ? html`<div class="cue notiz">${k.notiz}</div>` : null}</div>
      <div class="ex-akt">
        <button class="mini akzent" onClick=${() => zuVerlauf(k.key)} aria-label="Verlauf und Chart dieser Übung">${I.statistik}</button>
        <button class="mini" onClick=${() => setSheet({ art: 'tausch', ki })} aria-label="Übung tauschen">${I.tausch}</button>
        <button class=${`mini ${technik ? 'akzent' : ''}`} aria-pressed=${String(technik)} onClick=${() => setTechnik(!technik)} aria-label="Technik">${I.technik}</button>
      </div>
    </div>
    ${technik ? (() => {
      const bilder = bilderVon(k.key), en = sprache() === 'en';
      return html`<div class="technik">
        ${bilder.length ? html`<div class="technik-bilder">${bilder.map((u, i) => html`<button key=${u} onClick=${() => zeigeBild(bilder, nameVon(k.key))} aria-label=${i ? 'Endposition vergrößern' : 'Startposition vergrößern'}>
          <img src=${u} alt="" loading="lazy" onError=${(e) => { e.currentTarget.parentElement.style.display = 'none'; }}/><small>${i ? 'Ende' : 'Start'}</small></button>`)}</div>` : null}
        <ul>${technikVon(uebung(k.key)).map(([de, enText]) => html`<li key=${de} translate="no">${en ? enText : de}</li>`)}</ul>
      </div>`;
    })() : null}
    ${k.gruppen.map((g, gi) => html`<div key=${gi}>
      <div class="group-h">
        <span class="row" style="gap:6px"><span class=${`tag ${['top', 'test'].includes(g.rolle) ? 'top' : ''}`}>${rollenText[g.rolle] ?? (programmText(g.saetzeText) ?? 'Arbeitssätze')}</span>
          ${g.rpe || g.rolle ? html`<${InfoKnopf} begriff=${g.rolle === 'backoff' ? 'backoff' : g.rolle === 'top' ? 'top' : 'rpe'}/>` : null}</span>
        <span class="target">${g.wdhText ? `${g.saetze.length} × ${g.wdhText}` : `${g.saetze.length} ${g.saetze.length === 1 ? 'Satz' : 'Sätze'}`}${g.rpe ? ` · ${rpeText(g.rpe)}` : ''}${g.vorschlag ? ' · kg aus e1RM' : ''}${g.gekuerzt ? ' · Cut −1' : ''}</span>
      </div>
      ${g.kgBis && g.saetze.some((s) => !s.erledigt) ? html`<div class="spanne">
        <span>Spielraum <b>${gw(g.saetze[0].kgPlan ?? g.saetze[0].kg)}–${gw(g.kgBis)} ${einheit()}</b> – nach Tagesform wählen</span>
        <button class="chip" onClick=${() => aendere((ks) => { for (const s of ks[ki].gruppen[gi].saetze) if (!s.erledigt) { s.kg = g.kgBis; s.geaendert = true; } })}>auf ${gw(g.kgBis)}</button>
      </div>` : null}
      ${gi === 0 && aufw.length ? html`<details class="warm">
        <summary><span>Aufwärmen</span><span class="muted" style="font-size:13px">${aufw.length} Sätze bis ${gwE(aufw.at(-1).kg)}</span></summary>
        <ol>${aufw.map((w, i) => html`<li key=${i}><span class="zahl">${gwE(w.kg)}</span><span class="muted">× ${w.wdh}</span><${Scheiben} kg=${w.kg}/></li>`)}</ol>
      </details>` : null}
      ${(() => {   // 202: Top-Satz und Back-offs – schwer laden als „Back-off innen + Rest außen“ (Tipp bleibt, 03.11.)
        const g1 = k.gruppen[gi + 1];
        if (bearbeiten || !langhantel(k.key) || !['top', 'test'].includes(g.rolle) || !g1 || !(g1.saetze[0]?.kg > 0) || !(g.saetze[0]?.kg > g1.saetze[0].kg) || g1.saetze.every((s) => s.erledigt)) return null;
        const z = zweiGewichte(g.saetze[0].kg, g1.saetze[0].kg, { stange: stangeKg(), inventar: scheibenKg() });
        if (z.handgriffe >= z.handgriffeStandard) return null;
        return html`<p class="muted warm-tipp">${deEn('Tipp: Top-Satz so laden', 'Tip: load the top set like this')} <${Scheiben} kg=${g.saetze[0].kg} liste=${z.schwer} neuAb=${z.leicht.length}/>
          ${deEn(` – für die Back-offs nur die ${z.aussen.length} hellen außen abnehmen.`, ` – for the back-offs just take off the ${z.aussen.length} bright outer plates.`)}</p>`;
      })()}
      ${g.saetze.map((s, si) => {
        const extras = satzExtras(s);
        const satz1rm = s.rpe != null && (s.kg > 0 || koerper) ? satzE1rm(k.key, s, einst.koerpergewicht, true) : s.erledigt ? s.e1rm : null;
        const jetzt = aktuell && aktuell[0] === ki && aktuell[1] === gi && aktuell[2] === si;
        return html`<div key=${si} class=${`set ${s.erledigt ? 'done' : ''} ${jetzt ? 'jetzt' : ''} ${s.pr ? 'pr' : ''} ${s.typ === 'warmup' ? 'aufw' : ''}`}>
        <span class="n" title=${SATZTYP.find(([id]) => id === s.typ)?.[1] ?? null}>${SATZTYP_KURZ[s.typ] ?? si + 1}</span>
        <button class=${`cell ${s.geaendert || s.erledigt ? '' : 'plan'}`} onClick=${() => setSheet({ art: 'kg', ki, gi, si })} aria-label="Gewicht ändern">
          <span class="v">${koerper && s.kg > 0 ? '+' : ''}${gw(s.kg)}</span><span class="u">${koerper ? `${einheit()} Zusatz` : einheit()}</span></button>
        <button class=${`cell ${s.geaendert || s.erledigt ? '' : 'plan'}`} onClick=${() => setSheet({ art: 'wdh', ki, gi, si })} aria-label=${`${s.wdh} Wiederholungen ändern`}>
          <span class="v">${s.wdh}</span><span class="u">Wdh</span></button>
        <button class="cell" onClick=${() => setSheet({ art: 'rpe', ki, gi, si })} aria-label="RPE und Satzdetails">
          <span class="v">${s.rpe != null ? fmt(s.rpe) : html`<span class="muted">–</span>`}</span><span class="u">RPE${extras.length ? ' ·' : ''}</span></button>
        <button class="check" onClick=${() => abhaken(ki, gi, si)} aria-label=${s.erledigt ? 'Satz zurücknehmen' : 'Satz abhaken'}>${I.check}</button>
        ${satz1rm || extras.length || (videoAn && s.erledigt) ? html`<div class="setinfo">
          ${satz1rm ? html`<span>${s.rpe != null ? '≈ ' : ''}1RM ${gwE(satz1rm, 1)}${koerper ? ` gesamt (Zusatz ${gw(satz1rm - einst.koerpergewicht, 1)})` : ''}</span>` : null}
          ${extras.length ? html`<span class="extras">${extras.join(' · ')}</span>` : null}${s.pr ? html`<span class="prb">Rekord</span>` : null}
          ${videoAn && s.erledigt ? html`<${SatzVideoKnopf} satz=${s} oeffnen=${() => setSheet({ art: 'video', ki, gi, si })}/>` : null}</div>` : null}
        ${einst.technikBewertung && s.erledigt && s.typ !== 'warmup' ? html`<div class="technik-wahl" role="group" aria-label="Technik">
          <span class="muted">Technik</span>${[['gut', '👍'], ['schlecht', '👎']].map(([w, z]) => html`<button key=${w} aria-pressed=${String(s.extra?.technik === w)}
            aria-label=${w === 'gut' ? 'Technik gut' : 'Technik schlecht'} onClick=${() => aendere((ks) => { const x = ks[ki].gruppen[gi].saetze[si]; const e = { ...(x.extra ?? {}) }; if (e.technik === w) delete e.technik; else e.technik = w; x.extra = Object.keys(e).length ? e : undefined;
              // 252: letzter Satz bewertet → jetzt erst zuklappen
              const saetze = ks[ki].gruppen.flatMap((gg) => gg.saetze), letzter = saetze.filter((y) => y.erledigt).at(-1);
              if (e.technik && saetze.every((y) => y.erledigt) && letzter === x) weiterZurNaechsten(ki)(ks); })}>${z}</button>`)}</div>` : null}
      </div>`;
      })}
      ${g.notiz ? html`<p class="muted" style="font-size:13px;margin:6px 16px 4px">${programmText(g.notiz)}</p>` : null}
    </div>`)}
    ${videoAn ? html`<${TempoZeile} uebungKey=${k.key} lift=${liftVon(k.key)} saetze=${k.gruppen.flatMap((g) => g.saetze).filter((s) => s.erledigt)}/>
      <${ZielTempo} uebungKey=${k.key} lift=${liftVon(k.key)} kg=${k.gruppen.flatMap((g) => g.saetze).find((s) => !s.erledigt && s.typ !== 'warmup' && s.kg > 0)?.kg}/>` : null}
    <div class="ex-foot">
      <span class="satz-pm" role="group" aria-label="Sätze">
        <button class="mini" disabled=${!k.gruppen.at(-1).saetze.some((s) => !s.erledigt) || k.gruppen.flatMap((g) => g.saetze).length < 2} aria-label="Satz entfernen"
          onClick=${() => aendere((ks) => {
            const gr = ks[ki].gruppen, g = gr.at(-1), i = g.saetze.findLastIndex((s) => !s.erledigt);
            if (i >= 0) g.saetze.splice(i, 1);
            if (!g.saetze.length && gr.length > 1) gr.pop();          // leere Gruppe entfernen, sonst legt „+“ Sätze ohne Werte an
          })}>−</button>
        <span>Satz</span>
        <button class="mini" aria-label="Satz hinzufügen"
          onClick=${() => aendere((ks) => {
            const g = ks[ki].gruppen.at(-1);
            // Vorlage: letzter Satz der Gruppe, sonst der Übung; fehlen Werte, Wdh aus dem Plan und Gewicht aus dem e1RM
            const vorlage = g.saetze.at(-1) ?? ks[ki].gruppen.flatMap((x) => x.saetze).at(-1) ?? {};
            const wdh = vorlage.wdh ?? (parseInt(g.wdhText, 10) || 5);
            const kg = vorlage.kg ?? vorschlag(ks[ki].key, wdh, g.rpe?.max ?? 8, einst.koerpergewicht);
            // Video, Tempo und Technik-Bewertung gehören nur zum gefilmten Satz; Ausrüstung (Gürtel, Bänder, Ketten) bleibt.
            // Ein von Hand gewählter Sondertyp (Drop, Failure …) gilt nicht für den neuen Satz – dann die Plan-Rolle (typBasis).
            const { video, tempo, ms, technik, ...ausruestung } = vorlage.extra ?? {};
            const typ = vorlage.typBasis !== undefined ? vorlage.typBasis ?? undefined : vorlage.typ;
            g.saetze.push({ ...vorlage, kg, kgPlan: vorlage.kgPlan ?? kg, wdh, id: undefined, erledigt: false, e1rm: null, pr: false, rpe: null, zeit: null, notiz: undefined, geaendert: false,
              typ, typBasis: undefined, extra: Object.keys(ausruestung).length ? ausruestung : undefined });
          })}>+</button>
      </span>
      <button class="link" onClick=${() => setSheet({ art: 'unotiz', ki })}>${k.notiz ? 'Notiz ändern' : 'Notiz'}</button>
      ${k.supersatz ? html`<button class="link" onClick=${() => supersatz(false)}>Supersatz lösen</button>`
        : einst.supersatzKnopf && naechste && !naechste.slot ? html`<button class="link" onClick=${() => supersatz(true)}>Supersatz mit nächster</button>` : null}
      <span class="link">Pause ${mmss(pauseVon(k.key, g0.rolle, einst.pausen))}</span>
    </div>
  </section>`;
}

// Eingabeart im Gewichts-/Wdh-Fenster: Tippen (Tastatur) oder Knöpfe; die zuletzt genutzte bleibt auf dem Gerät gemerkt
const EINGABE = 'prh-eingabe';
const merkeEingabe = (tippen) => { try { localStorage.setItem(EINGABE, tippen ? 'tippen' : 'knoepfe'); } catch { /* egal */ } };

/** Große Zahl: startet immer als Anzeige (keine Tastatur beim Öffnen), erst Antippen der Zahl öffnet die Tastatur. */
function GrossZahl({ id, text, setze, einheitText, ganz = false, tippen, setTippen, fertig }) {
  const feld = useRef(null);
  const [eingabe, setEingabe] = useState(text);
  useEffect(() => { if (tippen) { setEingabe(text); feld.current?.focus(); feld.current?.select(); } }, [tippen]);
  if (!tippen) return html`<button class="big big-knopf" onClick=${() => { setTippen(true); merkeEingabe(true); }} aria-label="Zahl eintippen">${text}<small>${einheitText}</small></button>`;
  return html`<label class="big big-eingabe" for=${id}><input id=${id} ref=${feld} type="text" inputmode=${ganz ? 'numeric' : 'decimal'} enterkeyhint="done" value=${eingabe}
    onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); setTimeout(() => fertig?.(), 0); } }}
    onInput=${(e) => { const v = e.currentTarget.value; setEingabe(v); const n = leseZahl(v); if (n != null) setze(ganz ? Math.max(0, Math.round(n)) : n); }}/><small>${einheitText}</small></label>`;
}

function KgSheet({ t, s: z, zu, satz, koerperKg }) {
  const k = t.karten[z.ki], g = k.gruppen[z.gi], s = g.saetze[z.si], inc = incVon(k.key), koerper = koerperUebung(k.key);
  const [kg, setKg] = useState(s.kg ?? vorschlag(k.key, s.wdh ?? (parseInt(g.wdhText, 10) || 5), g.rpe?.max ?? 8, koerperKg) ?? 0);
  const [alle, setAlle] = useState(true);
  const [tippen, setTippen] = useState(false);
  const knopf = (f) => { setTippen(false); merkeEingabe(false); f(); };
  const best = BEST_E1RM[k.key];
  const zielRpe = s.rpe ?? g.rpe?.max ?? 9;
  const ok = () => {
    for (let i = z.si; i < (alle ? g.saetze.length : z.si + 1); i++) {
      satz(z.ki, z.gi, i, (x) => { if (i === z.si || !x.erledigt) { x.kg = kg; x.geaendert = true; } });
    }
    zu();
  };
  return html`<${Sheet} zu=${zu} label="Gewicht">
    <div><div class="eyebrow">${koerper ? 'Zusatzgewicht' : 'Gewicht'} · Satz ${z.si + 1}</div><h2 class="h2">${nameVon(k.key)}</h2></div>
    <${GrossZahl} id="kg-zahl" text=${`${koerper && kg > 0 ? '+' : ''}${gw(kg)}`} einheitText=${einheit()} tippen=${tippen} setTippen=${setTippen} fertig=${ok}
      setze=${(n) => setKg(koerper ? inKg(n) : Math.max(0, inKg(n)))}/>
    <div class="stepper">${[-2 * inc, -inc, inc, 2 * inc].map((d) => html`<button key=${d} onClick=${() => knopf(() => setKg(koerper ? +(kg + d).toFixed(4) : Math.max(0, +(kg + d).toFixed(4))))}>${d > 0 ? '+' : '−'}${gw(Math.abs(d))}</button>`)}</div>
    ${koerper && !koerperKg ? html`<p class="muted" style="margin:0;font-size:13px">Körpergewicht fehlt – auf „Heute“ eintragen, dann rechnet die App mit der Gesamtlast.</p>` : null}
    ${stangeVon(k.key) ? html`<div class="stack" style="gap:8px"><${Hantel} kg=${kg}/><div class="row between"><span class="eyebrow">Pro Seite</span><${Scheiben} kg=${kg}/></div></div>` : null}
    ${(() => {
      // Kurz und klar (Niko 02.11.): oben das beste 1RM aller Zeiten, darunter das 1RM aus der Eingabe ohne RPE, dann mit RPE.
      // Klimmzug/Dips: gerechnet mit der Gesamtlast, angezeigt nur als Zusatzgewicht (Niko 02.11.)
      const last = koerper ? (koerperKg ? koerperKg + kg : null) : kg;
      const zeig = (w) => (w == null ? null : koerper ? w - koerperKg : w);
      const zus = (w) => (w == null ? '–' : koerper ? `${w > 0 ? '+' : ''}${gwE(w, 1)}` : gwE(w, 1));
      const rpe = s.rpe ?? g.rpe?.max ?? null;
      const ohne = last > 0 && s.wdh > 0 ? e1rmWeit(last, s.wdh, null, formel()) : null;
      const mit = last > 0 && s.wdh > 0 && rpe != null ? e1rmWeit(last, s.wdh, rpe, formel()) : null;
      if ((koerper && !koerperKg) || (!best && ohne == null)) return null;
      const zeile = (titel, wert, fett = false) => html`<div class=${`kgw-zeile ${fett ? 'fett' : ''}`}><span>${titel}</span><b>${zus(zeig(wert))}</b></div>`;
      return html`<div class="kg-werte">
        ${zeile('1RM Bestwert', best, true)}
        ${ohne != null ? zeile(`${koerper && kg > 0 ? '+' : ''}${gw(kg)} × ${s.wdh}`, ohne) : null}
        ${mit != null ? zeile(`${koerper && kg > 0 ? '+' : ''}${gw(kg)} × ${s.wdh} @ RPE ${fmt(rpe)}`, mit) : null}
        ${best && Math.max(ohne ?? 0, mit ?? 0) > best ? html`<span class="kgw-rekord">★ Neuer Rekord</span>` : null}
        ${(() => {
          // Empfehlung für Wdh × Ziel-RPE aus der aktuellen Form (wie der RPE-Rechner); Antippen übernimmt das Gewicht
          const zRpe = s.rpe, empf = zRpe != null && s.wdh > 0 ? vorschlag(k.key, s.wdh, zRpe, koerperKg) : null;   // nur mit eingetragener RPE
          if (empf == null) return null;
          return html`<button class="kgw-empfehlung" onClick=${() => knopf(() => setKg(empf))}><span>Empfohlen</span>
            <b>${`${koerper && empf > 0 ? '+' : ''}${gw(empf)} × ${s.wdh} @ RPE ${fmt(zRpe)}`}</b></button>`;
        })()}
      </div>`;
    })()}
    ${g.saetze.length > z.si + 1 ? html`<label class="schalter" for="kg-alle"><span>Auch für die folgenden Sätze</span>
      <input type="checkbox" id="kg-alle" checked=${alle} onChange=${(e) => setAlle(e.currentTarget.checked)}/></label>` : null}
    <button class="btn btn-chalk btn-block" onClick=${ok}>Übernehmen</button>
  <//>`;
}

function WdhSheet({ t, s: z, zu, satz }) {
  const g = t.karten[z.ki].gruppen[z.gi], s = g.saetze[z.si];
  const [wdh, setWdh] = useState(Number.isFinite(s.wdh) ? s.wdh : parseInt(g.wdhText, 10) || 5);
  const [tippen, setTippen] = useState(false);
  const ok = () => { satz(z.ki, z.gi, z.si, (x) => { x.wdh = wdh; x.geaendert = true; }); zu(); };
  return html`<${Sheet} zu=${zu} label="Wiederholungen">
    <div class="eyebrow">Wiederholungen · Satz ${z.si + 1}</div>
    <${GrossZahl} id="wdh-zahl" text=${String(wdh)} einheitText="Wdh" ganz=${true} tippen=${tippen} setTippen=${setTippen} setze=${setWdh} fertig=${ok}/>
    <div class="stepper">${[-2, -1, 1, 2].map((d) => html`<button key=${d} onClick=${() => { setTippen(false); merkeEingabe(false); setWdh(Math.max(0, wdh + d)); }}>${d > 0 ? '+' : '−'}${Math.abs(d)}</button>`)}</div>
    ${wdh === 0 ? html`<p class="muted" style="margin:0">0 Wdh zählt als Fehlversuch: gespeichert, aber nicht für e1RM und Volumen gewertet.</p>` : null}
    <button class="btn btn-chalk btn-block" onClick=${ok}>Übernehmen</button>
  <//>`;
}

// Satztypen: „normal“ behält die Rolle aus dem Plan (Top-Satz, Back-off, Test, Arbeitssatz)
export const SATZTYP = [['', 'Normal'], ['warmup', 'Aufwärmen'], ['drop', 'Drop-Satz'], ['failure', 'Bis Versagen'], ['amrap', 'AMRAP']];
export const SATZTYP_KURZ = { warmup: 'A', drop: 'D', failure: 'V', amrap: '+' };
export const AUSRUESTUNG = [['guertel', 'Gürtel'], ['knie', 'Kniebandagen'], ['handgelenk', 'Handgelenk'], ['ellbogen', 'Ellbogen']];
const SONDERTYP = new Set(['warmup', 'drop', 'failure', 'amrap']);

/** Satzdetails: RPE, Satztyp, Ausrüstung, Bänder/Ketten, Geschwindigkeit, Notiz; Satz entfernen. */
function SatzSheet({ t, s: z, zu, satz, aendere, koerperKg }) {
  const k = t.karten[z.ki], g = k.gruppen[z.gi], s = g.saetze[z.si];
  const [rpe, setRpe] = useState(s.rpe);
  const [typ, setTyp] = useState(SONDERTYP.has(s.typ) ? s.typ : '');
  const [extra, setExtra] = useState({ gear: [], ...(s.extra ?? {}) });
  const [notiz, setNotiz] = useState(s.notiz ?? '');
  const [mehr, setMehr] = useState(!!(s.extra?.baender || s.extra?.ketten || s.extra?.ms));
  // Zahlenfelder als Text halten (sonst springt „12,“ beim Tippen zurück), erst beim Übernehmen umrechnen
  const [kettenText, setKettenText] = useState(s.extra?.ketten != null ? String(inAnzeige(s.extra.ketten)) : '');
  const [msText, setMsText] = useState(s.extra?.ms != null ? String(s.extra.ms) : '');
  const wert = rpe != null ? satzE1rm(k.key, { ...s, rpe }, koerperKg, true) : null;
  const kgM = useKgModus();                                  // 309: Klimmzug & Co. – Gesamt oder Zusatz
  const gear = (id) => setExtra((x) => ({ ...x, gear: x.gear.includes(id) ? x.gear.filter((y) => y !== id) : [...x.gear, id] }));
  const zahl = (v) => (String(v).trim() === '' || Number.isNaN(Number(String(v).replace(',', '.'))) ? null : Number(String(v).replace(',', '.')));
  const nimm = () => {
    const alle = { ...extra, ketten: zahl(kettenText) != null ? inKg(zahl(kettenText)) : null, ms: zahl(msText) };
    const sauber = Object.fromEntries(Object.entries(alle).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length)));
    // Gewicht leer („–“) und RPE eingetragen: aus dem e1RM vorbelegen, ebenso die folgenden Sätze ohne Gewicht
    if (rpe != null && s.kg == null && k.key) {
      aendere((ks) => {
        const gr = ks[z.ki].gruppen[z.gi];
        for (let i = z.si; i < gr.saetze.length; i++) {
          const x = gr.saetze[i];
          if (x.kg != null || x.erledigt) continue;
          const v = vorschlag(k.key, x.wdh, rpe, koerperKg);
          if (v != null) { x.kg = v; x.kgPlan = v; }
        }
      });
    }
    satz(z.ki, z.gi, z.si, (x) => {
      x.rpe = rpe;
      x.typBasis ??= SONDERTYP.has(x.typ) ? null : x.typ ?? null;      // Plan-Rolle merken, damit „Normal“ sie zurückholt
      x.typ = typ || x.typBasis || undefined;
      x.extra = Object.keys(sauber).length ? sauber : undefined;
      x.notiz = notiz.trim() || undefined;
      if (x.erledigt) x.e1rm = satzE1rm(k.key, x, koerperKg);
    });
    zu();
  };
  const entfernen = () => {
    aendere((ks) => {
      const gr = ks[z.ki].gruppen[z.gi];
      gr.saetze.splice(z.si, 1);
      if (!gr.saetze.length) ks[z.ki].gruppen.splice(z.gi, 1);
      if (!ks[z.ki].gruppen.length) ks.splice(z.ki, 1);
    });
    zu();
  };
  return html`<${Sheet} zu=${zu} label="Satzdetails">
    <div class="row between"><div><div class="eyebrow">Satz ${z.si + 1} · ${gw(s.kg)} ${einheit()} × ${s.wdh}</div><h2 class="h2">Wie schwer war's?</h2></div>${g.rpe ? html`<span class="tag">Ziel ${rpeText(g.rpe)}</span>` : null}</div>
    <div class="rpe-grid knapp">
      ${[4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10].map((r) => html`<button key=${r} aria-pressed=${String(rpe === r)} onClick=${() => setRpe(r)}>
        <b>${fmt(r)}</b><span>${r === 10 ? 'Limit' : `noch ${fmt(10 - r)}`}</span></button>`)}
      <button aria-pressed=${String(rpe == null)} onClick=${() => setRpe(null)}><b>–</b><span>ohne</span></button>
    </div>
    <div class="kv knapp">
      <div><span class="eyebrow">e1RM${mitZusatzLast(k.key) ? (kgM === 'zusatz' ? deEn(' Zusatz', ' added') : deEn(' ges.', ' total')) : koerperUebung(k.key) ? ' ges.' : ''}</span><b>${wert ? gw(kgSicht(k.key, wert, koerperKg), 1) : '–'}</b></div>
      <div><span class="eyebrow">% 1RM</span><b>${rpe != null && rtsPct(s.wdh, rpe) ? fmt(rtsPct(s.wdh, rpe) * 100, 1) : '–'}</b></div>
      <div><span class="eyebrow">Bestwert</span><b>${gw(kgSicht(k.key, BEST_E1RM[k.key] ?? null, koerperVon(E1RM_QUELLE[k.key]?.best?.satz) ?? koerperKg), 1)}</b></div>
    </div>
    <div class="stack" style="gap:6px"><span class="eyebrow">Satztyp</span>
      <div class="chips-zeile">${SATZTYP.map(([id, text]) => html`<button key=${id} class="chip" aria-pressed=${String(typ === id)} onClick=${() => setTyp(id)}>${text}</button>`)}</div>
      ${typ === 'warmup' ? html`<span class="muted" style="font-size:12.5px">Aufwärmsätze zählen nicht ins Volumen und nicht fürs e1RM.</span>` : null}</div>
    <div class="stack" style="gap:6px"><span class="eyebrow">Ausrüstung</span>
      <div class="chips-zeile">${AUSRUESTUNG.map(([id, text]) => html`<button key=${id} class="chip" aria-pressed=${String(extra.gear.includes(id))} onClick=${() => gear(id)}>${text}</button>`)}</div></div>
    ${mehr ? html`<div class="filter-zeile">
      <label class="field" for="x-baender"><span class="label">Bänder</span><input id="x-baender" class="text" type="text" placeholder="z. B. mini" value=${extra.baender ?? ''} onInput=${(e) => { const v = e.currentTarget.value; setExtra((x) => ({ ...x, baender: v })); }}/></label>
      <label class="field" for="x-ketten"><span class="label">Ketten (${einheit()})</span><input id="x-ketten" type="text" inputmode="decimal" value=${kettenText} onInput=${(e) => setKettenText(e.currentTarget.value)}/></label>
      <label class="field" for="x-ms"><span class="label">Tempo (m/s)</span><input id="x-ms" type="text" inputmode="decimal" value=${msText} onInput=${(e) => setMsText(e.currentTarget.value)}/></label>
    </div>` : html`<button class="link" style="justify-self:start" onClick=${() => setMehr(true)}>Bänder, Ketten, Geschwindigkeit …</button>`}
    <label class="field" for="x-notiz"><span class="label">Notiz zum Satz</span>
      <input id="x-notiz" class="text" type="text" placeholder="z. B. Knie nach innen" value=${notiz} onInput=${(e) => setNotiz(e.currentTarget.value)}/></label>
    <div class="row"><button class="btn btn-gefahr" onClick=${entfernen}>Satz entfernen</button><button class="btn btn-chalk" style="flex:1" onClick=${nimm}>Übernehmen</button></div>
  <//>`;
}

function UebungNotizSheet({ t, ki, zu, aendere }) {
  const k = t.karten[ki];
  const [notiz, setNotiz] = useState(k.notiz ?? '');
  return html`<${Sheet} zu=${zu} label="Notiz zur Übung">
    <div><div class="eyebrow">Notiz zur Übung</div><h2 class="h2">${nameVon(k.key)}</h2></div>
    <textarea id="u-notiz" rows="3" placeholder="z. B. Griff eine Fingerbreite enger" value=${notiz} onInput=${(e) => setNotiz(e.currentTarget.value)}></textarea>
    <button class="btn btn-chalk btn-block" onClick=${() => { aendere((ks) => { ks[ki].notiz = notiz.trim() || null; }); zu(); }}>Übernehmen</button>
  <//>`;
}

function EndeSheet({ t, zu, beenden }) {
  const [gefuehl, setGefuehl] = useState(t.sessionRpe ?? null);       // beim Bearbeiten: bisherige Angaben vorbelegt
  const [chips, setChips] = useState(() => chipsAus(t.notiz).ids);          // 210: Anlässe mit einem Tipp
  const [notiz, setNotiz] = useState(() => chipsAus(t.notiz).rest);
  const [loeschFrage, setLoeschFrage] = useState(false);
  const en = sprache() === 'en';
  const saetze = alleSaetze(t).filter((s) => s.erledigt);
  const tonnage = saetze.reduce((a, s) => a + (s.kg || 0) * (s.wdh || 0), 0);
  const prListe = t.karten.flatMap((k) => k.gruppen.flatMap((g) => g.saetze.filter((s) => s.erledigt && s.pr).map((s) => ({ k, s }))));
  const prs = prListe.length;
  const ende = t.bearbeiten && t.ende ? Date.parse(t.ende) : Date.now();
  return html`<${Sheet} zu=${zu} label=${t.bearbeiten ? 'Änderungen speichern' : 'Training beenden'}>
    <div class="row between" style="align-items:flex-start"><div><div class="eyebrow">${t.titel}</div><h2 class="h2">${t.bearbeiten ? 'Änderungen speichern' : 'Training beenden'}</h2></div>
      <button class="iconbtn loeschen-knopf" onClick=${() => setLoeschFrage(true)} aria-label=${t.bearbeiten ? 'Änderungen verwerfen' : 'Training löschen'}>${I.papierkorb}</button></div>
    ${loeschFrage ? html`<div class="hint" role="alertdialog" aria-label="Löschen bestätigen">${I.warn}<span class="t">${t.bearbeiten ? 'Änderungen verwerfen?' : 'Training löschen?'}</span><span></span>
      <p>${t.bearbeiten ? 'Das gespeicherte Training bleibt, wie es war.' : saetze.length === 1 ? '1 abgehakter Satz geht verloren, nichts wird gespeichert.' : `${saetze.length} abgehakte Sätze gehen verloren, nichts wird gespeichert.`}</p><span></span>
      <div class="row" style="margin-top:6px"><button class="btn btn-soft btn-sm" style="flex:1" onClick=${() => setLoeschFrage(false)}>Abbrechen</button>
        <button class="btn btn-gefahr btn-sm" style="flex:1" onClick=${() => beenden({ verwerfen: true })}>${t.bearbeiten ? 'Verwerfen' : 'Löschen'}</button></div></div>` : null}
    <div class="kv">
      <div><span class="eyebrow">Dauer</span><b>${t.ohneZeit ? '–' : `${Math.max(1, Math.round((ende - t.start) / 60000))} min`}</b></div>
      <div><span class="eyebrow">Sätze</span><b>${saetze.length}</b></div>
      <div><span class="eyebrow">Volumen</span><b>${tonnageText(tonnage)}</b></div>
    </div>
    ${prs ? html`<div class="pr-ende"><div class="row"><span class="medaille">PR</span>
      <div><b>${prs} ${prs === 1 ? 'neuer Rekord' : 'neue Rekorde'}</b><div class="muted" style="font-size:13px">Landet in Rekordtafel und Statistik.</div></div></div>
      <ul>${prListe.map(({ k, s }, i) => html`<li key=${i}><span>${nameVon(k.key)}</span><b>${gwE(s.kg)} × ${s.wdh}</b><span class="muted">e1RM ${gwE(s.e1rm, 1)}</span></li>`)}</ul></div>` : null}
    <div class="stack" style="gap:8px"><span class="eyebrow">Wie anstrengend war das Training? (Session-RPE 1–10)</span>
      <div class="feel">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => html`<button key=${n} aria-pressed=${String(gefuehl === n)} onClick=${() => setGefuehl(n)}>${n}</button>`)}</div>
      <span class="muted" style="font-size:12.5px">Daraus rechnet die Statistik die Trainingsbelastung (Session-RPE × Minuten).</span></div>
    <div class="stack" style="gap:8px"><span class="eyebrow">Wie war es?</span>
      <div class="chips-zeile notiz-chips">${NOTIZ_CHIPS.map(([id, de, e]) => html`<button key=${id} class="chip" aria-pressed=${String(chips.includes(id))}
        onClick=${() => setChips(chips.includes(id) ? chips.filter((x) => x !== id) : [...chips, id])} translate="no">${en ? e : de}</button>`)}</div></div>
    <label class="stack" style="gap:8px" for="ende-notiz"><span class="eyebrow">Notiz</span>
      <textarea id="ende-notiz" placeholder="z. B. Knie heute gut, Bank schnell" value=${notiz} onInput=${(e) => setNotiz(e.currentTarget.value)}></textarea></label>
    <div class="row"><button class="btn btn-soft" style="flex:1" onClick=${zu}>${t.bearbeiten ? 'Weiter ändern' : 'Weiter trainieren'}</button>
      <button class=${`btn ${saetze.length ? 'btn-go' : 'btn-gefahr'}`} style="flex:1.4" onClick=${() => beenden({ sessionRpe: gefuehl, notiz: mitChips(chips, notiz, en) })}>${saetze.length ? 'Speichern' : 'Verwerfen'}</button></div>
    <p class="muted" style="margin:0;font-size:12.5px">${!saetze.length ? (t.bearbeiten ? 'Kein Satz abgehakt – die Änderungen werden verworfen, das gespeicherte Training bleibt.' : 'Kein Satz abgehakt – das Training wird nicht gespeichert.')
      : t.bearbeiten ? 'Ersetzt das gespeicherte Training, auf dem Handy sofort und auf dem Server beim nächsten Abgleich.'
      : 'Das Training wird sofort auf dem Handy gesichert und hochgeladen, sobald Netz da ist.'}</p>
  <//>`;
}
