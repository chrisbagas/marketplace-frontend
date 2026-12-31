import { Textbox, type FabricObject } from "fabric";
import type { DesignEditor } from "../../engine/editor";
import { MASK_TOOLS, maskOf, shiftMask, targetMask } from "./api";
import { paintHidden, tintBuffer } from "./LayerMask";

export const HIDDEN_TINT = "rgba(255, 46, 46, 0.5)";

/** The targeted mask is shown alone, in black and white. */
export function isViewingMask(editor: DesignEditor) {
  return editor.canvas.maskView && editor.paintTarget === "mask";
}

export function viewMask(editor: DesignEditor, obj: FabricObject, on: boolean) {
  targetMask(editor, obj);
  editor.canvas.maskView = on;
  editor.touch();
}

/** How far Fabric's re-layout moved existing glyphs from the box centre. */
function textShift(text: Textbox, before: { width: number; height: number }) {
  const align = text.textAlign.includes("left") || text.textAlign === "justify" ? -1 : text.textAlign.includes("right") ? 1 : 0;
  return { dx: (align * (text.width - before.width)) / 2, dy: (before.height - text.height) / 2 };
}

/** Mask overlays, and masks that stay on their glyphs while text is typed or its box resized. */
export function installMasks(editor: DesignEditor) {
  const tint = tintBuffer();
  const removeOverlay = editor.addOverlay((ctx) => {
    if (editor.paintTarget !== "mask") return;
    const obj = editor.selected()[0];
    const mask = maskOf(obj);
    if (!mask) return;
    if (editor.canvas.maskView) {
      const { x, y, w, h } = editor.area;
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.fillStyle = "#fff";
      ctx.fillRect(x, y, w, h);
      ctx.transform(...obj.calcTransformMatrix());
      paintHidden(ctx, mask, "#000", tint);
    } else if (!mask.kkMaskOff) {
      ctx.transform(...obj.calcTransformMatrix());
      paintHidden(ctx, mask, HIDDEN_TINT, tint, { width: obj.width + obj.strokeWidth, height: obj.height + obj.strokeWidth });
    }
  });

  const endEditing = () => editor.setPaintTarget("layer");
  const offTool = editor.on("tool", () => { if (!MASK_TOOLS.has(editor.tool)) endEditing(); });
  const offSide = editor.on("side", endEditing);
  // Undo can take the mask away; one added later must not be targeted by itself.
  const offCommit = editor.on("commit", () => { if (editor.paintTarget !== "mask") endEditing(); });
  const offSelection = editor.on("selection", () => {
    // Coming back to a layer later targets the layer again, as in Photoshop. Undo re-creates the
    // selection too, but must not end mask painting.
    if (!editor.restoring && editor.paintTarget !== "mask") endEditing();
  });
  const offChange = editor.on("change", () => {
    if (!editor.canvas.maskView || editor.paintTarget === "mask") return;
    editor.canvas.maskView = false;
    editor.canvas.requestRenderAll();
  });

  const relayout = ({ target }: { target?: FabricObject }) => {
    const mask = maskOf(target);
    if (!mask || !(target instanceof Textbox)) return;
    const before = { width: mask.width - target.strokeWidth, height: mask.height - target.strokeWidth };
    if (before.width === target.width && before.height === target.height) return;
    const { dx, dy } = textShift(target, before);
    shiftMask(target, dx, dy);
  };
  const offs = [editor.canvas.on("text:changed", relayout), editor.canvas.on("object:resizing", relayout)];
  return () => {
    removeOverlay();
    offTool();
    offSide();
    offCommit();
    offSelection();
    offChange();
    offs.forEach((off) => off());
  };
}
