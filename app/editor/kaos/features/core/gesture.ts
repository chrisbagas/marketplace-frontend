import type { DesignEditor } from "../../engine/editor";
import type { Region } from "../../engine/region";

const MODIFIERS = new Set(["Shift", "Alt", "Control", "Meta"]);

/**
 * While the Move tool drags (move, resize, rotate, Alt-drag, rubber band), the keyboard belongs to
 * that drag: Esc and Ctrl+Z take it back, other shortcuts wait until it is over.
 */
export function installGestureKeys(editor: DesignEditor) {
  const { canvas } = editor;
  let before: { selection: string[]; region: Region | null } | undefined;
  const off = canvas.on("mouse:down:before", () => {
    before = { selection: editor.selected().map((o) => editor.idOf(o)), region: editor.region };
  });
  const onKey = (e: KeyboardEvent) => {
    if (!before || !canvas.gesturing || editor.isEditingText() || MODIFIERS.has(e.key)) return;
    e.stopImmediatePropagation();
    if (e.key !== "Escape" && !((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z")) return;
    e.preventDefault();
    if (canvas.abortGesture()) void editor.revert(before.selection);
    else editor.select(before.selection);
    editor.setRegion(before.region);
  };
  window.addEventListener("keydown", onKey, true);
  return () => {
    off();
    window.removeEventListener("keydown", onKey, true);
  };
}
