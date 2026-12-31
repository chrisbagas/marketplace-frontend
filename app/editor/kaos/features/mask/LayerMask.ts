import { classRegistry, FabricObject, type FabricObjectProps, type TMat2D } from "fabric";
import { drawOps, type PaintOp } from "../../engine/strokes";

export type MaskBase = "full" | "empty" | "rect" | "ellipse";

/** Strokes of the former mask brush, still present in saved designs. */
type OldStroke = { mode: "hide" | "reveal"; diameter: number; toLayer: TMat2D; points: { x: number; y: number }[] };

type MaskOptions = Partial<FabricObjectProps> & {
  kkBase?: MaskBase; kkInset?: number; kkMaskOps?: PaintOp[]; kkMaskOff?: boolean;
  kkDensity?: number; kkMaskFeather?: number; kkStrokes?: OldStroke[];
};

/**
 * Non-destructive layer mask, used as the layer's clip path: Fabric draws it into an isolated
 * alpha canvas, so painting on it never touches the artwork. Opaque = shown, unless `inverted`.
 */
export class LayerMask extends FabricObject {
  static type = "KkLayerMask";
  kkBase: MaskBase;
  kkInset: number;
  /** Strokes and filled selections, in layer units: "add" shows, "remove" hides (before inverting). */
  kkMaskOps: PaintOp[];
  /** Disabled masks keep their shape but hide nothing. */
  kkMaskOff: boolean;
  /** 0..1; below 1, hidden parts stay partly visible. */
  kkDensity: number;
  /** Softness of the whole mask, in layer units. */
  kkMaskFeather: number;

  /** The stroke being painted; everything below it is drawn once per output size and reused. */
  private live: PaintOp | undefined;
  private readonly settled = new Map<string, HTMLCanvasElement>();

  constructor({
    kkBase = "full", kkInset = 10, kkMaskOps, kkMaskOff = false, kkDensity = 1, kkMaskFeather = 0, kkStrokes = [], ...options
  }: MaskOptions = {}) {
    super({ originX: "center", originY: "center", strokeWidth: 0, ...options });
    this.kkBase = kkBase;
    this.kkInset = kkInset;
    this.kkMaskOps = kkMaskOps ?? kkStrokes.map(({ mode, diameter, toLayer, points }) => ({
      kind: "stroke", mode: mode === "hide" ? "remove" : "add", color: "#000000", diameter, hardness: 1, opacity: 1,
      // drawOps rounds corners slightly; a doubled point keeps them as sharp as the old brush drew them.
      toLayer, points: points.flatMap(({ x, y }, i) => (i && i < points.length - 1 ? [x, y, x, y] : [x, y])),
    }));
    this.kkMaskOff = kkMaskOff;
    this.kkDensity = kkDensity;
    this.kkMaskFeather = kkMaskFeather;
  }

  copy() {
    const { width, height, inverted, kkBase, kkInset, kkMaskOps, kkMaskOff, kkDensity, kkMaskFeather } = this;
    return new LayerMask({ width, height, inverted, kkBase, kkInset, kkMaskOps, kkMaskOff, kkDensity, kkMaskFeather });
  }

  /** Adds a stroke that the caller keeps extending until `endLive`. */
  startLive(op: PaintOp) {
    this.live = op;
    this.kkMaskOps = [...this.kkMaskOps, op];
  }

  /** Grows while a stroke is painted. */
  get liveLength() { return this.live?.kind === "stroke" ? this.live.points.length : 0; }

  /** Replaces the live stroke by its finished form. */
  endLive(op: PaintOp) {
    this.kkMaskOps = [...this.kkMaskOps.slice(0, -1), op];
    this.live = undefined;
    this.settled.clear();
  }

  override _render(ctx: CanvasRenderingContext2D) {
    if (!this.kkMaskOff) this.drawMask(ctx);
    // Fabric keeps pixels where a clip is opaque, or where it is empty when inverted.
    else if (!this.inverted) fillCanvas(ctx, "#000");
  }

  /** Draws the clip onto an isolated context in layer units, whether or not the mask is enabled. */
  drawMask(ctx: CanvasRenderingContext2D) {
    const { width, height } = ctx.canvas;
    const t = ctx.getTransform();
    const sigma = this.kkMaskFeather * Math.sqrt(Math.abs(t.a * t.d - t.b * t.c));
    if (sigma < 0.1) this.drawCoverage(ctx);
    else {
      // The margin keeps the blur from fading the mask at the canvas edges.
      const pad = Math.ceil(sigma * 3);
      const sharp = isolated(width + 2 * pad, height + 2 * pad);
      sharp.setTransform(t.a, t.b, t.c, t.d, t.e + pad, t.f + pad);
      this.drawCoverage(sharp);
      // The shadow of an image outside the canvas is its blurred alpha, in every browser.
      const away = width + 2 * pad;
      ctx.save();
      ctx.resetTransform();
      ctx.shadowColor = "#000";
      ctx.shadowBlur = sigma * 2;
      ctx.shadowOffsetX = away;
      ctx.drawImage(sharp.canvas, -pad - away, -pad);
      ctx.restore();
    }
    if (this.kkDensity < 1) {
      ctx.save();
      ctx.globalCompositeOperation = "destination-in";
      fillCanvas(ctx, `rgba(0,0,0,${this.kkDensity})`);
      ctx.globalCompositeOperation = "lighter";
      if (!this.inverted) fillCanvas(ctx, `rgba(0,0,0,${1 - this.kkDensity})`);
      ctx.restore();
    }
  }

  private drawCoverage(ctx: CanvasRenderingContext2D) {
    if (!this.live) {
      this.drawBase(ctx);
      drawOps(ctx, this.kkMaskOps);
      return;
    }
    const { width, height } = ctx.canvas;
    const t = ctx.getTransform();
    const key = [width, height, t.a, t.b, t.c, t.d, t.e, t.f].join();
    let below = this.settled.get(key);
    if (!below) {
      const layer = isolated(width, height);
      layer.setTransform(t);
      this.drawBase(layer);
      drawOps(layer, this.kkMaskOps.slice(0, -1));
      below = layer.canvas;
      this.settled.set(key, below);
    }
    ctx.save();
    ctx.resetTransform();
    ctx.drawImage(below, 0, 0);
    ctx.restore();
    drawOps(ctx, [this.live]);
  }

  private drawBase(ctx: CanvasRenderingContext2D) {
    // Not the layer's box: text and paint may grow, and glyphs can overhang it.
    if (this.kkBase === "full") return fillCanvas(ctx, "#000");
    if (this.kkBase === "empty") return;
    const factor = 0.5 - this.kkInset / 100;
    const x = this.width * factor;
    const y = this.height * factor;
    ctx.save();
    ctx.fillStyle = "#000";
    ctx.beginPath();
    if (this.kkBase === "rect") ctx.rect(-x, -y, x * 2, y * 2);
    else ctx.ellipse(0, 0, x, y, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function isolated(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d")!;
}

function fillCanvas(ctx: CanvasRenderingContext2D, color: string) {
  ctx.save();
  ctx.resetTransform();
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

/** A tint kept between frames: pointer moves redraw the overlay far more often than masks change. */
export interface TintBuffer { ctx: CanvasRenderingContext2D; key?: string; ops?: PaintOp[] }
export const tintBuffer = (): TintBuffer => ({ ctx: isolated(1, 1) });

/**
 * Tints what `mask` hides. The current transform of `ctx` must map layer units to its pixels;
 * `box` (centred, layer units) limits the tint.
 */
export function paintHidden(
  ctx: CanvasRenderingContext2D, mask: LayerMask, color: string, buffer: TintBuffer, box?: { width: number; height: number },
) {
  const { width, height } = ctx.canvas;
  const t = ctx.getTransform();
  const key = [
    width, height, t.a, t.b, t.c, t.d, t.e, t.f, color, box?.width, box?.height, mask.width, mask.height, mask.inverted,
    mask.kkBase, mask.kkInset, mask.kkDensity, mask.kkMaskFeather, mask.liveLength,
  ].join();
  const s = buffer.ctx;
  if (buffer.key !== key || buffer.ops !== mask.kkMaskOps) {
    buffer.key = key;
    buffer.ops = mask.kkMaskOps;
    // Also clears the canvas.
    s.canvas.width = width;
    s.canvas.height = height;
    s.setTransform(t);
    mask.drawMask(s);
    // Outside the clip normally, inside it when inverted.
    s.globalCompositeOperation = mask.inverted ? "source-in" : "source-out";
    if (box) {
      s.fillStyle = color;
      s.fillRect(-box.width / 2, -box.height / 2, box.width, box.height);
    } else fillCanvas(s, color);
  }
  ctx.save();
  ctx.resetTransform();
  ctx.drawImage(s.canvas, 0, 0);
  ctx.restore();
}

classRegistry.setClass(LayerMask);
