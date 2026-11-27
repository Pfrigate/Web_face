// Acceso a la webcam: getUserMedia, selección de cámara y errores claros.
import { CAMERA_DEFAULT_RESOLUTION, CAMERA_FACING_MODE, CAMERA_RESOLUTIONS, MIN_CROP } from './config.js';

export function cameraSupported() {
  return Boolean(navigator.mediaDevices?.getUserMedia);
}

/** Lista de cámaras (las etiquetas solo aparecen después de dar permiso). */
export async function listCameras() {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'videoinput')
    .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Cámara ${i + 1}` }));
}

/**
 * Abre la cámara en el <video>. Devuelve
 * { stream, width, height, maxHeight, deviceId, mirrored, warnings }
 * con la resolución REAL (videoWidth/videoHeight).
 * @param {{ deviceId?: string, resolution?: string }} [opts]  resolution: id de CAMERA_RESOLUTIONS
 */
export async function startCamera(video, { deviceId, resolution = CAMERA_DEFAULT_RESOLUTION } = {}) {
  if (!cameraSupported()) {
    const err = new Error('insecure');
    err.name = window.isSecureContext ? 'NotSupportedError' : 'InsecureContextError';
    throw err;
  }
  const preset = CAMERA_RESOLUTIONS.find((r) => r.id === resolution) ?? CAMERA_RESOLUTIONS[0];
  const size = { width: { ideal: preset.width }, height: { ideal: preset.height } };
  const videoConstraints = deviceId
    ? { deviceId: { exact: deviceId }, ...size }
    : { facingMode: CAMERA_FACING_MODE, ...size };

  const stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;

  await new Promise((resolve, reject) => {
    if (video.readyState >= 1 && video.videoWidth) return resolve();
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error('No se pudo iniciar el video'));
  });
  await video.play();

  const track = stream.getVideoTracks()[0];
  const maxHeight = preset.id === 'max' ? await upgradeToMaxHeight(track, video) : null;
  const settings = track?.getSettings?.() ?? {};
  // Las webcams de escritorio no informan facingMode: se tratan como frontales.
  const mirrored = settings.facingMode !== 'environment';
  const w = video.videoWidth;
  const h = video.videoHeight;

  const warnings = [];
  const maxCropHeight = Math.min(h, Math.floor(w / 3) * 4);
  if (h < MIN_CROP.height || maxCropHeight < MIN_CROP.height) {
    warnings.push(
      `La cámara entrega ${w}×${h}: con esta resolución no se puede alcanzar el mínimo de ${MIN_CROP.width}×${MIN_CROP.height}.`,
    );
  }
  return { stream, width: w, height: h, maxHeight, deviceId: settings.deviceId ?? deviceId ?? null, mirrored, warnings };
}

/**
 * Pide el alto máximo que informa la cámara (getCapabilities). Si el
 * navegador no lo soporta (p. ej. Firefox), se queda con lo obtenido al
 * pedir hasta 4K. Devuelve el alto máximo informado, o null.
 */
async function upgradeToMaxHeight(track, video) {
  const caps = track?.getCapabilities?.();
  const maxH = caps?.height?.max;
  if (!maxH) return null;
  const current = track.getSettings();
  if ((current.height ?? 0) >= maxH) return maxH;
  try {
    await track.applyConstraints({ height: { ideal: maxH } });
    await waitForVideoSize(video, track.getSettings());
  } catch (err) {
    console.warn('No se pudo subir a la resolución máxima:', err);
  }
  return maxH;
}

/** Espera a que el <video> refleje el nuevo tamaño tras applyConstraints. */
function waitForVideoSize(video, settings, timeout = 2000) {
  const matches = () => video.videoWidth * video.videoHeight === (settings.width ?? 0) * (settings.height ?? 0);
  if (!settings.width || matches()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      if (!matches() && performance.now() < deadline) return;
      clearTimeout(timer);
      video.removeEventListener('resize', done);
      resolve();
    };
    const deadline = performance.now() + timeout;
    const timer = setTimeout(() => {
      video.removeEventListener('resize', done);
      resolve();
    }, timeout);
    video.addEventListener('resize', done);
  });
}

export function stopCamera(stream, video) {
  stream?.getTracks().forEach((t) => t.stop());
  if (video) {
    video.pause();
    video.srcObject = null;
  }
}

/** Mensaje claro para los errores de getUserMedia. */
export function cameraErrorMessage(err) {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Permiso de cámara denegado. Habilítalo en la configuración del navegador (icono del candado junto a la dirección) y vuelve a intentarlo.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No se encontró ninguna cámara conectada.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'La cámara está en uso por otra aplicación o no se pudo leer. Cierra otras apps que la usen y vuelve a intentarlo.';
    case 'OverconstrainedError':
      return 'La cámara seleccionada no admite la configuración pedida. Prueba con otra cámara.';
    case 'InsecureContextError':
      return 'La cámara solo funciona por HTTPS o en localhost. Abre la app con https://';
    case 'NotSupportedError':
      return 'Este navegador no permite acceder a la cámara.';
    case 'AbortError':
      return 'Se interrumpió el acceso a la cámara. Vuelve a intentarlo.';
    default:
      return `No se pudo abrir la cámara: ${err?.message || err}`;
  }
}
