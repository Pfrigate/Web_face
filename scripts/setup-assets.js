// Copia el runtime wasm de MediaPipe y descarga (una sola vez) el modelo de
// detección a /public, para que la app no dependa de ningún CDN en ejecución.
import { cpSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const wasmSrc = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const wasmDst = join(root, 'public', 'mediapipe', 'wasm');
const modelDst = join(root, 'public', 'models', 'blaze_face_short_range.tflite');
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';

if (existsSync(wasmSrc)) {
  mkdirSync(wasmDst, { recursive: true });
  cpSync(wasmSrc, wasmDst, { recursive: true });
  console.log('[setup] wasm de MediaPipe copiado a public/mediapipe/wasm');
} else {
  console.warn('[setup] No se encontró', wasmSrc, '— ¿falta npm install?');
}

if (existsSync(modelDst) && statSync(modelDst).size > 0) {
  console.log('[setup] Modelo ya presente en public/models');
} else {
  try {
    mkdirSync(dirname(modelDst), { recursive: true });
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    writeFileSync(modelDst, Buffer.from(await res.arrayBuffer()));
    console.log('[setup] Modelo descargado en public/models/blaze_face_short_range.tflite');
  } catch (err) {
    console.warn(
      `[setup] No se pudo descargar el modelo (${err.message}).\n` +
        `        Descárgalo manualmente de:\n        ${MODEL_URL}\n` +
        `        y guárdalo en public/models/blaze_face_short_range.tflite`,
    );
  }
}
