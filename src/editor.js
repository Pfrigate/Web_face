// Editor del recuadro: mover y redimensionar manteniendo 3:4, sin bajar del
// mínimo y sin salir de la imagen. Todo en píxeles nativos.
// Zoom con la rueda del mouse: solo cambia el tamaño en pantalla (CSS) de la
// imagen y del overlay; las coordenadas y la exportación siguen en nativo.
import { DRAW, ZOOM } from './config.js';
import { hitTest, moveRect, resizeRect, scaleRectAroundCenter } from './geometry.js';
import { drawOverlay, eventToNative } from './overlay.js';

/**
 * Conecta los botones de zoom (−, +, ajustar) y el indicador de porcentaje.
 * Todos opcionales: si un elemento no existe en el HTML se ignora.
 */
export function bindZoomControls(editor, { zoomIn, zoomOut, fit, level }) {
  editor.onZoom = (z) => {
    if (level) level.textContent = `${Math.round(z * 100)} %`;
    if (fit) fit.disabled = z <= 1;
    if (zoomOut) zoomOut.disabled = z <= 1;
    if (zoomIn) zoomIn.disabled = z > 1 && z >= editor.maxZoom;
  };
  zoomIn?.addEventListener('click', () => editor.zoomBy(ZOOM.buttonStep));
  zoomOut?.addEventListener('click', () => editor.zoomBy(1 / ZOOM.buttonStep));
  fit?.addEventListener('click', () => editor.resetZoom());
}

const CURSORS ={ nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', move: 'move' };

export class Editor {
  /**
   * Estructura esperada: wrap (.stage-wrap) > stage (.stage) > [canvas.base, overlay].
   * @param {HTMLCanvasElement} overlay  canvas de la plantilla (encima de la imagen)
   * @param {(rect) => {state: string, face: object|null}} evaluate  validación por cada cambio
   * @param {(rect) => void} onChange
   * @param {(zoom: number) => void} [onZoom]  1 = ajustada a la pantalla
   */
  constructor(overlay, { evaluate, onChange, onZoom }) {
    this.overlay = overlay;
    this.stage = overlay.parentElement;
    this.wrap = this.stage.parentElement;
    this.evaluate = evaluate;
    this.onChange = onChange;
    this.onZoom = onZoom;
    this.rect = null;
    this.frameW = 0;
    this.frameH = 0;
    this.drag = null;
    this.pan = null;
    this.raf = 0;
    this.zoom = 1;
    this.fit = null; // tamaño CSS de la imagen ajustada (zoom 1)

    this.onDown = this.onDown.bind(this);
    this.onMove = this.onMove.bind(this);
    this.onUp = this.onUp.bind(this);
    this.onKey = this.onKey.bind(this);
    this.onWheel = this.onWheel.bind(this);
    this.onResize = () => {
      // El tamaño ajustado depende de la ventana: se vuelve a 1 para medirlo de nuevo.
      if (this.zoom > 1) this.resetZoom();
      else this.render();
    };
    overlay.addEventListener('pointerdown', this.onDown);
    overlay.addEventListener('pointermove', this.onMove);
    overlay.addEventListener('pointerup', this.onUp);
    overlay.addEventListener('pointercancel', this.onUp);
    overlay.addEventListener('keydown', this.onKey);
    this.wrap.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('resize', this.onResize);
  }

  open(frameW, frameH, rect) {
    this.frameW = frameW;
    this.frameH = frameH;
    this.overlay.width = frameW;
    this.overlay.height = frameH;
    this.resetZoom();
    this.setRect(rect);
  }

  setRect(rect) {
    this.rect = { ...rect };
    this.onChange?.(this.rect);
    this.render();
  }

  render() {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => {
      if (!this.rect) return;
      const { state, face } = this.evaluate(this.rect);
      drawOverlay(this.overlay, { rect: this.rect, face, state, showHandles: true });
    });
  }

  // -------------------------------------------------------------------------
  // Zoom
  // -------------------------------------------------------------------------

  base() {
    return this.stage.querySelector('.base');
  }

  get maxZoom() {
    if (!this.fit?.w) return 1;
    return Math.max(1, Math.min(ZOOM.maxZoom, (this.frameW * ZOOM.maxCssPerNative) / this.fit.w));
  }

  /** Aplica `zoom` dejando fijo el punto de pantalla (clientX, clientY). Sin punto: el centro visible. */
  zoomTo(zoom, clientX, clientY) {
    const base = this.base();
    if (!this.rect || !base) return;
    if (this.zoom === 1) {
      // Con zoom 1 manda el CSS (max-width / max-height): se mide ese tamaño.
      const r = base.getBoundingClientRect();
      this.fit = { w: r.width, h: r.height };
    }
    if (!this.fit.w || !this.fit.h) return;

    let z = Math.min(Math.max(zoom, 1), this.maxZoom);
    if (z < 1.01) z = 1;
    if (Math.abs(z - this.zoom) < 1e-4) return;

    if (clientX === undefined) {
      const w = this.wrap.getBoundingClientRect();
      clientX = w.left + w.width / 2;
      clientY = w.top + w.height / 2;
    }
    const before = this.stage.getBoundingClientRect();
    const fx = (clientX - before.left) / before.width;
    const fy = (clientY - before.top) / before.height;

    this.zoom = z;
    this.applyZoom();

    const after = this.stage.getBoundingClientRect();
    this.wrap.scrollLeft += after.left + fx * after.width - clientX;
    this.wrap.scrollTop += after.top + fy * after.height - clientY;
    this.render();
    this.onZoom?.(this.zoom);
  }

  zoomBy(factor, clientX, clientY) {
    this.zoomTo(this.zoom * factor, clientX, clientY);
  }

  resetZoom() {
    this.zoom = 1;
    this.pan = null;
    this.applyZoom();
    this.wrap.scrollLeft = 0;
    this.wrap.scrollTop = 0;
    this.render();
    this.onZoom?.(1);
  }

  applyZoom() {
    const base = this.base();
    const zoomed = this.zoom > 1 && !!this.fit;
    this.wrap.classList.toggle('zoomed', zoomed);
    // El alto del visor queda fijo en el de la imagen ajustada; lo demás se desplaza.
    this.wrap.style.height = zoomed ? `${this.fit.h}px` : '';
    if (base) {
      base.style.width = zoomed ? `${this.fit.w * this.zoom}px` : '';
      base.style.height = zoomed ? `${this.fit.h * this.zoom}px` : '';
    }
  }

  onWheel(ev) {
    if (!this.rect) return;
    ev.preventDefault(); // la rueda hace zoom en vez de desplazar la página
    let dy = ev.deltaY;
    if (ev.deltaMode === 1) dy *= 16; // líneas
    else if (ev.deltaMode === 2) dy *= this.wrap.clientHeight; // páginas
    this.zoomBy(Math.exp(-dy * ZOOM.wheelSpeed), ev.clientX, ev.clientY);
  }

  // -------------------------------------------------------------------------
  // Puntero y teclado
  // -------------------------------------------------------------------------

  onDown(ev) {
    if (!this.rect) return;
    const p = eventToNative(this.overlay, ev);
    const hit = hitTest(this.rect, p.x, p.y, DRAW.handleHitRadius * p.scale);
    if (!hit) {
      // Fuera del recuadro, con zoom: arrastrar desplaza la vista.
      if (this.zoom <= 1) return;
      ev.preventDefault();
      this.overlay.setPointerCapture(ev.pointerId);
      this.pan = { x: ev.clientX, y: ev.clientY, left: this.wrap.scrollLeft, top: this.wrap.scrollTop };
      this.overlay.style.cursor = 'grabbing';
      return;
    }
    ev.preventDefault();
    this.overlay.setPointerCapture(ev.pointerId);
    this.drag = { hit, startX: p.x, startY: p.y, startRect: { ...this.rect } };
  }

  onMove(ev) {
    if (!this.rect) return;
    if (this.pan) {
      this.wrap.scrollLeft = this.pan.left - (ev.clientX - this.pan.x);
      this.wrap.scrollTop = this.pan.top - (ev.clientY - this.pan.y);
      return;
    }
    const p = eventToNative(this.overlay, ev);
    if (!this.drag) {
      const hit = hitTest(this.rect, p.x, p.y, DRAW.handleHitRadius * p.scale);
      this.overlay.style.cursor = CURSORS[hit] ?? (this.zoom > 1 ? 'grab' : 'default');
      return;
    }
    const { hit, startX, startY, startRect } = this.drag;
    const next =
      hit === 'move'
        ? moveRect(startRect, p.x - startX, p.y - startY, this.frameW, this.frameH)
        : resizeRect(startRect, hit, p.x, p.y, this.frameW, this.frameH);
    this.setRect(next);
  }

  onUp(ev) {
    if ((this.drag || this.pan) && this.overlay.hasPointerCapture(ev.pointerId)) {
      this.overlay.releasePointerCapture(ev.pointerId);
    }
    if (this.pan) this.overlay.style.cursor = 'grab';
    this.drag = null;
    this.pan = null;
  }

  /** Flechas: mover (Shift = ×10). +/-: redimensionar. 0: quitar el zoom. */
  onKey(ev) {
    if (!this.rect) return;
    const step = ev.shiftKey ? 10 : 1;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[ev.key]) {
      const [dx, dy] = moves[ev.key];
      this.setRect(moveRect(this.rect, dx, dy, this.frameW, this.frameH));
    } else if (ev.key === '+' || ev.key === '=') {
      this.setRect(scaleRectAroundCenter(this.rect, step, this.frameW, this.frameH));
    } else if (ev.key === '-' || ev.key === '_') {
      this.setRect(scaleRectAroundCenter(this.rect, -step, this.frameW, this.frameH));
    } else if (ev.key === '0') {
      this.resetZoom();
    } else {
      return;
    }
    ev.preventDefault();
  }

  close() {
    cancelAnimationFrame(this.raf);
    this.rect = null;
    this.drag = null;
    this.resetZoom();
    const ctx = this.overlay.getContext('2d');
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
  }
}
