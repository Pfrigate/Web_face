// Exportación del recorte a JPEG. Devuelve un Blob (listo para descargar o
// subir a un servidor). Se dibuja desde la imagen original, sin la plantilla.
import { EXACT_EXPORT, JPEG, MIN_CROP } from './config.js';

/**
 * @param {CanvasImageSource} source  imagen nativa (canvas, ImageBitmap, <img>)
 * @param {{x,y,width,height}} rect   recorte en píxeles nativos
 * @param {{ quality?: number, exact?: boolean }} [opts]
 *        Por defecto: exactamente 480×640 (exact = true) y calidad JPEG.quality (100 %).
 *        exact = false → resolución nativa del recorte (la interfaz ya no lo usa).
 * @returns {Promise<Blob>}
 */
export async function exportCrop(source, rect, { quality = JPEG.quality, exact = true } = {}) {
  if (rect.width < MIN_CROP.width || rect.height < MIN_CROP.height) {
    throw new Error(`El recorte (${rect.width}×${rect.height}) es menor que el mínimo ${MIN_CROP.width}×${MIN_CROP.height}.`);
  }
  const q = Math.min(JPEG.maxQuality, Math.max(JPEG.minQuality, quality));
  const crop = makeCanvas(rect.width, rect.height);
  crop.getContext('2d').drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);

  const out = exact ? downscale(crop, EXACT_EXPORT.width, EXACT_EXPORT.height) : crop;
  return toJpeg(out, q);
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Reducción por mitades para mejor calidad que un solo drawImage. */
function downscale(src, w, h) {
  let cur = src;
  while (cur.width / 2 >= w && cur.height / 2 >= h) {
    const half = makeCanvas(Math.round(cur.width / 2), Math.round(cur.height / 2));
    const ctx = half.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cur, 0, 0, half.width, half.height);
    cur = half;
  }
  const out = makeCanvas(w, h);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cur, 0, 0, w, h);
  return out;
}

function toJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo generar el JPEG.'))), 'image/jpeg', quality);
  });
}

/** Descarga un Blob con el nombre indicado. */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Nombre por defecto como en Python: captura_YYYYMMDD_HHMMSS.jpg */
export function defaultFilename(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `captura_${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

/** Limpia un nombre de archivo igual que Python (re.sub(r'[\\/:*?"<>|]', '_')). */
export function sanitizeFilename(name) {
  return name.trim().replace(/[\\/:*?"<>|]/g, '_');
}
