import { util, type FabricObject } from "fabric";
import { scrubAssets } from "../../engine/assets";
import { meta, type DesignEditor } from "../../engine/editor";

/**
 * Alt-drag duplicates, as in Photoshop: the dragged layers become the copies, and the originals
 * stay where they were. The drag and the copies are one history step.
 */
export function installAltDrag(editor: DesignEditor) {
  const { canvas } = editor;
  let pressed: { obj: FabricObject; json: Record<string, unknown> }[] | undefined;
  let release: (() => void) | undefined;

  async function leaveOriginals(items: NonNullable<typeof pressed>, dropped: Promise<void>) {
    const clones = await util.enlivenObjects<FabricObject>(items.map((i) => i.json));
    // The side was switched or the layers were replaced meanwhile.
    if (items.some(({ obj }) => editor.find(editor.idOf(obj)) !== obj)) return;
    clones.forEach((original, i) => {
      const { obj } = items[i];
      const { kkId, kkName } = meta(obj);
      // Without an id the editor sets it up as a new layer; then the two trade identities.
      meta(original).kkId = undefined;
      canvas.insertAt(canvas.getObjects().indexOf(obj), original);
      meta(obj).kkId = meta(original).kkId;
      meta(obj).kkName = editor.copyName(kkName);
      meta(original).kkId = kkId;
    });
    editor.touch();
    await dropped;
  }

  const offs = [
    canvas.on("mouse:down", ({ e }) => {
      const drag = canvas._currentTransform?.action === "drag";
      if (!e.altKey || !drag || editor.isEditingText()) return;
      pressed = editor.selected().filter((o) => !editor.isLocked(o))
        .map((obj) => ({ obj, json: scrubAssets(canvas.serialize(obj)) }));
    }),
    canvas.on("object:moving", () => {
      if (!pressed?.length) return;
      const items = pressed;
      pressed = undefined;
      const { promise, resolve } = Promise.withResolvers<void>();
      release = resolve;
      void editor.batch(() => leaveOriginals(items, promise)).catch((err) => console.error(err));
    }),
    canvas.on("mouse:up", () => {
      pressed = undefined;
      release?.();
      release = undefined;
    }),
  ];
  return () => {
    release?.();
    offs.forEach((off) => off());
  };
}
