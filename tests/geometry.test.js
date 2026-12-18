import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MIN_CROP, TEMPLATE } from '../src/config.js';
import {
  MIN_UNIT,
  centeredRect,
  clampRectToFrame,
  eyeLineY,
  guidePixels,
  hitTest,
  moveRect,
  pickLargestFace,
  rectFromFace,
  resizeRect,
  rotatePoint,
  rotateRect,
  rotatedSize,
  scaleRectAroundCenter,
  unrotatePoint,
  validateFace,
} from '../src/geometry.js';
import { hintsFor } from '../src/messages.js';

// Generado ejecutando el dibujar_mascara REAL de main_cv.py
// (scripts/gen_python_fixtures.py), registrando cada cv2.line.
const python = JSON.parse(readFileSync(new URL('./fixtures/python_guides.json', import.meta.url), 'utf8'));
const toRect = ([x1, y1, x2, y2]) => ({ x: x1, y: y1, width: x2 - x1, height: y2 - y1 });

describe('guidePixels: mismas líneas que main_cv.py', () => {
  it('hay casos de Python cargados', () => {
    expect(python.cases.length).toBeGreaterThan(30);
  });

  it.each(python.cases.map((c) => [c.rect.join(','), c]))('rect %s', (_name, c) => {
    const g = guidePixels(toRect(c.rect));
    expect(g.vertical).toEqual(c.vertical);
    expect(g.horizontal).toEqual(c.horizontal);
  });

  it('los colores BGR de Python corresponden a los RGB de config', () => {
    const c = python.cases[0].colors_bgr;
    const bgrToRgb = ([b, g, r]) => `rgb(${r},${g},${b})`;
    expect(bgrToRgb(c.guide)).toBe('rgb(0,200,255)');
    expect(bgrToRgb(c.center)).toBe('rgb(100,220,255)');
    expect(bgrToRgb(c.tolerance)).toBe('rgb(255,255,255)');
  });
});

describe('guidePixels: porcentajes exactos', () => {
  const exact = (rect) => {
    const g = guidePixels(rect);
    for (const [name, f] of Object.entries(TEMPLATE.vertical)) {
      expect(g.vertical[name], name).toBe(rect.x + rect.width * f);
    }
    for (const [name, f] of Object.entries(TEMPLATE.horizontal)) {
      expect(g.horizontal[name], name).toBe(rect.y + rect.height * f);
    }
  };

  it('480×640 en el origen', () => {
    const g = guidePixels({ x: 0, y: 0, width: 480, height: 640 });
    expect(g.vertical).toEqual({ leftTolerance: 96, leftGuide: 120, center: 240, rightGuide: 360, rightTolerance: 384 });
    expect(g.horizontal).toEqual({ topGuide: 256, centerLine: 288, bottomGuide: 320 });
  });

  it.each([
    [0, 0, 480, 640],
    [37, 11, 600, 800],
    [100, 200, 720, 960],
    [5, 5, 1200, 1600],
  ])('rect x=%i y=%i %i×%i', (x, y, width, height) => exact({ x, y, width, height }));

  // Python encadena truncamientos (p. ej. 40 % = h//2 - 2·int(h·0.05)), así que
  // cuando el porcentaje no da un entero la línea puede desviarse hasta ~1.8 px.
  // Se replica tal cual para que coincida con Python; nunca llega a 2 px.
  it('para cualquier tamaño, a menos de 2 px del porcentaje exacto (como Python)', () => {
    for (let w = 120; w <= 2000; w += 1) {
      for (const h of [Math.round((w * 4) / 3), w + 7]) {
        const r = { x: 13, y: 29, width: w, height: h };
        const g = guidePixels(r);
        for (const [n, f] of Object.entries(TEMPLATE.vertical)) {
          expect(Math.abs(g.vertical[n] - (r.x + w * f))).toBeLessThan(2);
        }
        for (const [n, f] of Object.entries(TEMPLATE.horizontal)) {
          expect(Math.abs(g.horizontal[n] - (r.y + h * f))).toBeLessThan(2);
        }
      }
    }
  });

  it('orden de las líneas: 40 % arriba, 50 % abajo (nombres corregidos respecto de Python)', () => {
    const g = guidePixels({ x: 0, y: 0, width: 600, height: 800 });
    expect(g.horizontal.topGuide).toBeLessThan(g.horizontal.centerLine);
    expect(g.horizontal.centerLine).toBeLessThan(g.horizontal.bottomGuide);
  });
});

describe('centeredRect (webcam)', () => {
  it('1280×720: el 3:4 más grande que cabe en el alto, centrado', () => {
    expect(centeredRect(1280, 720)).toEqual({ x: 370, y: 0, width: 540, height: 720 });
  });
  it('frame vertical 720×1280: lo limita el ancho', () => {
    expect(centeredRect(720, 1280)).toEqual({ x: 0, y: 160, width: 720, height: 960 });
  });
  it('640×480: queda por debajo del mínimo', () => {
    const r = centeredRect(640, 480);
    expect(r.height).toBe(480);
    expect(r.height).toBeLessThan(MIN_CROP.height);
  });
});

describe('rectFromFace', () => {
  const W = 4000;
  const H = 3000;

  it('ancho = cara/0.5, alto = ancho·4/3, cara centrada al 50 % / 45 %', () => {
    const face = { x: 1700, y: 1000, width: 600, height: 640 };
    const { rect, faceTooSmall, doesNotFit, shifted } = rectFromFace(face, W, H);
    expect(rect.width).toBe(1200);
    expect(rect.height).toBe(1600);
    expect(rect.x + rect.width * 0.5).toBe(face.x + face.width / 2);
    expect(rect.y + rect.height * 0.45).toBe(face.y + face.height / 2);
    expect({ faceTooSmall, doesNotFit, shifted }).toEqual({ faceTooSmall: false, doesNotFit: false, shifted: false });
  });

  it('el recuadro propuesto pasa la validación', () => {
    for (const fw of [240, 241, 301, 333, 500, 777]) {
      const face = { x: 1500.3, y: 900.7, width: fw, height: fw * 1.1 };
      const { rect } = rectFromFace(face, W, H);
      expect(rect.width * 4).toBe(rect.height * 3);
      expect(validateFace(face, rect).ok, `fw=${fw}`).toBe(true);
    }
  });

  it('si se sale por arriba/izquierda se desplaza sin cambiar el tamaño', () => {
    const face = { x: 10, y: 10, width: 400, height: 400 };
    const r = rectFromFace(face, W, H);
    expect(r.rect).toEqual({ x: 0, y: 0, width: 798, height: 1064 });
    expect(r.shifted).toBe(true);
    expect(r.doesNotFit).toBe(false);
  });

  it('si se sale por abajo/derecha se desplaza', () => {
    const face = { x: W - 300, y: H - 300, width: 300, height: 300 };
    const { rect, shifted } = rectFromFace(face, W, H);
    expect(rect.x + rect.width).toBe(W);
    expect(rect.y + rect.height).toBe(H);
    expect(shifted).toBe(true);
  });

  it('si aun desplazado no cabe, avisa (doesNotFit) y usa el máximo posible', () => {
    const face = { x: 500, y: 500, width: 2000, height: 2000 };
    const r = rectFromFace(face, W, H);
    expect(r.doesNotFit).toBe(true);
    expect(r.rect.height).toBe(3000);
    expect(r.rect.width).toBe(2250);
  });

  it('cara pequeña: faceTooSmall y NO se agranda la imagen (rect llevado al mínimo)', () => {
    const face = { x: 1000, y: 1000, width: 200, height: 200 }; // ideal 400×533
    const r = rectFromFace(face, W, H);
    expect(r.faceTooSmall).toBe(true);
    expect(r.rect.width).toBe(MIN_CROP.width);
    expect(r.rect.height).toBe(MIN_CROP.height);
  });

  it('imagen menor que el mínimo: imageTooSmall', () => {
    const r = rectFromFace({ x: 100, y: 100, width: 150, height: 150 }, 400, 500);
    expect(r.imageTooSmall).toBe(true);
    expect(r.rect.height).toBeLessThanOrEqual(500);
  });
});

describe('validateFace', () => {
  const rect = { x: 0, y: 0, width: 1000, height: 1333 };
  const face = (l, r, cy, h = 300) => ({ x: l * 1000, y: cy * 1333 - h / 2, width: (r - l) * 1000, height: h });

  it('dentro de tolerancias → ok', () => {
    expect(validateFace(face(0.22, 0.78, 0.45), rect).ok).toBe(true);
    expect(validateFace(face(0.2, 0.8, 0.4), rect).ok).toBe(true);
    expect(validateFace(face(0.25, 0.75, 0.5), rect).ok).toBe(true);
  });

  it('sin cara', () => {
    expect(validateFace(null, rect)).toMatchObject({ ok: false, noFace: true, issues: ['noFace'] });
  });

  it('cara estrecha → faceTooSmall (acércate)', () => {
    const v = validateFace(face(0.3, 0.7, 0.45), rect);
    expect(v.issues).toEqual(['faceTooSmall']);
    expect(hintsFor(v.issues, 'webcam')).toEqual(['Acércate a la cámara']);
  });

  it('cara ancha → faceTooLarge (aléjate)', () => {
    const v = validateFace(face(0.1, 0.9, 0.45), rect);
    expect(v.issues).toEqual(['faceTooLarge']);
    expect(hintsFor(v.issues, 'webcam')).toEqual(['Aléjate de la cámara']);
  });

  it('desplazada a la izquierda / derecha', () => {
    expect(validateFace(face(0.15, 0.7, 0.45), rect).issues).toEqual(['faceTooLeft']);
    expect(validateFace(face(0.3, 0.85, 0.45), rect).issues).toEqual(['faceTooRight']);
    expect(validateFace(face(0.05, 0.45, 0.45), rect).issues).toEqual(['faceTooSmall', 'faceTooLeft']);
  });

  it('centro vertical fuera de 40-50 %', () => {
    expect(validateFace(face(0.22, 0.78, 0.35), rect).issues).toEqual(['faceTooHigh']);
    expect(validateFace(face(0.22, 0.78, 0.55), rect).issues).toEqual(['faceTooLow']);
    expect(hintsFor(['faceTooHigh'], 'webcam')[0]).toMatch(/sube/i);
  });

  it('las indicaciones del editor hablan del recuadro', () => {
    expect(hintsFor(['faceTooSmall', 'faceTooLeft'], 'editor')).toEqual([
      'Achica el recuadro (la cara queda pequeña)',
      'Mueve el recuadro a la izquierda',
    ]);
  });
});

describe('línea de los ojos como referencia vertical', () => {
  const rect = { x: 0, y: 0, width: 1000, height: 1333 };
  // Caja del 22 % al 78 % de ancho; centro de la caja en boxCy y ojos en eyeY (fracciones del rect)
  const face = (boxCy, eyeY, h = 400) => ({
    x: 220,
    y: boxCy * 1333 - h / 2,
    width: 560,
    height: h,
    eyes: [
      { x: 380, y: eyeY * 1333 + 3 },
      { x: 620, y: eyeY * 1333 - 3 },
    ],
  });

  it('eyeLineY promedia los dos ojos; sin keypoints usa el centro de la caja', () => {
    expect(eyeLineY({ x: 0, y: 0, width: 10, height: 10, eyes: [{ x: 0, y: 40 }, { x: 0, y: 60 }] })).toBe(50);
    expect(eyeLineY({ x: 0, y: 100, width: 10, height: 50, eyes: null })).toBe(125);
  });

  it('valida con los ojos, no con el centro de la caja (punta de la nariz)', () => {
    // Centro de la caja al 45 % (antes "válido"), pero los ojos al 36 % → fuera
    const high = validateFace(face(0.45, 0.36), rect);
    expect(high.ok).toBe(false);
    expect(high.usedEyes).toBe(true);
    expect(high.issues).toEqual(['faceTooHigh']);
    expect(high.metrics.eyeY).toBeCloseTo(0.36, 5);

    // Centro de la caja al 55 % (antes "inválido"), ojos al 45 % → válido
    expect(validateFace(face(0.55, 0.45), rect).ok).toBe(true);

    // Ojos por debajo del 50 %
    expect(validateFace(face(0.6, 0.53), rect).issues).toEqual(['faceTooLow']);
  });

  it('límites de la franja: ojos al 40 % y al 50 % son válidos', () => {
    expect(validateFace(face(0.5, 0.4), rect).ok).toBe(true);
    expect(validateFace(face(0.5, 0.5), rect).ok).toBe(true);
  });

  it('rectFromFace pone los ojos en la línea central (45 %) y el resultado valida', () => {
    for (const fw of [240, 301, 500, 777]) {
      const f = {
        x: 1500.3,
        y: 900.7,
        width: fw,
        height: fw * 1.1,
        eyes: [
          { x: 1500.3 + fw * 0.3, y: 900.7 + fw * 0.38 },
          { x: 1500.3 + fw * 0.7, y: 900.7 + fw * 0.4 },
        ],
      };
      const { rect: r } = rectFromFace(f, 4000, 3000);
      expect(Math.abs(r.y + r.height * 0.45 - eyeLineY(f))).toBeLessThanOrEqual(0.5);
      expect(validateFace(f, r).ok, `fw=${fw}`).toBe(true);
    }
  });
});

describe('pickLargestFace', () => {
  it('elige la de mayor área y cuenta las caras', () => {
    const faces = [
      { x: 0, y: 0, width: 10, height: 10 },
      { x: 0, y: 0, width: 50, height: 40 },
      { x: 0, y: 0, width: 30, height: 30 },
    ];
    expect(pickLargestFace(faces)).toEqual({ face: faces[1], count: 3 });
    expect(pickLargestFace([])).toEqual({ face: null, count: 0 });
  });
});

describe('editor: mover y redimensionar', () => {
  const W = 2000;
  const H = 1500;
  const r0 = { x: 500, y: 200, width: 600, height: 800 };

  it('hitTest', () => {
    expect(hitTest(r0, 500, 200, 10)).toBe('nw');
    expect(hitTest(r0, 1100, 1000, 10)).toBe('se');
    expect(hitTest(r0, 800, 600, 10)).toBe('move');
    expect(hitTest(r0, 10, 10, 10)).toBe(null);
  });

  it('moveRect no sale del frame', () => {
    expect(moveRect(r0, -9999, 50, W, H)).toEqual({ ...r0, x: 0, y: 250 });
    expect(moveRect(r0, 9999, 9999, W, H)).toEqual({ ...r0, x: W - 600, y: H - 800 });
  });

  it('resizeRect mantiene 3:4 y la esquina opuesta', () => {
    const r = resizeRect(r0, 'se', 1400, 1100, W, H);
    expect(r.width * 4).toBe(r.height * 3);
    expect(r.x).toBe(r0.x);
    expect(r.y).toBe(r0.y);
    const n = resizeRect(r0, 'nw', 400, 0, W, H);
    expect(n.x + n.width).toBe(r0.x + r0.width);
    expect(n.y + n.height).toBe(r0.y + r0.height);
    expect(n.width * 4).toBe(n.height * 3);
  });

  it('resizeRect no baja del mínimo', () => {
    const r = resizeRect(r0, 'se', 510, 210, W, H);
    expect(r.width).toBe(MIN_CROP.width);
    expect(r.height).toBe(MIN_CROP.height);
    expect(MIN_UNIT * 3).toBe(MIN_CROP.width);
  });

  it('resizeRect no sale del frame', () => {
    const r = resizeRect(r0, 'se', 5000, 5000, W, H);
    expect(r.y + r.height).toBeLessThanOrEqual(H);
    expect(r.x + r.width).toBeLessThanOrEqual(W);
    expect(r.height).toBe(1300);
  });

  it('scaleRectAroundCenter respeta mínimo y frame', () => {
    expect(scaleRectAroundCenter(r0, -1000, W, H)).toMatchObject({ width: 480, height: 640 });
    expect(scaleRectAroundCenter(r0, 1000, W, H)).toMatchObject({ width: 1125, height: 1500, y: 0 });
  });

  it('clampRectToFrame', () => {
    expect(clampRectToFrame({ x: -5, y: -5, width: 30, height: 40 }, 100, 100)).toEqual({ x: 0, y: 0, width: 30, height: 40 });
  });
});

describe('rotación', () => {
  it('rotatedSize: múltiplos de 90° exactos', () => {
    expect(rotatedSize(1200, 1600, 0)).toEqual({ width: 1200, height: 1600 });
    expect(rotatedSize(1200, 1600, 90)).toEqual({ width: 1600, height: 1200 });
    expect(rotatedSize(1200, 1600, 180)).toEqual({ width: 1200, height: 1600 });
    expect(rotatedSize(1200, 1600, -90)).toEqual({ width: 1600, height: 1200 });
    expect(rotatedSize(1200, 1600, 270 + 360)).toEqual({ width: 1600, height: 1200 });
  });

  it('rotatedSize: 45° contiene la imagen completa', () => {
    const s = Math.SQRT1_2;
    expect(rotatedSize(1000, 1000, 45)).toEqual({ width: Math.ceil(2000 * s), height: Math.ceil(2000 * s) });
    const r = rotatedSize(1200, 1600, 10);
    expect(r.width).toBeGreaterThan(1200);
    expect(r.height).toBeGreaterThan(1600);
  });

  it('90° lleva (0,0) a (H,0) y 180° a (W,H)', () => {
    expect(rotatePoint(0, 0, 1200, 1600, 90)).toEqual({ x: 1600, y: 0 });
    expect(rotatePoint(0, 0, 1200, 1600, 180)).toEqual({ x: 1200, y: 1600 });
    expect(rotatePoint(0, 0, 1200, 1600, -90)).toEqual({ x: 0, y: 1200 });
  });

  it.each([0, 90, 180, 270, 7.5, -30, 45])('rotatePoint y unrotatePoint son inversas (%s°)', (deg) => {
    const p = rotatePoint(300, 1100, 1200, 1600, deg);
    const o = unrotatePoint(p.x, p.y, 1200, 1600, deg);
    expect(o.x).toBeCloseTo(300, 6);
    expect(o.y).toBeCloseTo(1100, 6);
  });

  it.each([
    [0, 90],
    [90, 180],
    [0, 12.5],
    [12.5, -40],
    [270, 0],
  ])('rotateRect %s° → %s°: 3:4, mínimo y dentro del frame', (from, to) => {
    const W = 3000;
    const H = 4000;
    const F = rotatedSize(W, H, from);
    const rect = centeredRect(F.width, F.height, 0.4);
    const r = rotateRect(rect, W, H, from, to);
    const T = rotatedSize(W, H, to);
    expect(r.width * 4).toBe(r.height * 3);
    expect(r.width).toBeGreaterThanOrEqual(MIN_CROP.width);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(T.width);
    expect(r.y + r.height).toBeLessThanOrEqual(T.height);
  });

  it('rotateRect conserva la zona de la foto (el centro sigue al mismo punto)', () => {
    const W = 3000;
    const H = 4000;
    const rect = { x: 300, y: 500, width: 960, height: 1280 }; // centro (780, 1140)
    const r = rotateRect(rect, W, H, 0, 90);
    const c = rotatePoint(780, 1140, W, H, 90);
    expect(r.x + r.width / 2).toBeCloseTo(c.x, 0);
    expect(r.y + r.height / 2).toBeCloseTo(c.y, 0);
  });

  it('rotateRect lleva al mínimo un recuadro chico si al girar la imagen ya lo permite', () => {
    // 640×480: no cabe 480×640, el recuadro inicial queda en 360×480 (k = 120).
    const start = scaleRectAroundCenter(centeredRect(640, 480, 0.78), 0, 640, 480);
    expect(start.height).toBeLessThan(MIN_CROP.height);
    // Girada 90° es 480×640: ahora sí cabe el mínimo.
    expect(rotateRect(start, 640, 480, 0, 90)).toEqual({ x: 0, y: 0, width: 480, height: 640 });
    // Al volver a 0° vuelve a no caber: queda el más grande posible.
    expect(rotateRect(start, 640, 480, 0, 0).height).toBe(480);
  });

  it('rotateRect achica el recuadro si no cabe en el frame girado', () => {
    // 1200×1600 con el recuadro máximo (1200×1600); girada 90° el frame es 1600×1200
    const r = rotateRect({ x: 0, y: 0, width: 1200, height: 1600 }, 1200, 1600, 0, 90);
    expect(r).toEqual({ x: 350, y: 0, width: 900, height: 1200 });
  });
});
