import { useSyncExternalStore } from "react";
import type { DesignEditor } from "../../engine/editor";

/** Size in scene px; hardness and opacity in percent. */
export type BrushSettings = { size: number; hardness: number; opacity: number };
export type MaskMode = "hide" | "reveal";
export type PaintSettings = {
  fg: string;
  bg: string;
  brush: BrushSettings;
  eraser: BrushSettings;
  /** What the brush does on a mask. */
  brushMask: MaskMode;
  /** What the eraser does while a mask is edited: the opposite of the brush. */
  eraserMask: MaskMode;
};

// Cream shows on the black stock shirts.
export const DEFAULT_COLORS = { fg: "#fff6e3", bg: "#151515" };
export const MAX_SIZE = 400;

type Store = { value: PaintSettings; listeners: Set<() => void> };
const stores = new WeakMap<DesignEditor, Store>();

function storeOf(editor: DesignEditor) {
  let store = stores.get(editor);
  if (!store) {
    store = {
      value: {
        ...DEFAULT_COLORS,
        brush: { size: 12, hardness: 100, opacity: 100 },
        eraser: { size: 24, hardness: 100, opacity: 100 },
        brushMask: "hide", eraserMask: "reveal",
      },
      listeners: new Set(),
    };
    stores.set(editor, store);
  }
  return store;
}

export const paintSettings = (editor: DesignEditor): Readonly<PaintSettings> => storeOf(editor).value;

export function setPaintSettings(editor: DesignEditor, patch: Partial<PaintSettings>) {
  const store = storeOf(editor);
  store.value = { ...store.value, ...patch };
  for (const fn of store.listeners) fn();
  // The brush cursor shows size and hardness.
  editor.canvas.renderOverlays();
}

export function usePaintSettings(editor: DesignEditor) {
  const store = storeOf(editor);
  return useSyncExternalStore(
    (fn) => {
      store.listeners.add(fn);
      return () => { store.listeners.delete(fn); };
    },
    () => store.value,
    () => store.value,
  );
}

/** X: swap the colours, or hiding and revealing while a mask is painted. */
export function swapColors(editor: DesignEditor) {
  const { fg, bg, brushMask, eraserMask } = paintSettings(editor);
  const flip = (mode: MaskMode): MaskMode => (mode === "hide" ? "reveal" : "hide");
  setPaintSettings(editor, editor.paintTarget === "mask"
    ? { brushMask: flip(brushMask), eraserMask: flip(eraserMask) }
    : { fg: bg, bg: fg });
}
