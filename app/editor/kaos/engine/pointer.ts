import type { DesignEditor } from "./editor";
import type { Pt } from "./region";

export interface ToolPointerHandlers {
  cursor: string;
  /** Primary button/finger pressed, in scene coordinates. Return false to ignore the press. */
  down?(p: Pt, e: PointerEvent): boolean | void;
  /** Pointer moved while pressed. */
  drag?(p: Pt, e: PointerEvent): void;
  up?(p: Pt, e: PointerEvent): void;
  /** The press was interrupted (Escape, Ctrl+Z, second finger, side switch, tool change): roll back. */
  cancel?(): void;
  /** Pointer moved without being pressed; undefined when it leaves the canvas. */
  hover?(p: Pt | undefined, e?: PointerEvent): void;
  doubleClick?(p: Pt, e: MouseEvent): void;
}

/**
 * Gives a tool exclusive use of the canvas pointer: Fabric neither selects nor drags layers,
 * while Space-drag panning, wheel zoom and two-finger gestures keep working. While pressed,
 * Escape and Ctrl+Z only cancel the press. Call from `activate` and return the cleanup.
 */
export function bindToolPointer(editor: DesignEditor, h: ToolPointerHandlers) {
  const canvas = editor.canvas;
  const surface = canvas.upperCanvasEl;
  let pressed: number | undefined;
  canvas.selection = false;
  canvas.skipTargetFind = true;
  canvas.defaultCursor = h.cursor;
  canvas.setCursor(h.cursor);

  const scene = (e: MouseEvent) => {
    const { x, y } = canvas.getScenePoint(e);
    return { x, y };
  };
  function release() {
    const id = pressed;
    pressed = undefined;
    if (id !== undefined && surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
  }
  function cancel() {
    if (pressed === undefined) return;
    release();
    h.cancel?.();
  }
  function down(e: PointerEvent) {
    if (editor.panning) return;
    if (!e.isPrimary) { cancel(); return; }
    if (e.button !== 0) return;
    // Also suppresses the compatibility mouse events Fabric listens to.
    e.preventDefault();
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused !== document.body) focused.blur();
    if (h.down?.(scene(e), e) === false) return;
    pressed = e.pointerId;
    surface.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (editor.panning) return;
    if (pressed === e.pointerId) {
      // Fast strokes: browsers merge moves into one event per frame.
      const events = e.getCoalescedEvents?.() ?? [];
      if (events.length) for (const c of events) h.drag?.(scene(c), e);
      else h.drag?.(scene(e), e);
    } else if (pressed === undefined && e.isPrimary) h.hover?.(scene(e), e);
  }
  function up(e: PointerEvent) {
    if (pressed !== e.pointerId) return;
    release();
    h.up?.(scene(e), e);
  }
  const lost = (e: PointerEvent) => { if (pressed === e.pointerId) cancel(); };
  const leave = () => { if (pressed === undefined) h.hover?.(undefined); };
  const key = (e: KeyboardEvent) => {
    if (pressed === undefined) return;
    const undo = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z";
    if (e.key === "Escape" || undo) cancel();
    else if (e.key !== "Delete" && e.key !== "Backspace") return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const double = (e: MouseEvent) => { if (!editor.panning) h.doubleClick?.(scene(e), e); };
  // Fabric also listens for touchstart. The engine's two-finger gesture runs earlier, on the
  // wrapper's capture phase, so only single-finger touches get here.
  const touch = (e: TouchEvent) => { if (!editor.panning) e.stopImmediatePropagation(); };

  const offSide = editor.on("side", cancel);
  surface.addEventListener("pointerdown", down);
  surface.addEventListener("pointermove", move);
  surface.addEventListener("pointerup", up);
  surface.addEventListener("pointercancel", lost);
  surface.addEventListener("lostpointercapture", lost);
  surface.addEventListener("pointerleave", leave);
  surface.addEventListener("dblclick", double);
  surface.addEventListener("touchstart", touch, true);
  window.addEventListener("keydown", key, true);
  return () => {
    cancel();
    offSide();
    surface.removeEventListener("pointerdown", down);
    surface.removeEventListener("pointermove", move);
    surface.removeEventListener("pointerup", up);
    surface.removeEventListener("pointercancel", lost);
    surface.removeEventListener("lostpointercapture", lost);
    surface.removeEventListener("pointerleave", leave);
    surface.removeEventListener("dblclick", double);
    surface.removeEventListener("touchstart", touch, true);
    window.removeEventListener("keydown", key, true);
  };
}
