import { meta } from "../../engine/editor";
import type { EditorFeature } from "../../engine/feature";
import { TypeIcon } from "../../ui/kit/icons";
import { insideArea, keepInArea } from "../core/placement";
import { KKText, loadExportFonts, newTexts, refreshTextSubset, textLayerName } from "./model";
import { TextLibrary, Typography } from "./TextPanels";
import { textTool } from "./tool";

/** Moving the focus here is working on the text, not leaving it. */
const TEXT_PANELS = '[aria-label="Properti"], [aria-label="Lapisan"]';

export const textFeature: EditorFeature = {
  id: "text",
  customProperties: ["kkFont", "kkAutoWidth"],
  tools: [textTool],
  libraries: [{ id: "text", label: "Teks", icon: TypeIcon, order: 10, Component: TextLibrary }],
  sections: [{
    id: "typography", title: "Tipografi", order: 10,
    appliesTo: (objects) => objects.length === 1 && objects[0] instanceof KKText,
    Component: Typography,
  }],
  install(editor) {
    const { canvas } = editor;
    let session: { text: KKText; before: string; inside: boolean; typed: boolean; keep: boolean } | undefined;
    const offs = [
      canvas.on("text:editing:entered", ({ target }) => {
        if (!(target instanceof KKText)) return;
        const current = { text: target, before: target.text, inside: insideArea(editor, target), typed: false, keep: false };
        session = current;
        // Fabric owns the textarea and removes it on exit.
        const field = target.hiddenTextarea;
        // Finish editing when a control outside the canvas takes focus, but not when the user
        // only switches to another window (the field then stays the active element).
        field?.addEventListener("blur", (e) => {
          if (!target.isEditing || document.activeElement === field) return;
          const next = e.relatedTarget as Element | null;
          current.keep = !next || !!next.closest(TEXT_PANELS);
          target.exitEditing();
        });
        // Once the browser has no typing left to undo, Ctrl+Z takes back the new text itself.
        field?.addEventListener("keydown", (e) => {
          if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== "z" || !newTexts.has(target)) return;
          const { text } = target;
          setTimeout(() => {
            if (!target.isEditing || target.text !== text) return;
            // Left empty, it is removed below.
            current.typed = true;
            target.set("text", "");
            target.exitEditing();
          });
        });
      }),
      canvas.on("text:changed", ({ target }) => {
        if (!(target instanceof KKText)) return;
        refreshTextSubset(editor, target);
        if (session?.text === target) session.typed = true;
        // A growing text must not type itself out of the print area, where it is clipped.
        if (session?.text === target && session.inside) keepInArea(editor, target);
      }),
      // Runs before the engine's commit, so typing and what follows here are one history step.
      canvas.on("text:editing:exited", ({ target }) => {
        if (!(target instanceof KKText)) return;
        const { before, typed, keep } = session?.text === target ? session : { before: target.text, typed: true, keep: true };
        session = undefined;
        // A placeholder nobody touched must not end up on the shirt.
        if (newTexts.delete(target) && !typed && !keep) {
          canvas.remove(target);
          return;
        }
        if (target.text.trim() && meta(target).kkName === textLayerName(before)) meta(target).kkName = textLayerName(target.text);
      }),
      // Fired last when editing ends with a changed text: text left empty would be an invisible layer.
      canvas.on("object:modified", ({ target }) => {
        if (target instanceof KKText && !target.isEditing && !target.text.trim()) canvas.remove(target);
      }),
      editor.on("commit", () => { if (session) newTexts.delete(session.text); }),
    ];
    // Pressing on the canvas while typing moves the caret or ends editing (Fabric does both); the
    // browser must not blur the textarea first.
    const keepFocus = (e: MouseEvent) => { if (editor.isEditingText()) e.preventDefault(); };
    canvas.upperCanvasEl.addEventListener("mousedown", keepFocus, true);
    return () => {
      canvas.upperCanvasEl.removeEventListener("mousedown", keepFocus, true);
      offs.forEach((off) => off());
    };
  },
  beforeExport: (_editor, json) => loadExportFonts(json),
};
