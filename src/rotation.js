// Rotación de la imagen en el editor (antes del recorte). Compartido por la
// versión manual y la de detección. La geometría (tamaños, puntos, recuadro)
// está en geometry.js; aquí solo el dibujo y los controles.
import { ROTATION } from './config.js';
import { rotatedSize } from './geometry.js';

/**
 * Devuelve un canvas nuevo con `src` rotado `deg` grados (positivo = horario),
 * centrado en un frame que lo contiene completo. Las esquinas vacías se
 * rellenan con `fill`. Con 0° devuelve el mismo `src`.
 */
export function rotateCanvas(src, deg, fill = ROTATION.fill) {
  if (deg % 360 === 0) return src;
  const { width, height } = rotatedSize(src.width, src.height, deg);
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d');
  if (!ctx || out.width !== width || out.height !== height) {
    throw new Error(
      `No se pudo rotar: la imagen girada (${width}×${height}) es demasiado grande para este navegador. Prueba con una foto más chica.`,
    );
  }
  if (deg % 90 !== 0) {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(width / 2, height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return out;
}

/**
 * Conecta los botones ↺/↻ 90°, el deslizante de ángulo fino y «Restablecer».
 * Llama a onRotate(totalDeg, { final, kind }):
 *   kind: 'quarter' (90°), 'fine' (deslizante) o 'reset';
 *   final: false mientras se arrastra el deslizante, true al soltar y en los botones.
 * Todos los elementos son opcionales.
 * @returns {{ reset(): void, get total(): number }}
 */
export function bindRotationControls({ left, right, fine, fineLevel, reset }, onRotate) {
  const state = { quarter: 0, fine: 0 };
  const total = () => state.quarter * 90 + state.fine;

  const fmt = (v) => `${v > 0 ? '+' : ''}${Number(v.toFixed(1))}°`;
  const sync = () => {
    if (fine) fine.value = String(state.fine);
    if (fineLevel) fineLevel.textContent = fmt(state.fine);
    if (reset) reset.disabled = total() === 0;
  };

  if (fine) {
    fine.min = String(ROTATION.fineMin);
    fine.max = String(ROTATION.fineMax);
    fine.step = String(ROTATION.fineStep);
  }

  const turn = (dir) => {
    state.quarter = (state.quarter + dir + 4) % 4;
    sync();
    onRotate(total(), { final: true, kind: 'quarter' });
  };
  left?.addEventListener('click', () => turn(-1));
  right?.addEventListener('click', () => turn(1));

  // Mientras se arrastra: como mucho un giro por cuadro.
  let raf = 0;
  fine?.addEventListener('input', () => {
    state.fine = Number(fine.value);
    sync();
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      onRotate(total(), { final: false, kind: 'fine' });
    });
  });
  fine?.addEventListener('change', () => {
    cancelAnimationFrame(raf);
    raf = 0;
    state.fine = Number(fine.value);
    sync();
    onRotate(total(), { final: true, kind: 'fine' });
  });

  reset?.addEventListener('click', () => {
    state.quarter = 0;
    state.fine = 0;
    sync();
    onRotate(0, { final: true, kind: 'reset' });
  });

  sync();
  return {
    /** Vuelve a 0° sin avisar (al abrir una imagen nueva). */
    reset() {
      cancelAnimationFrame(raf);
      raf = 0;
      state.quarter = 0;
      state.fine = 0;
      sync();
    },
    get total() {
      return total();
    },
  };
}
