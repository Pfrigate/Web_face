// Carga de imágenes a un canvas de resolución nativa.
// Respeta la orientación EXIF: los navegadores modernos aplican
// `image-orientation: from-image` por defecto al decodificar <img>, y
// naturalWidth/naturalHeight y drawImage ya vienen orientados.

/** Carga un File/Blob de imagen y devuelve un canvas con la imagen orientada. */
export async function loadImageFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('El archivo no es una imagen.');
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.style.imageOrientation = 'from-image';
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error(
        `No se pudo leer la imagen (${file.type || 'formato desconocido'}). Si es HEIC, conviértela a JPEG o PNG.`,
      );
    }
    return drawToCanvas(img, img.naturalWidth, img.naturalHeight);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Congela el frame actual de un <video>, SIN espejar. */
export function captureVideoFrame(video) {
  return drawToCanvas(video, video.videoWidth, video.videoHeight);
}

function drawToCanvas(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo crear el lienzo (imagen demasiado grande para este dispositivo).');
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}
