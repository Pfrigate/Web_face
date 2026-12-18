// Interfaz: fuentes (archivo / webcam), editor y exportación.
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
import { detectImage, detectVideoFrame, getDetector, prepareVideo } from './detector.js';
import { Editor, bindZoomControls } from './editor.js';
import { defaultFilename, downloadBlob, exportCrop, sanitizeFilename } from './exporter.js';
import {
  MIN_UNIT,
  centeredRect,
  maxUnitFor,
  meetsMinimum,
  pickLargestFace,
  rectFromFace,
  rotateRect,
  scaleRectAroundCenter,
  validateFace,
} from './geometry.js';
import { bindRotationControls, rotateCanvas } from './rotation.js';
import { captureVideoFrame, loadImageFile } from './image-loader.js';
import { hintsFor } from './messages.js';
import { drawOverlay } from './overlay.js';

const $ = (id) => document.getElementById(id);
const el = {
  detectorStatus: $('detector-status'),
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
  camHints: $('cam-hints'),
  force: $('force-capture'),
  btnCapture: $('btn-capture'),
  btnExitWebcam: $('btn-exit-webcam'),
  // editor
  edStage: $('ed-stage'),
  edOverlay: $('ed-overlay'),
  edStatus: $('ed-status'),
  edHints: $('ed-hints'),
  edInfo: $('ed-info'),
  filename: $('filename'),
  btnAutoRect: $('btn-auto-rect'),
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
 * Avisos que dependen de la imagen tal como está (tamaño, cara detectada,
 * recuadro automático). Se borran y se vuelven a calcular al rotarla.
 */
function addImageMessage(text, type = 'info') {
  addMessage(text, type).dataset.scope = 'image';
}

function clearImageMessages() {
  el.messages.querySelectorAll('[data-scope="image"]').forEach((m) => m.remove());
}

/** Avisa si en la imagen (ya rotada) no cabe el recorte mínimo. */
function checkImageSize(W, H) {
  if (maxUnitFor(W, H) >= MIN_UNIT) return true;
  const tail = maxUnitFor(H, W) >= MIN_UNIT ? 'Gírala 90° para que quepa.' : 'No se agranda la imagen, así que no se puede exportar.';
  addImageMessage(`La imagen (${W}×${H}) es más pequeña que el mínimo de ${MIN_CROP.width}×${MIN_CROP.height}. ${tail}`, 'error');
  return false;
}

/** Avisos de la detección: varias caras o ninguna. */
function reportFaces(face, count) {
  if (count > 1) addImageMessage(`Se detectaron ${count} caras; se usa la más grande.`, 'warn');
  if (!face && !detectorError) addImageMessage('No se detectó ninguna cara. Puedes ajustar el recuadro a mano o rotar la imagen.', 'warn');
}

function setStatus(node, text, type = '') {
  node.textContent = text;
  node.className = `status ${type}`;
}

function setHints(node, hints) {
  node.replaceChildren(...hints.map((h) => Object.assign(document.createElement('li'), { textContent: h })));
}

// ---------------------------------------------------------------------------
// Detector (se precarga en segundo plano)
// ---------------------------------------------------------------------------

let detectorError = null;
getDetector()
  .then(() => {
    el.detectorStatus.textContent = 'Detector listo';
  })
  .catch((err) => {
    detectorError = err;
    el.detectorStatus.textContent = 'Detector no disponible';
    addMessage(`No se pudo cargar el detector de caras: ${err.message}`, 'error');
  });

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
  if (!el.views.webcam.hidden) return; // en webcam se ignoran los archivos soltados
  const file = [...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('image/'));
  if (file) openFile(file);
  else if (e.dataTransfer?.files?.length) addMessage('El archivo soltado no es una imagen.', 'error');
});

async function openFile(file) {
  clearMessages();
  try {
    const canvas = await loadImageFile(file);
    await openEditor(canvas, { name: file.name.replace(/\.[^.]+$/, '') });
  } catch (err) {
    addMessage(err.message, 'error');
  }
}

// ---------------------------------------------------------------------------
// Webcam
// ---------------------------------------------------------------------------

const cam = {
  stream: null,
  width: 0,
  height: 0,
  rect: null,
  detector: null,
  raf: 0,
  lastTime: -1,
  valid: null,
  face: null,
  session: 0,
};

el.btnWebcam.addEventListener('click', () => enterWebcam());
el.btnExitWebcam.addEventListener('click', () => {
  exitWebcam();
  showView('home');
});
el.resSelect.replaceChildren(
  ...CAMERA_RESOLUTIONS.map((r) => Object.assign(document.createElement('option'), { value: r.id, textContent: r.label })),
);
el.resSelect.value = CAMERA_DEFAULT_RESOLUTION;
el.camSelect.addEventListener('change', () => enterWebcam(el.camSelect.value));
el.resSelect.addEventListener('change', () => enterWebcam(el.camSelect.value || undefined));
el.mirror.addEventListener('change', () => {
  el.camStage.classList.toggle('mirrored', el.mirror.checked);
  updateCaptureUi();
});
el.force.addEventListener('change', updateCaptureUi);
el.btnCapture.addEventListener('click', capture);
window.addEventListener('pagehide', () => exitWebcam());

async function enterWebcam(deviceId) {
  clearMessages();
  stopLoop();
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
  setHints(el.camHints, []);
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
  resizeCam();
  await fillCameraSelect(info.deviceId);

  try {
    cam.detector = await prepareVideo();
  } catch (err) {
    cam.detector = null;
    addMessage(`Sin detección de caras: ${err.message}`, 'error');
  }
  if (session !== cam.session) return;
  cam.lastTime = -1;
  cam.raf = requestAnimationFrame(loop);
}

async function fillCameraSelect(activeId) {
  const cams = await listCameras();
  el.camSelectWrap.hidden = cams.length < 2;
  el.camSelect.replaceChildren(
    ...cams.map((c) => Object.assign(document.createElement('option'), { value: c.deviceId, textContent: c.label })),
  );
  if (activeId) el.camSelect.value = activeId;
}

function resizeCam() {
  cam.width = el.video.videoWidth;
  cam.height = el.video.videoHeight;
  el.camOverlay.width = cam.width;
  el.camOverlay.height = cam.height;
  cam.rect = centeredRect(cam.width, cam.height, WEBCAM_RECT_SCALE);
  el.camResolution.textContent = `${cam.width}×${cam.height} · recorte ${cam.rect.width}×${cam.rect.height}`;
}

function loop() {
  cam.raf = requestAnimationFrame(loop);
  const v = el.video;
  if (v.readyState < 2 || !v.videoWidth) return;
  if (v.videoWidth !== cam.width || v.videoHeight !== cam.height) resizeCam(); // p. ej. al rotar el celular
  if (v.currentTime === cam.lastTime) return;
  cam.lastTime = v.currentTime;

  let faces = [];
  if (cam.detector) {
    try {
      faces = detectVideoFrame(cam.detector, v, performance.now()) ?? [];
    } catch (err) {
      console.error(err);
    }
  }
  const { face, count } = pickLargestFace(faces);
  cam.face = face;
  cam.faceCount = count;
  cam.valid = validateFace(face, cam.rect);
  const state = !face ? 'noFace' : cam.valid.ok ? 'ok' : 'default';
  drawOverlay(el.camOverlay, { rect: cam.rect, face, state });
  updateCaptureUi();
}

function updateCaptureUi() {
  if (!cam.rect) return;
  const v = cam.valid;
  const bigEnough = meetsMinimum(cam.rect);
  const ready = Boolean(v?.ok) && bigEnough;
  el.btnCapture.disabled = !(ready || el.force.checked);

  const hints = v ? hintsFor(v.issues, 'webcam', { mirrored: el.mirror.checked }) : [];
  if (cam.faceCount > 1) hints.push(`Hay ${cam.faceCount} caras: se usa la más grande`);
  if (!bigEnough) hints.push(`El recorte (${cam.rect.width}×${cam.rect.height}) es menor que ${MIN_CROP.width}×${MIN_CROP.height}`);
  setHints(el.camHints, hints);

  if (!cam.detector) setStatus(el.camStatus, 'Detector no disponible: usa "Forzar captura"', 'error');
  else if (ready) setStatus(el.camStatus, 'Listo: ya puedes capturar', 'ok');
  else if (v?.noFace) setStatus(el.camStatus, 'Cara no detectada', 'error');
  else setStatus(el.camStatus, 'Acomódate dentro de las guías', 'warn');
}

function stopLoop() {
  cancelAnimationFrame(cam.raf);
  cam.raf = 0;
}

function exitWebcam() {
  cam.session++;
  stopLoop();
  stopCamera(cam.stream, el.video);
  cam.stream = null;
  cam.valid = null;
}

async function capture() {
  if (!cam.stream || el.video.readyState < 2) return;
  const frame = captureVideoFrame(el.video); // sin espejar
  const rect = { ...cam.rect };
  const forced = !(cam.valid?.ok && meetsMinimum(rect));
  exitWebcam();
  clearMessages();
  if (forced) addMessage('Captura forzada: la cara no cumplía todas las tolerancias.', 'warn');
  await openEditor(frame, { initialRect: rect, name: defaultFilename() });
}

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------

// original: imagen sin rotar · source: la rotada (la que se ve, se analiza y se exporta)
// rotRef: último recuadro elegido y el ángulo en que se eligió (base de cada rotación)
// detecting: la cara se está buscando de nuevo (tras abrir o rotar)
const ed = {
  original: null,
  source: null,
  face: null,
  auto: null,
  rotation: 0,
  rotRef: null,
  rotating: false,
  detecting: false,
};

const editor = new Editor(el.edOverlay, {
  evaluate(rect) {
    if (ed.detecting) {
      setHints(el.edHints, []);
      setStatus(el.edStatus, 'Detectando cara…');
      return { state: 'default', face: null };
    }
    const v = validateFace(ed.face, rect);
    const state = !ed.face ? 'noFace' : v.ok ? 'ok' : 'default';
    const hints = hintsFor(v.issues, 'editor');
    if (!meetsMinimum(rect)) hints.push(`El recorte es menor que ${MIN_CROP.width}×${MIN_CROP.height}: no se puede exportar`);
    setHints(el.edHints, hints);
    if (!ed.face) setStatus(el.edStatus, 'Sin cara detectada: ajusta el recuadro a mano', 'error');
    else if (v.ok) setStatus(el.edStatus, 'La cara cumple todas las guías', 'ok');
    else setStatus(el.edStatus, 'La cara no cumple las guías', 'warn');
    return { state, face: ed.face };
  },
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
  (deg, info) => applyRotation(deg, info),
);

/**
 * Abre el editor con una imagen nativa (canvas).
 * @param {HTMLCanvasElement} source
 * @param {{ initialRect?: object, name?: string }} opts
 */
async function openEditor(source, { initialRect = null, name = defaultFilename() } = {}) {
  editor.close();
  ed.original = source;
  ed.source = source;
  ed.face = null;
  ed.auto = null;
  ed.rotation = 0;
  ed.detecting = false;
  rotation.reset();
  showBase(source);
  el.filename.value = sanitizeFilename(name) || defaultFilename();
  showView('editor');
  setStatus(el.edStatus, 'Detectando cara…');
  setHints(el.edHints, []);

  const W = source.width;
  const H = source.height;
  checkImageSize(W, H);

  const result = await findFace(source);
  if (!result) return; // se abrió otra imagen (o se rotó) mientras tanto
  const { face, count } = result;
  ed.face = face;
  reportFaces(face, count);

  if (face) {
    ed.auto = rectFromFace(face, W, H);
    if (!initialRect) reportAutoRect(ed.auto);
  }
  editor.open(W, H, initialRect ?? ed.auto?.rect ?? fallbackRect(W, H));
  el.edOverlay.focus({ preventScroll: true });
}

/**
 * Detecta la cara más grande en `source`. Devuelve null si mientras tanto la
 * imagen del editor cambió (otra foto u otra rotación): el resultado ya no sirve.
 */
async function findFace(source) {
  let faces = [];
  if (!detectorError) {
    try {
      faces = await detectImage(source);
    } catch (err) {
      addImageMessage(`Error al detectar la cara: ${err.message}`, 'error');
    }
  }
  if (ed.source !== source) return null;
  return pickLargestFace(faces);
}

/** Pone `canvas` como imagen base del escenario del editor. */
function showBase(canvas) {
  canvas.classList.add('base');
  el.edStage.querySelectorAll('canvas.base').forEach((c) => c !== canvas && c.remove());
  if (!canvas.isConnected) el.edStage.prepend(canvas);
}

/**
 * Rota la imagen original `deg` grados y lleva el recuadro a la misma zona de
 * la foto. La cara se vuelve a detectar al terminar (final), no mientras se
 * arrastra el deslizante. Con giros de 90° se aplica el recuadro automático.
 */
async function applyRotation(deg, { final, kind }) {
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
  ed.face = null; // sus coordenadas eran del frame anterior
  ed.auto = null;
  ed.detecting = true;
  // Los avisos de la imagen anterior ya no aplican: se recalculan para la rotada.
  clearImageMessages();
  checkImageSize(rotated.width, rotated.height);
  showBase(rotated);
  ed.rotating = true;
  editor.open(rotated.width, rotated.height, next);
  ed.rotating = false;
  if (!final) return;

  const result = await findFace(rotated);
  if (!result) return;
  ed.detecting = false;
  ed.face = result.face;
  reportFaces(result.face, result.count);
  if (ed.face) {
    ed.auto = rectFromFace(ed.face, rotated.width, rotated.height);
    if (kind === 'quarter') {
      reportAutoRect(ed.auto);
      editor.setRect(ed.auto.rect); // la foto venía de lado: se propone el recuadro de la cara
      return;
    }
  }
  editor.render();
}

function fallbackRect(W, H) {
  // Igual que Python sin cara: 3:4 centrado al 78 %, llevado al mínimo si cabe.
  return scaleRectAroundCenter(centeredRect(W, H, DEFAULT_RECT_SCALE), 0, W, H);
}

function reportAutoRect(auto) {
  if (auto.faceTooSmall) {
    const w = Math.floor(auto.idealWidth);
    addImageMessage(
      `Cara demasiado pequeña: ${w}×${Math.floor((w * 4) / 3)} px, menor que ${MIN_CROP.width}×${MIN_CROP.height}. ` +
        'Usa una foto con más resolución o con la cara más cerca. ' +
        (auto.imageTooSmall ? '' : 'El recuadro se ajustó al mínimo.'),
      'error',
    );
  }
  if (auto.doesNotFit) {
    addImageMessage('La cara está muy cerca o muy grande: se usó el más grande posible.', 'warn');
  } else if (auto.shifted) {
    addImageMessage('El recuadro se desplazó para que quepa dentro de la imagen.', 'info');
  }
}

el.btnAutoRect.addEventListener('click', () => {
  if (!ed.source) return;
  if (ed.auto) editor.setRect(ed.auto.rect);
  else editor.setRect(fallbackRect(ed.source.width, ed.source.height));
});

el.btnNew.addEventListener('click', () => {
  editor.close();
  Object.assign(ed, { original: null, source: null, face: null, auto: null, rotation: 0, rotRef: null, detecting: false });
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
