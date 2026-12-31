import type { Pt } from "../../engine/region";

/** Turns raw pointer positions into a smooth, dense line. Lengths are screen px, so zoom matters. */
export class Trail {
  /** Last position given (before smoothing): where a stroke continued with Shift starts. */
  current: Pt;
  private corner: Pt;
  private drawn: Pt;
  private width: number | undefined;

  constructor(p: Pt, width: number | undefined, private zoom: number, private emit: (p: Pt, width?: number) => void) {
    this.current = this.corner = this.drawn = p;
    this.width = width;
  }

  add(p: Pt, width?: number) {
    this.current = p;
    const distance = Math.hypot(p.x - this.corner.x, p.y - this.corner.y) * this.zoom;
    if (distance < 0.75) return;
    // Slow movement shows the hand's jitter and the pixel grid; fast movement needs no damping.
    const follow = Math.min(1, 0.4 + distance / 10);
    const corner = this.corner;
    const next = { x: corner.x + (p.x - corner.x) * follow, y: corner.y + (p.y - corner.y) * follow };
    this.curve(corner, { x: (corner.x + next.x) / 2, y: (corner.y + next.y) / 2 }, width);
    this.corner = next;
  }

  /** A straight segment to `p`, exactly. */
  line(p: Pt, width?: number) {
    if (this.corner !== this.drawn) this.put(this.corner, width);
    this.put(p, width);
    this.current = this.corner = p;
  }

  /** Catches up with the last position. */
  finish() {
    this.curve(this.corner, this.current, this.width);
  }

  private put(p: Pt, width?: number) {
    if (p.x === this.drawn.x && p.y === this.drawn.y) return;
    this.drawn = p;
    this.width = width;
    this.emit(p, width);
  }

  /** A quadratic curve from the last drawn point to `end`. */
  private curve(control: Pt, end: Pt, width?: number) {
    const { drawn: from, width: w0 = width } = this;
    const length = (Math.hypot(control.x - from.x, control.y - from.y) + Math.hypot(end.x - control.x, end.y - control.y)) * this.zoom;
    const steps = Math.min(24, Math.ceil(length / 3));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      this.put({
        x: u * u * from.x + 2 * u * t * control.x + t * t * end.x,
        y: u * u * from.y + 2 * u * t * control.y + t * t * end.y,
      }, width === undefined ? undefined : w0! + (width - w0!) * t);
    }
  }
}
