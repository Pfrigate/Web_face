// Geometría pura (sin DOM). Todo en píxeles nativos de la imagen.
//
// Rect: { x, y, width, height } con enteros; width:height siempre 3:4 exacto
//       (width = 3k, height = 4k).
// Cara: { x, y, width, height, eyes? } tal como la da el detector (puede tener
//       decimales). eyes = [{x,y}, {x,y}] en píxeles nativos, o null.

import { ASPECT, FACE_PLACEMENT, MIN_CROP, TEMPLATE } from './config.js';

const pyInt = Math.trunc; // int() de Python
// Quita el ruido de punto flotante de las diferencias entre constantes
// (0.25 - 0.2 = 0.04999999999999999 → 0.05), para multiplicar por el mismo
// double que el literal usado en Python.
const clean = (v) => Math.round(v * 1e12) / 1e12;

/** Unidad k mínima del recorte (width = 3k, height = 4k). */
export const MIN_UNIT = Math.max(
  Math.ceil(MIN_CROP.width / ASPECT.w),
  Math.ceil(MIN_CROP.height / ASPECT.h),
);

export function rectFromUnit(x, y, k) {
  return { x, y, width: ASPECT.w * k, height: ASPECT.h * k };
}

export function unitOf(rect) {
  return Math.round(rect.width / ASPECT.w);
}

/** Mayor k que cabe en un frame. */
export function maxUnitFor(frameW, frameH) {
  return Math.max(0, Math.min(Math.floor(frameW / ASPECT.w), Math.floor(frameH / ASPECT.h)));
}

export function meetsMinimum(rect) {
  return rect.width >= MIN_CROP.width && rect.height >= MIN_CROP.height;
}

/**
 * Altura de los ojos (promedio de ambos) en píxeles nativos. Es la referencia
 * vertical de la cara. Sin keypoints se usa el centro de la caja como respaldo.
 */
export function eyeLineY(face) {
  if (face.eyes?.length === 2) return (face.eyes[0].y + face.eyes[1].y) / 2;
  return face.y + face.height / 2;
}

// ---------------------------------------------------------------------------
// Guías
// ---------------------------------------------------------------------------

/** Posiciones exactas (sin redondear) de las guías, como fracciones. */
export function guideFractions() {
  return {
    vertical: { ...TEMPLATE.vertical },
    horizontal: { ...TEMPLATE.horizontal },
  };
}

/**
 * Posiciones en píxeles de las líneas guía de un recuadro, replicando la
 * aritmética entera de main_cv.py (dibujar_mascara, líneas 217-231):
 *   cx = x1 + w//2
 *   left_guide  = x1 + int(w*0.25);    right_guide = x2 - int(w*0.25)
 *   left_tol    = left_guide - int(w*0.05); right_tol = right_guide + int(w*0.05)
 *   cy55 = (y1 + h//2) - int(h*0.05)
 *   40 % = cy55 - int(h*0.05);          50 % = cy55 + int(h*0.05)
 * Las distancias se derivan de TEMPLATE, así que cambiar las constantes mueve
 * las líneas; con los valores por defecto el resultado es idéntico a Python.
 */
export function guidePixels(rect) {
  const { x, y, width: w, height: h } = rect;
  const x2 = x + w;
  const V = TEMPLATE.vertical;
  const H = TEMPLATE.horizontal;

  const center = x + Math.floor(w * V.center);
  const leftGuide = x + pyInt(w * V.leftGuide);
  const rightGuide = x2 - pyInt(w * clean(1 - V.rightGuide));
  const leftTolerance = leftGuide - pyInt(w * clean(V.leftGuide - V.leftTolerance));
  const rightTolerance = rightGuide + pyInt(w * clean(V.rightTolerance - V.rightGuide));

  const middle = y + Math.floor(h / 2);
  const centerLine = middle - pyInt(h * clean(0.5 - H.centerLine));
  const topGuide = centerLine - pyInt(h * clean(H.centerLine - H.topGuide));
  const bottomGuide = centerLine + pyInt(h * clean(H.bottomGuide - H.centerLine));

  return {
    vertical: { leftTolerance, leftGuide, center, rightGuide, rightTolerance },
    horizontal: { topGuide, centerLine, bottomGuide },
  };
}

// ---------------------------------------------------------------------------
// Recuadros
// ---------------------------------------------------------------------------

/** Desplaza (sin redimensionar) un rect para que quede dentro del frame. */
export function clampRectToFrame(rect, frameW, frameH) {
  const x = Math.min(Math.max(rect.x, 0), Math.max(0, frameW - rect.width));
  const y = Math.min(Math.max(rect.y, 0), Math.max(0, frameH - rect.height));
  return { ...rect, x, y };
}

/**
 * Recuadro 3:4 centrado: el más grande que cabe en el frame multiplicado por
 * `scale`. Con scale = 1 es el usado en la webcam (limitado por el alto
 * del frame, o por el ancho si el frame es vertical).
 */
export function centeredRect(frameW, frameH, scale = 1) {
  const k = Math.max(0, Math.floor(maxUnitFor(frameW, frameH) * scale));
  const r = rectFromUnit(0, 0, k);
  return { ...r, x: Math.floor((frameW - r.width) / 2), y: Math.floor((frameH - r.height) / 2) };
}

/**
 * Recuadro automático a partir de la caja de la cara.
 *   ancho = ancho_cara / 0.5, alto = ancho × 4/3
 *   centro x de la cara al 50 %, línea de los ojos al 45 %
 * Si se sale del frame se desplaza; si ni así cabe se reduce al máximo
 * posible (doesNotFit). Nunca se agranda la imagen: si el recuadro ideal es
 * menor que el mínimo, faceTooSmall = true y el rect se lleva al mínimo
 * (si la imagen lo permite) para que se pueda ajustar en el editor.
 */
export function rectFromFace(face, frameW, frameH) {
  const idealWidth = face.width / FACE_PLACEMENT.widthFraction;
  // floor: el recuadro nunca es más ancho que el ideal, así la cara no queda
  // por dentro de las guías del 25 %/75 % por redondeo.
  const idealUnit = Math.max(1, Math.floor(idealWidth / ASPECT.w));
  const maxUnit = maxUnitFor(frameW, frameH);

  const faceTooSmall = idealUnit < MIN_UNIT;
  const doesNotFit = idealUnit > maxUnit;
  const imageTooSmall = maxUnit < MIN_UNIT;

  let k = Math.min(idealUnit, maxUnit);
  if (!imageTooSmall) k = Math.max(k, MIN_UNIT);

  const { width, height } = rectFromUnit(0, 0, k);
  const cx = face.x + face.width / 2;
  const eyeY = eyeLineY(face);
  const placed = {
    x: Math.round(cx - FACE_PLACEMENT.centerX * width),
    y: Math.round(eyeY - FACE_PLACEMENT.eyeLineY * height),
    width,
    height,
  };
  const rect = clampRectToFrame(placed, frameW, frameH);
  return {
    rect,
    idealWidth,
    faceTooSmall,
    doesNotFit,
    imageTooSmall,
    shifted: rect.x !== placed.x || rect.y !== placed.y,
  };
}

/** De varias caras, la de mayor área. */
export function pickLargestFace(faces) {
  if (!faces || faces.length === 0) return { face: null, count: 0 };
  let best = faces[0];
  for (const f of faces) if (f.width * f.height > best.width * best.height) best = f;
  return { face: best, count: faces.length };
}

// ---------------------------------------------------------------------------
// Validación
// ---------------------------------------------------------------------------

// eps: holgura de 1 píxel nativo (las líneas y el recuadro son enteros).
const inRange = (v, min, max, eps = 0) => v >= min - eps && v <= max + eps;

/**
 * Valida la cara dentro del recuadro:
 *   borde izquierdo ∈ [20 %, 25 %], borde derecho ∈ [75 %, 80 %],
 *   línea de los ojos ∈ [40 %, 50 %] (ideal: 45 %, la línea central).
 * `issues` está en coordenadas de la imagen (sin espejar):
 *   faceTooSmall / faceTooLarge   → la cara es estrecha / ancha para el recuadro
 *   faceTooLeft / faceTooRight    → la cara está desplazada a ese lado del recuadro
 *   faceTooHigh / faceTooLow      → los ojos están por encima / debajo de la franja
 */
export function validateFace(face, rect) {
  if (!face) return { ok: false, noFace: true, issues: ['noFace'], checks: null, metrics: null };

  const V = TEMPLATE.vertical;
  const H = TEMPLATE.horizontal;
  const left = (face.x - rect.x) / rect.width;
  const right = (face.x + face.width - rect.x) / rect.width;
  const centerX = (left + right) / 2;
  const eyeY = (eyeLineY(face) - rect.y) / rect.height;
  const widthFrac = right - left;
  const ex = 1 / rect.width;
  const ey = 1 / rect.height;

  const checks = {
    left: { value: left, min: V.leftTolerance, max: V.leftGuide, ok: inRange(left, V.leftTolerance, V.leftGuide, ex) },
    right: { value: right, min: V.rightGuide, max: V.rightTolerance, ok: inRange(right, V.rightGuide, V.rightTolerance, ex) },
    eyeLine: { value: eyeY, min: H.topGuide, max: H.bottomGuide, ok: inRange(eyeY, H.topGuide, H.bottomGuide, ey) },
  };

  const issues = [];
  const minW = V.rightGuide - V.leftGuide; // 0.5
  const maxW = V.rightTolerance - V.leftTolerance; // 0.6
  const sizeOk = widthFrac >= minW - 2 * ex && widthFrac <= maxW + 2 * ex;
  if (!sizeOk) issues.push(widthFrac < minW ? 'faceTooSmall' : 'faceTooLarge');

  if (sizeOk) {
    if (!checks.left.ok || !checks.right.ok) {
      const tooLeft = left < V.leftTolerance - ex || right < V.rightGuide - ex;
      issues.push(tooLeft ? 'faceTooLeft' : 'faceTooRight');
    }
  } else {
    // Con el tamaño mal, la dirección se juzga por el centro con media holgura.
    const slack = (maxW - minW) / 2;
    if (centerX < V.center - slack) issues.push('faceTooLeft');
    else if (centerX > V.center + slack) issues.push('faceTooRight');
  }

  if (!checks.eyeLine.ok) issues.push(eyeY < H.topGuide ? 'faceTooHigh' : 'faceTooLow');

  const ok = checks.left.ok && checks.right.ok && checks.eyeLine.ok;
  return {
    ok,
    noFace: false,
    usedEyes: face.eyes?.length === 2,
    issues: ok ? [] : issues,
    checks,
    metrics: { left, right, centerX, eyeY, widthFrac },
  };
}

// ---------------------------------------------------------------------------
// Edición (mover / redimensionar manteniendo 3:4)
// ---------------------------------------------------------------------------

export const HANDLES = ['nw', 'ne', 'sw', 'se'];

/** Qué parte del rect está bajo el punto: esquina, 'move' o null. */
export function hitTest(rect, px, py, radius) {
  const corners = {
    nw: [rect.x, rect.y],
    ne: [rect.x + rect.width, rect.y],
    sw: [rect.x, rect.y + rect.height],
    se: [rect.x + rect.width, rect.y + rect.height],
  };
  for (const h of HANDLES) {
    const [cx, cy] = corners[h];
    if (Math.abs(px - cx) <= radius && Math.abs(py - cy) <= radius) return h;
  }
  if (px >= rect.x && px <= rect.x + rect.width && py >= rect.y && py <= rect.y + rect.height) return 'move';
  return null;
}

/** Mueve el rect (dx, dy) sin salir del frame. */
export function moveRect(rect, dx, dy, frameW, frameH) {
  return clampRectToFrame({ ...rect, x: Math.round(rect.x + dx), y: Math.round(rect.y + dy) }, frameW, frameH);
}

/**
 * Redimensiona arrastrando una esquina hasta (px, py), con la esquina
 * opuesta fija. Mantiene 3:4 exacto, no baja del mínimo y no sale del frame.
 * Si no hay espacio para el mínimo, devuelve el rect sin cambios.
 */
export function resizeRect(rect, handle, px, py, frameW, frameH) {
  const east = handle === 'ne' || handle === 'se';
  const south = handle === 'sw' || handle === 'se';
  const ax = east ? rect.x : rect.x + rect.width; // ancla
  const ay = south ? rect.y : rect.y + rect.height;

  const dw = east ? px - ax : ax - px;
  const dh = south ? py - ay : ay - py;
  let k = Math.round(Math.max(dw / ASPECT.w, dh / ASPECT.h));

  const spaceW = east ? frameW - ax : ax;
  const spaceH = south ? frameH - ay : ay;
  const kMax = Math.min(Math.floor(spaceW / ASPECT.w), Math.floor(spaceH / ASPECT.h));
  if (kMax < MIN_UNIT) return rect;
  k = Math.min(Math.max(k, MIN_UNIT), kMax);

  const width = ASPECT.w * k;
  const height = ASPECT.h * k;
  return {
    x: east ? ax : ax - width,
    y: south ? ay : ay - height,
    width,
    height,
  };
}

/** Escala un rect alrededor de su centro (para botones +/−), dentro del frame. */
export function scaleRectAroundCenter(rect, deltaUnits, frameW, frameH) {
  const k = Math.min(Math.max(unitOf(rect) + deltaUnits, MIN_UNIT), maxUnitFor(frameW, frameH));
  if (k < MIN_UNIT) return rect;
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const r = rectFromUnit(0, 0, k);
  return clampRectToFrame(
    { ...r, x: Math.round(cx - r.width / 2), y: Math.round(cy - r.height / 2) },
    frameW,
    frameH,
  );
}

// ---------------------------------------------------------------------------
// Rotación de la imagen (antes del recorte)
// Ángulo en grados, positivo = horario en pantalla (canvas con y hacia abajo).
// La imagen rotada se centra en un frame que la contiene completa.
// ---------------------------------------------------------------------------

/** cos/sin exactos en múltiplos de 90° (sin restos como 6e-17). */
function trig(deg) {
  const d = ((deg % 360) + 360) % 360;
  if (d % 90 === 0) {
    const q = d / 90;
    return { c: [1, 0, -1, 0][q], s: [0, 1, 0, -1][q] };
  }
  const rad = (d * Math.PI) / 180;
  return { c: Math.cos(rad), s: Math.sin(rad) };
}

/** Tamaño del frame que contiene la imagen w×h rotada `deg` grados. */
export function rotatedSize(w, h, deg) {
  const { c, s } = trig(deg);
  if (c === 0 || s === 0) return Math.abs(s) === 1 ? { width: h, height: w } : { width: w, height: h };
  const clean = (v) => Math.round(v * 1e6) / 1e6; // evita que 480.0000000001 suba a 481
  return {
    width: Math.ceil(clean(Math.abs(w * c) + Math.abs(h * s))),
    height: Math.ceil(clean(Math.abs(w * s) + Math.abs(h * c))),
  };
}

/** Punto de la imagen original (w×h) → punto en el frame rotado `deg`. */
export function rotatePoint(x, y, w, h, deg) {
  const { c, s } = trig(deg);
  const R = rotatedSize(w, h, deg);
  const dx = x - w / 2;
  const dy = y - h / 2;
  return { x: R.width / 2 + dx * c - dy * s, y: R.height / 2 + dx * s + dy * c };
}

/** Inversa de rotatePoint: punto del frame rotado `deg` → punto de la imagen original (w×h). */
export function unrotatePoint(x, y, w, h, deg) {
  const { c, s } = trig(deg);
  const R = rotatedSize(w, h, deg);
  const dx = x - R.width / 2;
  const dy = y - R.height / 2;
  return { x: w / 2 + dx * c + dy * s, y: h / 2 - dx * s + dy * c };
}

/**
 * Lleva el recuadro del frame rotado `fromDeg` al frame rotado `toDeg` de la
 * misma imagen original (origW×origH): conserva su centro (la misma zona de la
 * foto) y su tamaño 3:4, limitado al nuevo frame, y lo encaja dentro.
 */
export function rotateRect(rect, origW, origH, fromDeg, toDeg) {
  const R = rotatedSize(origW, origH, toDeg);
  const o = unrotatePoint(rect.x + rect.width / 2, rect.y + rect.height / 2, origW, origH, fromDeg);
  const c = rotatePoint(o.x, o.y, origW, origH, toDeg);
  // Si el recuadro venía por debajo del mínimo (la imagen no lo permitía) y el
  // frame girado ya lo permite, se lleva al mínimo; nunca más grande que el frame.
  const k = Math.min(Math.max(unitOf(rect), MIN_UNIT), maxUnitFor(R.width, R.height));
  const r = rectFromUnit(0, 0, k);
  return clampRectToFrame(
    { ...r, x: Math.round(c.x - r.width / 2), y: Math.round(c.y - r.height / 2) },
    R.width,
    R.height,
  );
}
