// Única fuente de verdad para todas las constantes configurables.
// Todos los porcentajes son fracciones del RECUADRO DE RECORTE (no del frame).

/** Relación de aspecto del recorte (ancho:alto). */
export const ASPECT = Object.freeze({ w: 3, h: 4 });

/** Tamaño mínimo del recorte en píxeles nativos. */
export const MIN_CROP = Object.freeze({ width: 480, height: 640 });

/** Tamaño de la exportación "exacta". */
export const EXACT_EXPORT = Object.freeze({ width: 480, height: 640 });

/** Plantilla de guías. Mismas posiciones que main_cv.py (líneas 216-248). */
export const TEMPLATE = Object.freeze({
  // Verticales, desde el borde izquierdo
  vertical: Object.freeze({
    leftTolerance: 0.2, //  left_guide_tolerance en Python (blanco)
    leftGuide: 0.25, //     left_guide (celeste)
    center: 0.5, //         cx (celeste claro)
    rightGuide: 0.75, //    right_guide (celeste)
    rightTolerance: 0.8, // right_guide_tolerance (blanco)
  }),
  // Horizontales, desde el borde superior.
  // Ojo: en Python los nombres están invertidos (bottom_guide = 40 %, top_guide = 50 %).
  horizontal: Object.freeze({
    topGuide: 0.4, //    bottom_guide en Python (celeste)
    centerLine: 0.45, // cy55 en Python (celeste claro)
    bottomGuide: 0.5, // top_guide en Python (celeste)
  }),
});

/**
 * Dónde se ubica la cara dentro del recuadro automático:
 * la cara ocupa de leftGuide a rightGuide (25 %-75 % → 50 % del ancho),
 * su centro x va en `center` y la LÍNEA DE LOS OJOS en `centerLine` (45 %),
 * es decir, en la intersección de las líneas centrales.
 */
export const FACE_PLACEMENT = Object.freeze({
  widthFraction: TEMPLATE.vertical.rightGuide - TEMPLATE.vertical.leftGuide,
  centerX: TEMPLATE.vertical.center,
  eyeLineY: TEMPLATE.horizontal.centerLine,
});

/**
 * Índices de los keypoints de blaze_face (0 ojo derecho, 1 ojo izquierdo,
 * 2 punta de la nariz, 3 boca, 4 y 5 orejas). La altura de los ojos es el
 * promedio de ambos; si el detector no da keypoints se usa el centro de la caja.
 */
export const FACE_KEYPOINTS = Object.freeze({ rightEye: 0, leftEye: 1 });

/** Escala del recuadro fijo de la webcam respecto del frame (1 = el más grande que quepa). */
export const WEBCAM_RECT_SCALE = 1.0;

/** Escala del recuadro por defecto cuando no se detecta cara (igual que Python: 0.78). */
export const DEFAULT_RECT_SCALE = 0.78;

/** Cámara. */
export const CAMERA_FACING_MODE = 'user';

/**
 * Resoluciones que se pueden pedir. 'max' abre la cámara pidiendo hasta 4K y
 * luego sube al alto máximo que informa track.getCapabilities() (el alto es
 * lo que limita el recorte 3:4 en un frame horizontal).
 */
export const CAMERA_RESOLUTIONS = Object.freeze([
  Object.freeze({ id: 'max', label: 'Máxima disponible', width: 3840, height: 2160 }),
  Object.freeze({ id: '1080', label: '1920×1080', width: 1920, height: 1080 }),
  Object.freeze({ id: '720', label: '1280×720', width: 1280, height: 720 }),
]);
export const CAMERA_DEFAULT_RESOLUTION = 'max';

/** Detector. */
export const DETECTOR = Object.freeze({
  wasmPath: 'mediapipe/wasm', // relativo a BASE_URL, servido desde /public
  modelPath: 'models/blaze_face_short_range.tflite',
  minDetectionConfidence: 0.5,
});

/** Exportación JPEG: siempre a EXACT_EXPORT (480×640) y con esta calidad (1 = 100 %). */
export const JPEG = Object.freeze({ quality: 1, minQuality: 0.5, maxQuality: 1 });

/**
 * Colores. Python usa BGR; aquí están convertidos a RGB:
 *   (255,200,0)   → rgb(0,200,255)    celeste
 *   (255,220,100) → rgb(100,220,255)  celeste claro
 *   (255,255,255) → blanco
 *   (0,255,255)   → rgb(255,255,0)    amarillo (esquinas y caja de la cara)
 *   (0,0,255)     → rojo  (sin cara)
 *   (0,255,0)     → verde (listo)
 */
export const COLORS = Object.freeze({
  guide: 'rgb(0,200,255)',
  center: 'rgb(100,220,255)',
  tolerance: 'rgb(255,255,255)',
  corner: 'rgb(255,255,0)',
  faceBox: 'rgb(255,255,0)',
  border: Object.freeze({
    default: 'rgb(0,200,255)',
    noFace: 'rgb(255,0,0)',
    ok: 'rgb(0,255,0)',
  }),
  // Plantilla cuando todas las tolerancias se cumplen
  ok: Object.freeze({
    guide: 'rgb(0,255,0)',
    center: 'rgb(140,255,140)',
    tolerance: 'rgb(200,255,200)',
  }),
  handle: 'rgb(255,255,255)',
  maskAlpha: 0.45,
});

/** Tamaños de dibujo, en "píxeles de pantalla" (se escalan con la resolución). */
export const DRAW = Object.freeze({
  guideWidth: 1,
  borderWidth: 2,
  cornerLength: 25,
  cornerWidth: 2,
  faceDash: 10,
  eyeRadius: 4,
  eyeLineWidth: 1.5,
  handleSize: 14,
  handleHitRadius: 22,
});

/**
 * Rotación de la imagen en el editor, antes del recorte: pasos de 90° más un
 * ángulo fino. Con ángulo fino la imagen se agranda para entrar completa y las
 * esquinas vacías se rellenan con `fill`.
 */
export const ROTATION = Object.freeze({ fineMin: -45, fineMax: 45, fineStep: 0.5, fill: '#ffffff' });

/**
 * Zoom del editor con la rueda del mouse (solo vista; no cambia la exportación).
 * 1 = imagen ajustada a la pantalla. El máximo es el menor entre `maxZoom` y el
 * zoom en que cada píxel nativo ocupa `maxCssPerNative` píxeles de pantalla.
 */
export const ZOOM = Object.freeze({
  maxZoom: 20,
  maxCssPerNative: 2,
  wheelSpeed: 0.0015, // factor por unidad de deltaY: zoom × e^(−deltaY·wheelSpeed)
  buttonStep: 1.25,
});
