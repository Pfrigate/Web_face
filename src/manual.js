// Versión manual: plantilla fija, sin detección de cara.
// No importa detector.js, así que no se descarga MediaPipe (ni wasm ni modelo).
import {
  CAMERA_DEFAULT_RESOLUTION,
  CAMERA_RESOLUTIONS,
  DEFAULT_RECT_SCALE,
  EXACT_EXPORT,
  JPEG,
  MIN_CROP,
  WEBCAM_RECT_SCALE,
} from './config.js';
import { cameraErrorMessage, cameraSupported, listCameras, startCamera, stopCamera } from './camera.js';
import { Editor, bindZoomControls } from './editor.js';
import { defaultFilename, downloadBlob, exportCrop, sanitizeFilename } from './exporter.js';
import { MIN_UNIT, centeredRect, maxUnitFor, meetsMinimum, rotateRect, scaleRectAroundCenter } from './geometry.js';
import { bindRotationControls, rotateCanvas } from './rotation.js';
import { captureVideoFrame, loadImageFile } from './image-loader.js';
import { drawOverlay } from './overlay.js';

const $ = (id) => document.getElementById(id);
const el = {
  messages: $('messages'),
  views: { home: $('home-view'), webcam: $('webcam-view'), editor: $('editor-view') },
  fileInput: $('file-input'),
  dropzone: $('dropzone'),
  btnWebcam: $('btn-webcam'),
  // webcam
  video: $('video'),
  camStage: $('cam-stage'),
  camOverlay: $('cam-overlay'),
  camSelectWrap: $('camera-select-wrap'),
  camSelect: $('camera-select'),
  resSelect: $('resolution-select'),
  mirror: $('mirror-toggle'),
  camResolution: $('cam-resolution'),
  camStatus: $('cam-status'),
  btnCapture: $('btn-capture'),
  btnExitWebcam: $('btn-exit-webcam'),
  // editor
  edStage: $('ed-stage'),
  edOverlay: $('ed-overlay'),
  edInfo: $('ed-info'),
  filename: $('filename'),
  btnCenterRect: $('btn-center-rect'),
  btnNew: $('btn-new'),
  btnExport: $('btn-export'),
};

// ---------------------------------------------------------------------------
// Utilidades de UI
// ---------------------------------------------------------------------------

function showView(name) {
  for (const [k, v] of Object.entries(el.views)) v.hidden = k !== name;
}

function clearMessages() {
  el.messages.replaceChildren();
}

function addMessage(text, type = 'info') {
  const div = document.createElement('div');
  div.className = `msg ${type}`;
  div.textContent = text;
  el.messages.append(div);
  return div;
}

/**
 * Avisa si en la imagen (ya rotada) no cabe el recorte mínimo. El aviso
 * anterior se quita siempre: si al rotar ya cabe, desaparece.
 */
function checkImageSize(W, H) {
  el.messages.querySelectorAll('[data-scope="image"]').forEach((m) => m.remove());
  if (maxUnitFor(W, H) >= MIN_UNIT) return true;
  const tail = maxUnitFor(H, W) >= MIN_UNIT ? 'Gírala 90° para que quepa.' : 'No se agranda la imagen, así que no se puede exportar.';
  addMessage(`La imagen (${W}×${H}) es más pequeña que el mínimo de ${MIN_CROP.width}×${MIN_CROP.height}. ${tail}`, 'error').dataset.scope =
    'image';
  return false;
}

function setStatus(node, text, type = '') {
  node.textContent = text;
  node.className = `status ${type}`;
}

/** Recuadro inicial: 3:4 centrado al 78 % (modo manual de Python), llevado al mínimo si cabe. */
function centeredStartRect(W, H) {
  return scaleRectAroundCenter(centeredRect(W, H, DEFAULT_RECT_SCALE), 0, W, H);
}

// ---------------------------------------------------------------------------
// Subida de archivos
// ---------------------------------------------------------------------------

el.fileInput.addEventListener('change', () => {
  const file = el.fileInput.files?.[0];
  el.fileInput.value = '';
  if (file) openFile(file);
});

for (const ev of ['dragenter', 'dragover']) {
  document.addEventListener(ev, (e) => {
    e.preventDefault();
    if (!el.views.home.hidden) el.dropzone.classList.add('over');
  });
}
for (const ev of ['dragleave', 'dragend']) {
  document.addEventListener(ev, () => el.dropzone.classList.remove('over'));
}
document.addEventListener('drop', (e) => {
  e.preventDefault();
  el.dropzone.classList.remove('over');
  if (!el.views.webcam.hidden) return;
  const file = [...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('image/'));
  if (file) openFile(file);
  else if (e.dataTransfer?.files?.length) addMessage('El archivo soltado no es una imagen.', 'error');
});

async function openFile(file) {
  clearMessages();
  try {
    const canvas = await loadImageFile(file);
    openEditor(canvas, { name: file.name.replace(/\.[^.]+$/, '') });
  } catch (err) {
    addMessage(err.message, 'error');
  }
}

// ---------------------------------------------------------------------------
// Webcam con plantilla fija
// ---------------------------------------------------------------------------

const cam = { stream: null, width: 0, height: 0, rect: null, session: 0 };

el.resSelect.replaceChildren(
  ...CAMERA_RESOLUTIONS.map((r) => Object.assign(document.createElement('option'), { value: r.id, textContent: r.label })),
);
el.resSelect.value = CAMERA_DEFAULT_RESOLUTION;

// Opcional: si se quita el botón del HTML, la página queda solo con subida de fotos.
el.btnWebcam?.addEventListener('click', () => enterWebcam());
el.btnExitWebcam.addEventListener('click', () => {
  exitWebcam();
  showView('home');
});
el.camSelect.addEventListener('change', () => enterWebcam(el.camSelect.value));
el.resSelect.addEventListener('change', () => enterWebcam(el.camSelect.value || undefined));
el.mirror.addEventListener('change', () => el.camStage.classList.toggle('mirrored', el.mirror.checked));
el.btnCapture.addEventListener('click', capture);
window.addEventListener('pagehide', () => exitWebcam());

// La plantilla es estática: solo se redibuja si cambia el tamaño del video
// (p. ej. al rotar el celular) o el tamaño en pantalla (grosor de las líneas).
el.video.addEventListener('resize', () => {
  if (cam.stream) layoutCam();
});
new ResizeObserver(() => {
  if (cam.stream && cam.rect) drawCamOverlay();
}).observe(el.camOverlay);

async function enterWebcam(deviceId) {
  clearMessages();
  stopCamera(cam.stream, el.video);
  cam.stream = null;
  const session = ++cam.session;

  if (!cameraSupported()) {
    const name = window.isSecureContext ? 'NotSupportedError' : 'InsecureContextError';
    addMessage(cameraErrorMessage({ name }), 'error');
    return;
  }

  showView('webcam');
  setStatus(el.camStatus, 'Iniciando cámara…');
  el.btnCapture.disabled = true;

  let info;
  try {
    info = await startCamera(el.video, { deviceId, resolution: el.resSelect.value });
  } catch (err) {
    if (session !== cam.session) return;
    addMessage(cameraErrorMessage(err), 'error');
    setStatus(el.camStatus, 'Cámara no disponible', 'error');
    return;
  }
  if (session !== cam.session) {
    stopCamera(info.stream);
    return;
  }

  cam.stream = info.stream;
  el.mirror.checked = info.mirrored;
  el.camStage.classList.toggle('mirrored', info.mirrored);
  info.warnings.forEach((w) => addMessage(w, 'warn'));
  if (info.maxHeight && info.height < info.maxHeight && info.width < info.maxHeight) {
    addMessage(`La cámara informa hasta ${info.maxHeight} px de alto, pero el navegador entregó ${info.width}×${info.height}.`, 'info');
  }
  layoutCam();
  await fillCameraSelect(info.deviceId);
}

async function fillCameraSelect(activeId) {
  const cams = await listCameras();
  el.camSelectWrap.hidden = cams.length < 2;
  el.camSelect.replaceChildren(
    ...cams.map((c) => Object.assign(document.createElement('option'), { value: c.deviceId, textContent: c.label })),
  );
  if (activeId) el.camSelect.value = activeId;
}

function layoutCam() {
  cam.width = el.video.videoWidth;
  cam.height = el.video.videoHeight;
  if (!cam.width || !cam.height) return;
  el.camOverlay.width = cam.width;
  el.camOverlay.height = cam.height;
  cam.rect = centeredRect(cam.width, cam.height, WEBCAM_RECT_SCALE);
  el.camResolution.textContent = `${cam.width}×${cam.height} · recorte ${cam.rect.width}×${cam.rect.height}`;
  drawCamOverlay();

  const bigEnough = meetsMinimum(cam.rect);
  el.btnCapture.disabled = !bigEnough;
  if (bigEnough) setStatus(el.camStatus, 'Acomódate dentro de la plantilla y captura', 'ok');
  else {
    setStatus(
      el.camStatus,
      `El recorte (${cam.rect.width}×${cam.rect.height}) es menor que ${MIN_CROP.width}×${MIN_CROP.height}: prueba otra cámara o resolución`,
      'error',
    );
  }
}

function drawCamOverlay() {
  drawOverlay(el.camOverlay, { rect: cam.rect, face: null, state: 'default' });
}

function exitWebcam() {
  cam.session++;
  stopCamera(cam.stream, el.video);
  cam.stream = null;
}

function capture() {
  if (!cam.stream || !cam.rect || el.video.readyState < 2) return;
  const frame = captureVideoFrame(el.video); // sin espejar
  const rect = { ...cam.rect };
  exitWebcam();
  clearMessages();
  openEditor(frame, { initialRect: rect, name: defaultFilename() });
}

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------

// original: imagen sin rotar · source: la rotada (la que se ve y se exporta)
// rotRef: último recuadro elegido por el usuario y el ángulo en que lo eligió;
// al rotar se parte siempre de él, así no se acumulan redondeos.
const ed = { original: null, source: null, rotation: 0, rotRef: null, rotating: false };

const editor = new Editor(el.edOverlay, {
  evaluate: () => ({ state: 'default', face: null }),
  onChange(rect) {
    if (!ed.rotating) ed.rotRef = { rect: { ...rect }, deg: ed.rotation };
    const rot = ed.rotation ? ` · rotada ${Number(ed.rotation.toFixed(1))}°` : '';
    el.edInfo.textContent = `Imagen ${ed.source.width}×${ed.source.height}${rot} · recuadro ${rect.width}×${rect.height} en (${rect.x}, ${rect.y})`;
    el.btnExport.disabled = !meetsMinimum(rect);
  },
});
bindZoomControls(editor, {
  zoomIn: $('btn-zoom-in'),
  zoomOut: $('btn-zoom-out'),
  fit: $('btn-zoom-fit'),
  level: $('zoom-level'),
});
const rotation = bindRotationControls(
  { left: $('btn-rot-left'), right: $('btn-rot-right'), fine: $('rot-fine'), fineLevel: $('rot-level'), reset: $('btn-rot-reset') },
  (deg) => applyRotation(deg),
);

/** Pone `canvas` como imagen base del escenario del editor. */
function showBase(canvas) {
  canvas.classList.add('base');
  el.edStage.querySelectorAll('canvas.base').forEach((c) => c !== canvas && c.remove());
  if (!canvas.isConnected) el.edStage.prepend(canvas);
}

/** Rota la imagen original `deg` grados y lleva el recuadro a la misma zona de la foto. */
function applyRotation(deg) {
  if (!ed.original || !ed.rotRef) return;
  let rotated;
  try {
    rotated = rotateCanvas(ed.original, deg);
  } catch (err) {
    addMessage(err.message, 'error');
    return;
  }
  const { rect, deg: from } = ed.rotRef;
  const next = rotateRect(rect, ed.original.width, ed.original.height, from, deg);
  ed.rotation = deg;
  ed.source = rotated;
  checkImageSize(rotated.width, rotated.height);
  showBase(rotated);
  ed.rotating = true;
  editor.open(rotated.width, rotated.height, next);
  ed.rotating = false;
}

/**
 * @param {HTMLCanvasElement} source  imagen nativa
 * @param {{ initialRect?: object, name?: string }} opts
 */
function openEditor(source, { initialRect = null, name = defaultFilename() } = {}) {
  editor.close();
  ed.original = source;
  ed.source = source;
  ed.rotation = 0;
  rotation.reset();
  showBase(source);
  el.filename.value = sanitizeFilename(name) || defaultFilename();
  showView('editor');

  const W = source.width;
  const H = source.height;
  checkImageSize(W, H);
  editor.open(W, H, initialRect ?? centeredStartRect(W, H));
  el.edOverlay.focus({ preventScroll: true });
}

el.btnCenterRect.addEventListener('click', () => {
  if (ed.source) editor.setRect(centeredStartRect(ed.source.width, ed.source.height));
});

el.btnNew.addEventListener('click', () => {
  editor.close();
  Object.assign(ed, { original: null, source: null, rotation: 0, rotRef: null });
  rotation.reset();
  clearMessages();
  showView('home');
});

// Siempre 480×640 (EXACT_EXPORT) a calidad 100 % (JPEG.quality).
el.btnExport.addEventListener('click', async () => {
  if (!ed.source || !editor.rect) return;
  const name = sanitizeFilename(el.filename.value) || defaultFilename();
  el.btnExport.disabled = true;
  try {
    const blob = await exportCrop(ed.source, editor.rect, { quality: JPEG.quality, exact: true });
    downloadBlob(blob, `${name}.jpg`);
    addMessage(`Exportado ${name}.jpg (${EXACT_EXPORT.width}×${EXACT_EXPORT.height}, ${(blob.size / 1024).toFixed(0)} KB).`, 'info');
  } catch (err) {
    addMessage(err.message, 'error');
  } finally {
    el.btnExport.disabled = !meetsMinimum(editor.rect);
  }
});

showView('home');
