// Editor del recuadro: mover y redimensionar manteniendo 3:4, sin bajar del
// mínimo y sin salir de la imagen. Todo en píxeles nativos.
import { DRAW } from './config.js';
import { hitTest, moveRect, resizeRect, scaleRectAroundCenter } from './geometry.js';
import { drawOverlay, eventToNative } from './overlay.js';

const CURSORS = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', move: 'move' };

export class Editor {
  /**
   * @param {HTMLCanvasElement} overlay  canvas de la plantilla (encima de la imagen)
   * @param {(rect) => {state: string, face: object|null}} evaluate  validación por cada cambio
   * @param {(rect) => void} onChange
   */
  constructor(overlay, { evaluate, onChange }) {
    this.overlay = overlay;
    this.evaluate = evaluate;
    this.onChange = onChange;
    this.rect = null;
    this.frameW = 0;
    this.frameH = 0;
    this.drag = null;
    this.raf = 0;

    this.onDown = this.onDown.bind(this);
    this.onMove = this.onMove.bind(this);
    this.onUp = this.onUp.bind(this);
    this.onKey = this.onKey.bind(this);
    this.onResize = () => this.render();
    overlay.addEventListener('pointerdown', this.onDown);
    overlay.addEventListener('pointermove', this.onMove);
    overlay.addEventListener('pointerup', this.onUp);
    overlay.addEventListener('pointercancel', this.onUp);
    overlay.addEventListener('keydown', this.onKey);
    window.addEventListener('resize', this.onResize);
  }

  open(frameW, frameH, rect) {
    this.frameW = frameW;
    this.frameH = frameH;
    this.overlay.width = frameW;
    this.overlay.height = frameH;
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

  onDown(ev) {
    if (!this.rect) return;
    const p = eventToNative(this.overlay, ev);
    const hit = hitTest(this.rect, p.x, p.y, DRAW.handleHitRadius * p.scale);
    if (!hit) return;
    ev.preventDefault();
    this.overlay.setPointerCapture(ev.pointerId);
    this.drag = { hit, startX: p.x, startY: p.y, startRect: { ...this.rect } };
  }

  onMove(ev) {
    if (!this.rect) return;
    const p = eventToNative(this.overlay, ev);
    if (!this.drag) {
      const hit = hitTest(this.rect, p.x, p.y, DRAW.handleHitRadius * p.scale);
      this.overlay.style.cursor = CURSORS[hit] ?? 'default';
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
    if (this.drag && this.overlay.hasPointerCapture(ev.pointerId)) {
      this.overlay.releasePointerCapture(ev.pointerId);
    }
    this.drag = null;
  }

  /** Flechas: mover (Shift = ×10). +/-: redimensionar. */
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
    } else {
      return;
    }
    ev.preventDefault();
  }

  close() {
    cancelAnimationFrame(this.raf);
    this.rect = null;
    this.drag = null;
    const ctx = this.overlay.getContext('2d');
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
  }
}
