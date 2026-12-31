import { Group, type FabricObject } from "fabric";

/**
 * Makes `obj` render straight from its source instead of through Fabric's cache, which is capped
 * at ~2 MP and would print a masked full-size layer at ~100 DPI. For throwaway export objects.
 */
export function renderUncached(obj: FabricObject) {
  obj.objectCaching = false;
  if (obj instanceof Group) obj.getObjects().forEach(renderUncached);
  // The live canvas composites these as one picture: clip, opacity and blend mode apply to the
  // finished layer, not to each child, fill and outline.
  const blended = obj.globalCompositeOperation && obj.globalCompositeOperation !== "source-over";
  if (obj.clipPath || obj instanceof Group || obj.opacity < 1 || blended) {
    obj.render = (ctx) => renderIsolated(obj, ctx);
  }
}

function renderIsolated(obj: FabricObject, ctx: CanvasRenderingContext2D) {
  if (obj.isNotVisible()) return;
  ctx.save();
  obj._setupCompositeOperation(ctx);
  obj._setOpacity(ctx);
  obj._setShadow(ctx);
  // Applied to the current transform: `ctx` may itself be a parent group's offscreen layer.
  obj.transform(ctx);
  const box = visibleBox(obj, ctx);
  if (box) {
    const local = ctx.getTransform();
    local.e -= box.x;
    local.f -= box.y;
    const layer = scratch(box);
    layer.setTransform(local);
    const clip = obj.clipPath;
    obj.clipPath = undefined;
    if (obj instanceof Group) obj._transformDone = true;
    obj.drawObject(layer, false, {});
    if (obj instanceof Group) obj._transformDone = false;
    obj.clipPath = clip;
    if (clip) {
      const mask = scratch(box);
      mask.setTransform(local);
      clip.transform(mask);
      clip.drawObject(mask, true, {});
      layer.resetTransform();
      layer.globalAlpha = 1;
      layer.globalCompositeOperation = clip.inverted ? "destination-out" : "destination-in";
      layer.drawImage(mask.canvas, 0, 0);
      free(mask);
    }
    ctx.resetTransform();
    ctx.drawImage(layer.canvas, box.x, box.y);
    free(layer);
  }
  ctx.restore();
  obj.dirty = false;
}

/** Whole output pixels covered by the layer; undefined when it lies outside the output. */
function visibleBox(obj: FabricObject, ctx: CanvasRenderingContext2D) {
  // The live cache's box: includes the room text needs for overhanging glyphs.
  const { width, height, zoomX, zoomY } = obj._getCacheCanvasDimensions();
  const w = width / zoomX / 2;
  const h = height / zoomY / 2;
  const { a, b, c, d, e, f } = ctx.getTransform();
  const rx = Math.abs(a) * w + Math.abs(c) * h;
  const ry = Math.abs(b) * w + Math.abs(d) * h;
  const x = Math.max(0, Math.floor(e - rx) - 1);
  const y = Math.max(0, Math.floor(f - ry) - 1);
  const right = Math.min(ctx.canvas.width, Math.ceil(e + rx) + 1);
  const bottom = Math.min(ctx.canvas.height, Math.ceil(f + ry) + 1);
  return right > x && bottom > y ? { x, y, w: right - x, h: bottom - y } : undefined;
}

function scratch({ w, h }: { w: number; h: number }) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas.getContext("2d")!;
}

/** Print-size canvases are tens of MB; do not leave them to the garbage collector. */
function free(ctx: CanvasRenderingContext2D) {
  ctx.canvas.width = ctx.canvas.height = 0;
}
