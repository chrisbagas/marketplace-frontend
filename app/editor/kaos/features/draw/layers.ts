import { type FabricObject } from "fabric";
import { meta, type DesignEditor } from "../../engine/editor";
import { mapRegion, type Pt, type Region } from "../../engine/region";
import { opSpace, type FillOp } from "../../engine/strokes";
import { createMask, hasMask, maskable } from "../mask/api";
import type { MaskBase } from "../mask/LayerMask";
import { PaintLayer } from "./PaintLayer";
import { paintSettings, type MaskMode } from "./settings";

const LAYER_NAME = "Lapisan lukis";

/** Adds an empty paint layer above the selection and selects it. The caller commits. */
export function createPaintLayer(editor: DesignEditor) {
  const { x, y, w, h } = editor.area;
  const layer = new PaintLayer({ left: x + w / 2, top: y + h / 2, width: w, height: h });
  const objects = editor.objects();
  const taken = objects.map((o) => Number(meta(o).kkName?.match(/^Lapisan lukis (\d+)$/)?.[1] ?? 0));
  Object.assign(meta(layer), { kkKind: "drawing", kkName: `${LAYER_NAME} ${Math.max(0, ...taken) + 1}` });
  const above = Math.max(-1, ...editor.selected().map((o) => objects.indexOf(o)));
  editor.canvas.insertAt(above < 0 ? objects.length : above + 1, layer);
  editor.select([editor.idOf(layer)]);
  return layer;
}

/** `toLayer` for ops on a paint layer, whose ink space is offset from the object's centre. */
export function inkSpace(layer: PaintLayer) {
  const space = opSpace(layer);
  if (!space) return null;
  const [a, b, c, d] = space.toLayer;
  const { x, y } = layer.kkInk;
  return { toLayer: [a, b, c, d, x, y] as FillOp["toLayer"], toOp: space.toOp };
}

/** Moves a scene region into op space, rounded for storage. */
export function regionInOps(region: Region, toOp: (p: Pt) => Pt) {
  return mapRegion(region, (p) => {
    const { x, y } = toOp(p);
    return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
  });
}

export function fillLayer(layer: PaintLayer, region: Region, mode: FillOp["mode"], color = "#000000") {
  const space = inkSpace(layer);
  if (!space) return;
  layer.append({ kind: "fill", mode, color, opacity: 1, toLayer: space.toLayer, region: regionInOps(region, space.toOp) });
}

/** Gives the layer a mask to hide parts with, without starting mask editing. The caller commits. */
export function ensureMask(editor: DesignEditor, obj: FabricObject, base: MaskBase = "full") {
  if (!hasMask(obj)) editor.update(obj, { clipPath: createMask(obj, base), kkMask: true });
}

/** The region's outside, as far as any layer reaches. */
export function outsideOf(region: Region): Region {
  const FAR = 1e4;
  return { ...region, paths: [...region.paths, [{ x: -FAR, y: -FAR }, { x: FAR, y: -FAR }, { x: FAR, y: FAR }, { x: -FAR, y: FAR }]] };
}

export type PaintTarget =
  | { kind: "layer"; obj: PaintLayer }
  | { kind: "mask"; obj: FabricObject; mode: MaskMode; /** The eraser hides through the mask instead of deleting. */ viaEraser: boolean }
  | { kind: "new" }
  | { kind: "none"; reason: string; locked?: boolean };

/** What the brush or eraser would change now. */
export function paintTargetOf(editor: DesignEditor, tool: "brush" | "eraser"): PaintTarget {
  const objects = editor.selected();
  const obj = objects.length === 1 ? objects[0] : undefined;
  const settings = paintSettings(editor);
  const onMask = editor.paintTarget === "mask";
  if (obj && editor.isLocked(obj) && (onMask || tool === "eraser" || obj instanceof PaintLayer)) {
    return { kind: "none", reason: `“${meta(obj).kkName}” terkunci. Buka kuncinya dulu.`, locked: true };
  }
  if (obj && onMask) return { kind: "mask", obj, mode: tool === "brush" ? settings.brushMask : settings.eraserMask, viaEraser: false };
  if (obj instanceof PaintLayer) return { kind: "layer", obj };
  if (tool === "brush") return { kind: "new" };
  if (!obj) return { kind: "none", reason: "Gosok bagian desain untuk menghapus" };
  if (!maskable(editor, [obj])) return { kind: "none", reason: "Lapisan ini tidak bisa dihapus dengan penghapus." };
  return { kind: "mask", obj, mode: "hide", viaEraser: true };
}
