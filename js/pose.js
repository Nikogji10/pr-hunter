// 314c: Körperhaltung aus dem Satz-Video – MediaPipe Pose Landmarker (Apache 2.0, Dateien in app/pose/, siehe
// pose/LICENSE und pose/NOTICE). Rund 21 MB: werden erst beim ersten Einschalten geladen und liegen dann im
// Service-Worker-Cache „pose-v1“, nicht im App-Cache (sonst lädt jede neue App-Version sie neu).
import { gelenkReihe } from './gelenke.js';

const BASIS = new URL('../pose/', import.meta.url).href;
let laden = null, zeitBasis = 0;

/** Modell laden (einmal je Sitzung); erst GPU, sonst CPU. */
export function poseLaden() {
  laden ??= (async () => {
    const { PoseLandmarker } = await import(`${BASIS}vision_bundle.mjs`);
    const satz = { wasmLoaderPath: `${BASIS}wasm/vision_wasm_internal.js`, wasmBinaryPath: `${BASIS}wasm/vision_wasm_internal.wasm` };
    const opt = (delegate) => ({ baseOptions: { modelAssetPath: `${BASIS}pose_landmarker_lite.task`, delegate }, runningMode: 'VIDEO', numPoses: 1,
      minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    try { return await PoseLandmarker.createFromOptions(satz, opt('GPU')); } catch { return PoseLandmarker.createFromOptions(satz, opt('CPU')); }
  })();
  laden.catch(() => { laden = null; });
  return laden;
}

function springe(v, t) {
  return new Promise((ok) => {
    const fertig = () => { v.removeEventListener('seeked', fertig); clearTimeout(z); ok(); };
    const z = setTimeout(fertig, 1500);
    v.addEventListener('seeked', fertig);
    v.currentTime = t;
  });
}

/**
 * Video von start bis ende mit fps Bildern je Sekunde durchgehen und die Haltung erkennen.
 * fortschritt(0..1): das erste Zehntel ist das Laden des Modells. Rückgabe wie gelenkReihe() oder null.
 */
export async function gelenkeAusVideo(v, { start = 0, ende = v.duration, fps = 12, fortschritt, abbruch }) {
  fortschritt?.(0.02);
  const pose = await poseLaden();
  if (abbruch?.current) return null;
  fortschritt?.(0.1);
  const b = Math.min(480, v.videoWidth), h = Math.round((b * v.videoHeight) / v.videoWidth);
  const c = document.createElement('canvas'); c.width = b; c.height = h;
  const ctx = c.getContext('2d');
  const roh = [], n = Math.max(2, Math.round((ende - start) * fps));
  // Zeitstempel müssen über alle Läufe steigen (VIDEO-Modus), deshalb eine fortlaufende Basis
  const basis = zeitBasis;
  for (let i = 0; i <= n && !abbruch?.current; i++) {
    const t = start + ((ende - start) * i) / n;
    await springe(v, t);
    ctx.drawImage(v, 0, 0, b, h);
    const erg = pose.detectForVideo(c, basis + Math.round((t - start) * 1000) + 1);
    roh.push({ t, lm: erg?.landmarks?.[0] ?? null });
    fortschritt?.(0.1 + (0.9 * i) / n);
  }
  zeitBasis = basis + Math.round((ende - start) * 1000) + 1000;
  if (abbruch?.current) return null;
  return gelenkReihe(roh, b / h);
}
