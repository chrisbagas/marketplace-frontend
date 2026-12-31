import { Point } from "fabric";
import { DEFAULT_FONT_KEY, ensureFont } from "../../assets/fonts";
import type { DesignEditor } from "../../engine/editor";
import type { ToolDef } from "../../engine/feature";
import { bindToolPointer } from "../../engine/pointer";
import type { Pt } from "../../engine/region";
import { TypeIcon } from "../../ui/kit/icons";
import { KKText, TEXT_PRESETS, addText, editText } from "./model";
import { TextOptions } from "./TextPanels";

/** Pointer travel (screen px) that makes a press a dragged text box instead of a click. */
const DRAG_THRESHOLD = 8;
const PLACEHOLDER = { ...TEXT_PRESETS[0], label: "Teks baru" };

function textAt(editor: DesignEditor, p: Pt) {
  const point = new Point(p.x, p.y);
  return editor.objects().findLast((o): o is KKText => (
    o instanceof KKText && o.visible && !editor.isLocked(o) && o.containsPoint(point)
  ));
}

export const textTool: ToolDef = {
  id: "text", label: "Teks", icon: TypeIcon, shortcut: "T", order: 200, hideHandles: true,
  hint: "Klik kaos untuk menulis, seret untuk membuat kotak teks",
  Options: TextOptions,
  activate({ editor }) {
    void ensureFont(DEFAULT_FONT_KEY).catch(() => { /* Reported when a text is added. */ });
    let start: Pt | undefined;
    let box: { x: number; y: number; w: number; h: number } | undefined;
    const reset = () => {
      start = box = undefined;
      editor.canvas.renderOverlays();
    };
    // While a box is dragged, Esc and Ctrl+Z drop it and no other key reaches the editor.
    const onKey = (e: KeyboardEvent) => {
      if (!start) return;
      e.stopImmediatePropagation();
      if (e.key !== "Escape" && !((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z")) return;
      e.preventDefault();
      reset();
    };
    window.addEventListener("keydown", onKey, true);
    const offOverlay = editor.addOverlay((ctx) => {
      if (!box) return;
      ctx.lineWidth = 1 / editor.zoom;
      ctx.strokeStyle = "#0e7a52";
      ctx.fillStyle = "rgba(14,122,82,0.08)";
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeRect(box.x, box.y, box.w, box.h);
    });
    const unbind = bindToolPointer(editor, {
      cursor: "text",
      down(p) { start = p; },
      drag(p) {
        if (!start) return;
        const w = Math.abs(p.x - start.x);
        const h = Math.abs(p.y - start.y);
        if (!box && Math.max(w, h) * editor.zoom < DRAG_THRESHOLD) return;
        box = { x: Math.min(p.x, start.x), y: Math.min(p.y, start.y), w, h };
        editor.canvas.renderOverlays();
      },
      up(p, e) {
        if (!start) return;
        const drawn = box;
        reset();
        // A mostly vertical drag has no usable width: treat it as a click.
        if (drawn && drawn.w * editor.zoom >= DRAG_THRESHOLD) {
          addText(editor, PLACEHOLDER, { x: drawn.x, y: drawn.y, width: drawn.w });
          return;
        }
        const existing = textAt(editor, p);
        if (existing) editText(editor, existing, e);
        else addText(editor, PLACEHOLDER, p);
      },
      cancel: reset,
    });
    return () => {
      window.removeEventListener("keydown", onKey, true);
      unbind();
      offOverlay();
    };
  },
};
