import type { FabricObject } from "fabric";
import type { DesignEditor } from "../../engine/editor";
import { mapRegion, regionBounds, type Pt, type Region } from "../../engine/region";
import { opSpace, thinStroke, type FillOp, type StrokeOp } from "../../engine/strokes";
import { LayerMask, type MaskBase } from "./LayerMask";

export const maskOf = (obj: FabricObject | undefined) =>
  obj?.clipPath instanceof LayerMask ? obj.clipPath : undefined;

export function hasMask(obj: FabricObject) {
  return !!maskOf(obj);
}

/** The single visible, unlocked layer among `objects`, when it can carry a mask. */
export function maskable(editor: DesignEditor, objects: FabricObject[]): FabricObject | undefined {
  const obj = objects.length === 1 ? objects[0] : undefined;
  return obj?.visible && !editor.isLocked(obj) && (!obj.clipPath || hasMask(obj)) ? obj : undefined;
}

export function createMask(obj: FabricObject, base: MaskBase) {
  return new LayerMask({ width: obj.width + obj.strokeWidth, height: obj.height + obj.strokeWidth, kkBase: base });
}

/** Regions are stored in every history step and autosave: 1/100 px is enough. */
const rounded = (toOp: (p: Pt) => Pt) => (p: Pt) => {
  const { x, y } = toOp(p);
  return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
};

/** The inside of `region` as an op on the layer's mask; with `outside`, everything else. */
function regionFill(obj: FabricObject, region: Region, mode: FillOp["mode"], outside = false): FillOp | null {
  const space = opSpace(obj);
  if (!space) return null;
  let { paths } = region;
  if (outside) {
    // Even-odd: one more ring around everything swaps inside and outside. The margin leaves room
    // for layers that grow later.
    const own = obj.getBoundingRect(), r = regionBounds(region), margin = 2000 + 4 * region.feather;
    const x0 = Math.min(own.left, r.x) - margin, x1 = Math.max(own.left + own.width, r.x + r.w) + margin;
    const y0 = Math.min(own.top, r.y) - margin, y1 = Math.max(own.top + own.height, r.y + r.h) + margin;
    paths = [...paths, [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]];
  }
  return {
    kind: "fill", mode, color: "#000000", opacity: 1, toLayer: space.toLayer, region: mapRegion({ ...region, paths }, rounded(space.toOp)),
  };
}

/** How painting black or white maps to the stored coverage, which Fabric flips for inverted masks. */
const opMode = (mask: LayerMask, mode: "hide" | "reveal") => ((mode === "hide") === mask.inverted ? "add" : "remove");

/** Whether the selection reaches the layer's box at all. */
export function touches(obj: FabricObject, region: Region) {
  const a = obj.getBoundingRect(), b = regionBounds(region);
  return a.left < b.x + b.w && b.x < a.left + a.width && a.top < b.y + b.h && b.y < a.top + a.height;
}

type MaskOptions = { fromRegion?: boolean; hide?: boolean };

/**
 * Makes sure the layer has a mask; false when it cannot get one. Without `fromRegion` a new mask
 * shows the whole layer (or, with `hide`, nothing). With `fromRegion` only the selected area stays
 * visible (or, with `hide`, only that area disappears); an existing mask is narrowed further. One
 * history step.
 */
export function addMask(editor: DesignEditor, obj: FabricObject, opts: MaskOptions = {}): boolean {
  if (maskable(editor, [obj]) !== obj) return false;
  const region = opts.fromRegion ? editor.region : null;
  const old = maskOf(obj);
  if (region) {
    if (!touches(obj, region)) {
      editor.flash("Seleksi tidak mengenai isi lapisan ini.");
      return false;
    }
    const mask = old?.copy() ?? createMask(obj, opts.hide ? "full" : "empty");
    const op = old || opts.hide
      ? regionFill(obj, region, opMode(mask, "hide"), !opts.hide)
      : regionFill(obj, region, "add");
    if (!op) return false;
    mask.kkMaskOps = [...mask.kkMaskOps, op];
    mask.kkMaskOff = false;
    editor.update(obj, { clipPath: mask, kkMask: true }, { commit: true });
    editor.setRegion(null);
  } else if (!old) {
    editor.update(obj, { clipPath: createMask(obj, opts.hide ? "empty" : "full"), kkMask: true }, { commit: true });
  }
  return true;
}

/** `addMask`, then starts editing the mask. */
export function addAndEditMask(editor: DesignEditor, obj: FabricObject, opts?: MaskOptions) {
  if (addMask(editor, obj, opts)) targetMask(editor, obj);
}

/** Fills `region` (scene coordinates; null = everything) of the existing mask with black or white. */
export function fillMask(
  editor: DesignEditor, obj: FabricObject, region: Region | null, mode: "hide" | "reveal", { commit = true }: { commit?: boolean } = {},
) {
  const mask = maskOf(obj);
  if (!mask || maskable(editor, [obj]) !== obj) return;
  const coverage = opMode(mask, mode);
  if (!region) {
    updateMask(editor, obj, { kkBase: coverage === "add" ? "full" : "empty", kkMaskOps: [], kkMaskOff: false }, commit);
    return;
  }
  const op = regionFill(obj, region, coverage);
  if (op) updateMask(editor, obj, { kkMaskOps: [...mask.kkMaskOps, op], kkMaskOff: false }, commit);
}

/** Tools that work on a mask; picking any other one ends mask editing. */
export const MASK_TOOLS = new Set(["brush", "eraser", "bucket", "marquee-rect", "marquee-ellipse", "lasso", "lasso-poly", "wand"]);

/** Starts mask editing: selects the layer and points the brush and eraser at its mask. */
export function targetMask(editor: DesignEditor, obj: FabricObject) {
  const selected = editor.selected();
  if (selected.length !== 1 || selected[0] !== obj) editor.select([editor.idOf(obj)]);
  if (!MASK_TOOLS.has(editor.tool)) editor.setTool("brush");
  editor.setPaintTarget("mask");
}

export function removeMask(editor: DesignEditor, obj: FabricObject) {
  if (!hasMask(obj) || editor.isLocked(obj)) return;
  editor.update(obj, { clipPath: undefined, kkMask: undefined }, { commit: true });
  editor.setPaintTarget("layer");
}

/** Changes the mask's settings; `final` = false while a slider is dragged. */
export function updateMask(editor: DesignEditor, obj: FabricObject, props: Partial<LayerMask>, final = true) {
  const mask = maskOf(obj);
  if (!mask || editor.isLocked(obj)) return;
  Object.assign(mask, props);
  editor.update(obj, { dirty: true }, { commit: final });
}

/**
 * Keeps the mask on the same pixels after the layer's box changed. Layer coordinates start at the
 * box centre, so content that now sits (dx, dy) further from it takes its mask along.
 */
export function shiftMask(obj: FabricObject, dx: number, dy: number) {
  const mask = maskOf(obj);
  if (!mask) return;
  mask.width = obj.width + obj.strokeWidth;
  mask.height = obj.height + obj.strokeWidth;
  if (dx || dy) {
    mask.kkMaskOps = mask.kkMaskOps.map((op) => {
      const [a, b, c, d, e, f] = op.toLayer;
      return { ...op, toLayer: [a, b, c, d, e + dx, f + dy] };
    });
  }
  obj.set("dirty", true);
}

/**
 * Paints live on the existing mask ("hide" = black, "reveal" = white), clipped to the pixel
 * selection. `end(true)` records one history step, `end(false)` restores the mask.
 */
export function beginMaskStroke(
  editor: DesignEditor, obj: FabricObject,
  b: { mode: "hide" | "reveal"; diameter: number; hardness: number; opacity: number }, p: Pt,
): { move(p: Pt): void; end(commit: boolean): void } | null {
  const original = maskOf(obj);
  const space = original && maskable(editor, [obj]) === obj ? opSpace(obj) : null;
  if (!original || !space) return null;
  let last = space.toOp(p);
  const stroke: StrokeOp = {
    kind: "stroke", mode: opMode(original, b.mode), color: "#000000", diameter: b.diameter, hardness: b.hardness,
    opacity: b.opacity, toLayer: space.toLayer, points: [last.x, last.y],
  };
  if (editor.region) stroke.clip = mapRegion(editor.region, rounded(space.toOp));
  const mask = original.copy();
  // Painting on a switched-off mask would show nothing.
  mask.kkMaskOff = false;
  mask.startLive(stroke);
  obj.set({ clipPath: mask, dirty: true });
  editor.canvas.requestRenderAll();
  const step = Math.max(0.25, b.diameter / 40);
  let done = false;
  return {
    move(point) {
      if (done) return;
      const to = space.toOp(point);
      if (Math.hypot(to.x - last.x, to.y - last.y) < step) return;
      last = to;
      stroke.points.push(to.x, to.y);
      obj.set("dirty", true);
      editor.canvas.requestRenderAll();
    },
    end(commit) {
      if (done) return;
      done = true;
      mask.endLive(thinStroke(stroke));
      obj.set({ clipPath: commit ? mask : original, dirty: true });
      editor.touch();
      if (commit) editor.commit("Lukis masker");
    },
  };
}
