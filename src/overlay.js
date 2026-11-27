// Dibujo de la máscara y la plantilla sobre un canvas de resolución NATIVA
// (canvas.width/height = píxeles de la imagen o del video). El canvas se
// escala con CSS; los grosores se ajustan para verse igual en pantalla.
// Réplica visual de dibujar_mascara() de main_cv.py.
import { COLORS, DRAW } from './config.js';
import { HANDLES, guidePixels } from './geometry.js';

/** Factor píxeles nativos por píxel CSS del canvas. */
function nativePerCss(canvas) {
  const cssW = canvas.clientWidth;
  return cssW > 0 ? Math.max(1, canvas.width / cssW) : 1;
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} p
 * @param {{x,y,width,height}|null} p.rect   recuadro en píxeles nativos
 * @param {{x,y,width,height}|null} p.face   caja de la cara (opcional)
 * @param {'ok'|'noFace'|'default'} p.state  estado para el color
 * @param {boolean} [p.showHandles]          tiradores del editor
 */
export function drawOverlay(canvas, { rect, face = null, state = 'default', showHandles = false }) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const s = nativePerCss(canvas);
  ctx.clearRect(0, 0, W, H);
  ctx.setLineDash([]);
  ctx.lineCap = 'butt';

  if (rect) {
    const { x, y, width: w, height: h } = rect;
    const x2 = x + w;
    const y2 = y + h;

    // Exterior oscurecido (alpha 0.45)
    ctx.fillStyle = `rgba(0,0,0,${COLORS.maskAlpha})`;
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.rect(x, y, w, h);
    ctx.fill('evenodd');

    const ok = state === 'ok';
    const palette = ok ? COLORS.ok : COLORS;

    // Borde principal
    ctx.lineWidth = DRAW.borderWidth * s;
    ctx.strokeStyle = COLORS.border[state] ?? COLORS.border.default;
    ctx.strokeRect(x, y, w, h);

    // Guías
    const g = guidePixels(rect);
    const lw = Math.max(1, Math.round(DRAW.guideWidth * s));
    const off = lw % 2 === 1 ? 0.5 : 0; // líneas nítidas sobre píxeles enteros
    ctx.lineWidth = lw;

    ctx.strokeStyle = palette.center;
    line(ctx, g.vertical.center + off, y, g.vertical.center + off, y2);
    ctx.strokeStyle = palette.guide;
    line(ctx, g.vertical.leftGuide + off, y, g.vertical.leftGuide + off, y2);
    line(ctx, g.vertical.rightGuide + off, y, g.vertical.rightGuide + off, y2);
    ctx.strokeStyle = palette.tolerance;
    line(ctx, g.vertical.leftTolerance + off, y, g.vertical.leftTolerance + off, y2);
    line(ctx, g.vertical.rightTolerance + off, y, g.vertical.rightTolerance + off, y2);

    ctx.strokeStyle = palette.center;
    line(ctx, x, g.horizontal.centerLine + off, x2, g.horizontal.centerLine + off);
    ctx.strokeStyle = palette.guide;
    line(ctx, x, g.horizontal.topGuide + off, x2, g.horizontal.topGuide + off);
    line(ctx, x, g.horizontal.bottomGuide + off, x2, g.horizontal.bottomGuide + off);

    // Esquinas
    const cl = DRAW.cornerLength * s;
    ctx.lineWidth = DRAW.cornerWidth * s;
    ctx.strokeStyle = COLORS.corner;
    for (const [cx, cy, dx, dy] of [
      [x, y, 1, 1],
      [x2, y, -1, 1],
      [x, y2, 1, -1],
      [x2, y2, -1, -1],
    ]) {
      line(ctx, cx, cy, cx + dx * cl, cy);
      line(ctx, cx, cy, cx, cy + dy * cl);
    }

    if (showHandles) drawHandles(ctx, rect, s);
  }

  // Caja de la cara, punteada
  if (face) {
    ctx.lineWidth = Math.max(1, s);
    ctx.strokeStyle = COLORS.faceBox;
    ctx.setLineDash([DRAW.faceDash * s, DRAW.faceDash * s]);
    ctx.strokeRect(face.x, face.y, face.width, face.height);
    ctx.setLineDash([]);

    // Ojos: la referencia vertical de la validación
    if (face.eyes?.length === 2) {
      const [a, b] = face.eyes;
      ctx.lineWidth = Math.max(1, DRAW.eyeLineWidth * s);
      line(ctx, a.x, a.y, b.x, b.y);
      ctx.fillStyle = COLORS.faceBox;
      for (const p of face.eyes) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, DRAW.eyeRadius * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

function drawHandles(ctx, rect, s) {
  const size = DRAW.handleSize * s;
  const pts = {
    nw: [rect.x, rect.y],
    ne: [rect.x + rect.width, rect.y],
    sw: [rect.x, rect.y + rect.height],
    se: [rect.x + rect.width, rect.y + rect.height],
  };
  ctx.lineWidth = Math.max(1, s);
  for (const h of HANDLES) {
    const [cx, cy] = pts[h];
    ctx.fillStyle = COLORS.handle;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.fillRect(cx - size / 2, cy - size / 2, size, size);
    ctx.strokeRect(cx - size / 2, cy - size / 2, size, size);
  }
}

/** Convierte un evento de puntero a píxeles nativos del canvas. */
export function eventToNative(canvas, ev) {
  const r = canvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - r.left) * canvas.width) / r.width,
    y: ((ev.clientY - r.top) * canvas.height) / r.height,
    scale: canvas.width / r.width,
  };
}
