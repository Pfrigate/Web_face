// Detector de caras con MediaPipe (blaze_face_short_range), wasm y modelo
// servidos desde /public. Devuelve cajas en píxeles nativos de la fuente.
import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision';
import { DETECTOR, FACE_KEYPOINTS } from './config.js';

const base = import.meta.env.BASE_URL;
let detectorPromise = null;
let mode = 'IMAGE';
let lastVideoTs = -1;

async function create() {
  const fileset = await FilesetResolver.forVisionTasks(`${base}${DETECTOR.wasmPath}`);
  const modelAssetPath = `${base}${DETECTOR.modelPath}`;
  const head = await fetch(modelAssetPath, { method: 'HEAD' });
  // Vite responde index.html (200) a rutas inexistentes: hay que mirar el tipo.
  if (!head.ok || (head.headers.get('content-type') ?? '').includes('text/html')) {
    throw new Error(
      `No se encontró el modelo en /${DETECTOR.modelPath}. Ejecuta "npm run setup:assets" o descárgalo manualmente (ver README).`,
    );
  }
  const options = (delegate) => ({
    baseOptions: { modelAssetPath, delegate },
    runningMode: 'IMAGE',
    minDetectionConfidence: DETECTOR.minDetectionConfidence,
  });
  try {
    return await FaceDetector.createFromOptions(fileset, options('GPU'));
  } catch (err) {
    console.warn('Delegado GPU no disponible, se usa CPU:', err);
    return FaceDetector.createFromOptions(fileset, options('CPU'));
  }
}

export function getDetector() {
  if (!detectorPromise) {
    detectorPromise = create().catch((err) => {
      detectorPromise = null; // permitir reintentar
      throw err;
    });
  }
  return detectorPromise;
}

async function ensureMode(detector, wanted) {
  if (mode !== wanted) {
    await detector.setOptions({ runningMode: wanted });
    mode = wanted;
    lastVideoTs = -1;
  }
}

/** Tamaño nativo de la fuente (video, img, canvas, ImageBitmap). */
function sourceSize(s) {
  return {
    w: s.videoWidth || s.naturalWidth || s.width,
    h: s.videoHeight || s.naturalHeight || s.height,
  };
}

/**
 * Cajas en píxeles nativos. `eyes` = [ojo derecho, ojo izquierdo] en píxeles
 * (los keypoints vienen normalizados 0-1), o null si no hay.
 */
function toFaces(result, source) {
  const { w, h } = sourceSize(source);
  return (result?.detections ?? [])
    .filter((d) => d.boundingBox)
    .map((d) => {
      const kp = d.keypoints ?? [];
      const r = kp[FACE_KEYPOINTS.rightEye];
      const l = kp[FACE_KEYPOINTS.leftEye];
      return {
        x: d.boundingBox.originX,
        y: d.boundingBox.originY,
        width: d.boundingBox.width,
        height: d.boundingBox.height,
        score: d.categories?.[0]?.score ?? 0,
        eyes: r && l ? [{ x: r.x * w, y: r.y * h }, { x: l.x * w, y: l.y * h }] : null,
      };
    });
}

/** Detección sobre una imagen fija (canvas, ImageBitmap, <img>). */
export async function detectImage(source) {
  const detector = await getDetector();
  await ensureMode(detector, 'IMAGE');
  return toFaces(detector.detect(source), source);
}

/** Prepara el detector en modo VIDEO (llamar antes del bucle de la webcam). */
export async function prepareVideo() {
  const detector = await getDetector();
  await ensureMode(detector, 'VIDEO');
  return detector;
}

/**
 * Detección sobre un frame de video (modo VIDEO). Debe llamarse después de
 * prepareVideo(). MediaPipe exige timestamps estrictamente crecientes.
 */
export function detectVideoFrame(detector, video, timestampMs) {
  const ts = Math.max(Math.round(timestampMs), lastVideoTs + 1);
  lastVideoTs = ts;
  return toFaces(detector.detectForVideo(video, ts), video);
}
