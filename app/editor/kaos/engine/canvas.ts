import { Canvas, FabricImage, Point, StaticCanvas, type FabricObject, type TPointerEvent } from "fabric";
import { Cloth } from "./shading";
import type { Area } from "./types";

/** Opacity of the parts outside the print area: on screen, but clearly not printed. */
const OUTSIDE_ALPHA = 0.35;
/** An image that exactly fills the area may be off by rounding. */
const EDGE_TOLERANCE = 0.5;

type ImageSource = ReturnType<FabricImage["getElement"]>;
const reductions = new WeakMap<FabricImage, { source: ImageSource; filters: string; halvings: number; canvas: HTMLCanvasElement }>();

/** The picture halved `halvings` times, which averages all its pixels; kept until it changes. */
function reduced(image: FabricImage, halvings: number) {
  const source = image.getElement();
  // Fabric redraws its filtered picture into the same canvas.
  const filters = JSON.stringify(image.filters);
  const last = reductions.get(image);
  if (last?.source === source && last.filters === filters && last.halvings === halvings) return last.canvas;
  let from: ImageSource = source;
  let { width, height } = source;
  for (let i = 0; i < halvings; i++) {
    const canvas = document.createElement("canvas");
    canvas.width = width = Math.max(1, Math.round(width / 2));
    canvas.height = height = Math.max(1, Math.round(height / 2));
    canvas.getContext("2d")!.drawImage(from, 0, 0, width, height);
    from = canvas;
  }
  const canvas = from as HTMLCanvasElement;
  reductions.set(image, { source, filters, halvings, canvas });
  return canvas;
}

// Print-size uploads are shown many times smaller. Browsers then skip most pixels, which turns
// fine patterns into moiré that the print does not have.
const renderImage = FabricImage.prototype._renderFill;
FabricImage.prototype._renderFill = function (ctx) {
  const { _element: element, _filterScalingX: x, _filterScalingY: y } = this;
  const { a, b, c, d } = ctx.getTransform();
  const halvings = Math.floor(Math.log2(Math.min(x / Math.hypot(a, b), y / Math.hypot(c, d))));
  if (!element || !Number.isFinite(halvings) || halvings < 1) {
    renderImage.call(this, ctx);
    return;
  }
  const small = reduced(this, halvings);
  this._element = small;
  this._filterScalingX = x * small.width / element.width;
  this._filterScalingY = y * small.height / element.height;
  renderImage.call(this, ctx);
  this._element = element;
  this._filterScalingX = x;
  this._filterScalingY = y;
};

export type PrintPosition = "inside" | "partial" | "outside";

/** Where a layer's box lies relative to the print area. */
export function printPosition(obj: FabricObject, area: Area): PrintPosition {
  // From the live matrix: Fabric's own corner cache is stale during a drag.
  const m = obj.calcTransformMatrix();
  const x = (obj.width + obj.strokeWidth) / 2;
  const y = (obj.height + obj.strokeWidth) / 2;
  const { x: cx, y: cy } = new Point(0, 0).transform(m);
  const rx = Math.abs(m[0]) * x + Math.abs(m[2]) * y;
  const ry = Math.abs(m[1]) * x + Math.abs(m[3]) * y;
  const { x: ax, y: ay, w, h } = area;
  if (cx + rx <= ax || cy + ry <= ay || cx - rx >= ax + w || cy - ry >= ay + h) return "outside";
  const t = EDGE_TOLERANCE;
  return cx - rx >= ax - t && cy - ry >= ay - t && cx + rx <= ax + w + t && cy + ry <= ay + h + t ? "inside" : "partial";
}

/** Draws the layers of one canvas: clipped to the print area, on cloth, optionally with the rest dimmed. */
class PrintRenderer {
  readonly cloth = new Cloth();
  private scratch: CanvasRenderingContext2D | null = null;

  /** `ctx` already carries the viewport transform, so the area is in scene coordinates. */
  render(ctx: CanvasRenderingContext2D, objects: FabricObject[], area: Area, photo: unknown, outside: boolean, cloth: boolean) {
    const visible = objects.filter((o) => o.visible);
    if (!visible.length) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(area.x, area.y, area.w, area.h);
    ctx.clip();
    for (const o of visible) o.render(ctx);
    ctx.restore();

    let art: CanvasRenderingContext2D | undefined;
    if (outside && visible.some((o) => o.shadow || printPosition(o, area) !== "inside")) {
      art = this.isolate(ctx, visible);
      ctx.save();
      ctx.beginPath();
      ctx.rect(-1e5, -1e5, 2e5, 2e5);
      ctx.rect(area.x, area.y, area.w, area.h);
      ctx.clip("evenodd");
      ctx.resetTransform();
      ctx.globalAlpha = OUTSIDE_ALPHA;
      ctx.drawImage(art.canvas, 0, 0);
      ctx.restore();
    }

    if (!cloth || !(photo instanceof FabricImage) || !this.cloth.prepare(photo, area)) return;
    const printed = visible.filter((o) => this.cloth.shades(o.globalCompositeOperation));
    if (!printed.length) return;
    if (!art || printed.length < visible.length) art = this.isolate(ctx, printed);
    // Only the artwork's own alpha carries the folds; the layers above are already blended
    // with the shirt, so every blend mode keeps working.
    this.cloth.shade(art, photo, area);
    ctx.save();
    ctx.beginPath();
    ctx.rect(area.x, area.y, area.w, area.h);
    ctx.clip();
    ctx.resetTransform();
    ctx.drawImage(art.canvas, 0, 0);
    ctx.restore();
  }

  /** The layers alone on a transparent canvas, in the same pixels as `target`. */
  private isolate(target: CanvasRenderingContext2D, objects: FabricObject[]) {
    const { width, height } = target.canvas;
    this.scratch ??= document.createElement("canvas").getContext("2d")!;
    const ctx = this.scratch;
    if (ctx.canvas.width !== width || ctx.canvas.height !== height) {
      ctx.canvas.width = width;
      ctx.canvas.height = height;
    }
    ctx.resetTransform();
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(target.getTransform());
    for (const o of objects) o.render(ctx);
    return ctx;
  }
}

export type OverlayFn = (ctx: CanvasRenderingContext2D) => void;

/** The interactive editor canvas: print-area clipping, dimmed outside parts, area outline, overlays. */
export class PrintCanvas extends Canvas {
  area: Area = { x: 0, y: 0, w: 0, h: 0 };
  outline: "stock" | "custom" = "stock";
  showHandles = true;
  /** Shows the end result only: no outline, handles, overlays or parts outside the area. */
  preview = false;
  /** The Hand tool or Space owns the pointer: a press must not touch the layer selection. */
  panning = false;
  /** Set while an overlay replaces the artwork (black-and-white mask view): the folds are skipped. */
  maskView = false;
  readonly renderer = new PrintRenderer();
  readonly overlays = new Set<OverlayFn>();
  private overlaysDrawn = false;

  _renderObjects(ctx: CanvasRenderingContext2D, objects: FabricObject[]) {
    this.renderer.render(ctx, objects, this.area, this.backgroundImage, !this.preview, !this.maskView);
    if (this.preview) return;
    // Print-area outline: chrome only, the export canvases never draw it. A solid tinted line,
    // because a dashed white one reads as a pixel selection (marching ants).
    const z = this.getZoom();
    const { x, y, w, h } = this.area;
    ctx.save();
    ctx.lineWidth = 1 / z;
    ctx.strokeStyle = this.outline === "custom" ? "rgba(11,98,68,0.9)" : "rgba(110,231,183,0.7)";
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  /** A layer is being moved, resized or rotated, or a rubber band is drawn. */
  get gesturing() { return !!this._currentTransform || !!this._groupSelector; }

  /** Ends that gesture without Fabric's "modified" event; true when it already changed the layers. */
  abortGesture() {
    const changed = !!this._currentTransform?.actionPerformed;
    this._currentTransform = null;
    this._groupSelector = null;
    this.renderTop();
    return changed;
  }

  _shouldClearSelection(e: TPointerEvent, target?: FabricObject): target is undefined {
    return !this.panning && super._shouldClearSelection(e, target);
  }

  drawControls(ctx: CanvasRenderingContext2D) {
    if (this.showHandles && !this.preview) super.drawControls(ctx);
  }

  /** Same as Fabric's serializer, realizing an active-selection transform on the object. */
  serialize(obj: FabricObject, props: string[] = []): Record<string, unknown> {
    return this._toObject(obj, "toObject", props);
  }

  renderAll() {
    super.renderAll();
    this.renderOverlays();
  }

  renderTopLayer(ctx: CanvasRenderingContext2D) {
    super.renderTopLayer(ctx);
    this.drawOverlays(ctx);
  }

  /** Redraws only the overlays (top canvas), without re-rendering the objects. */
  renderOverlays() {
    // `overlays` is unset while Fabric's constructor is still running.
    if (!this.overlays?.size && !this.overlaysDrawn) return;
    // The brush stroke in progress and the text cursor also live on the top canvas;
    // clearing it then would erase them.
    if (this._isCurrentlyDrawing || (this._activeObject as { isEditing?: boolean } | undefined)?.isEditing) return;
    this.renderTop();
  }

  private drawOverlays(ctx: CanvasRenderingContext2D) {
    this.overlaysDrawn = this.overlays.size > 0 && !this.preview;
    if (!this.overlaysDrawn) return;
    const v = this.viewportTransform;
    ctx.save();
    ctx.transform(v[0], v[1], v[2], v[3], v[4], v[5]);
    for (const draw of this.overlays) {
      ctx.save();
      try {
        draw(ctx);
      } catch (err) {
        console.error(err);
      }
      ctx.restore();
    }
    ctx.restore();
    this.contextTopDirty = true;
  }
}

/** Off-screen canvas for exports: same clipping, no chrome, viewport set by the caller. */
export class ExportCanvas extends StaticCanvas {
  area: Area = { x: 0, y: 0, w: 0, h: 0 };
  readonly renderer = new PrintRenderer();

  _renderObjects(ctx: CanvasRenderingContext2D, objects: FabricObject[]) {
    this.renderer.render(ctx, objects, this.area, this.backgroundImage, false, true);
  }
}
