import type { FabricObject } from "fabric";
import type { DesignEditor } from "../../engine/editor";

const TOLERANCE = 0.5;

export function insideArea(editor: DesignEditor, obj: FabricObject) {
  const { x, y, w, h } = editor.area;
  const r = obj.getBoundingRect();
  return r.left >= x - TOLERANCE && r.top >= y - TOLERANCE
    && r.left + r.width <= x + w + TOLERANCE && r.top + r.height <= y + h + TOLERANCE;
}

/** Shift that brings `size` at `at` within the area; content that does not fit starts at the area's edge. */
function shift(at: number, size: number, areaAt: number, areaSize: number) {
  if (at < areaAt || size > areaSize) return areaAt - at;
  return Math.min(0, areaAt + areaSize - at - size);
}

/** Moves the object the shortest way until its box lies within the print area. */
export function keepInArea(editor: DesignEditor, obj: FabricObject) {
  const { x, y, w, h } = editor.area;
  const r = obj.getBoundingRect();
  obj.set({ left: obj.left + shift(r.left, r.width, x, w), top: obj.top + shift(r.top, r.height, y, h) });
  obj.setCoords();
}

/** The "Pindahkan ke area cetak" action: also shrinks a layer that is larger than the area. */
export function moveToArea(editor: DesignEditor, obj: FabricObject) {
  if (editor.isLocked(obj)) {
    editor.flash("Lapisan terkunci tidak bisa dipindah. Buka kuncinya dulu.", "error");
    return;
  }
  const { w, h } = editor.area;
  const r = obj.getBoundingRect();
  const fit = Math.min(1, w / r.width, h / r.height);
  if (fit < 1) {
    const center = obj.getCenterPoint();
    obj.set({ scaleX: obj.scaleX * fit, scaleY: obj.scaleY * fit });
    obj.setPositionByOrigin(center, "center", "center");
    obj.setCoords();
  }
  keepInArea(editor, obj);
  editor.touch();
  editor.commit();
}
