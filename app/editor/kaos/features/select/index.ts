import type { DesignEditor } from "../../engine/editor";
import type { EditorFeature, Shortcut, ToolDef } from "../../engine/feature";
import { CircleDashed, Lasso, LassoSelect, SquareDashed, WandSparkles } from "../../ui/kit/icons";
import { deleteRegionFromLayer } from "../draw/api";
import { installAnts } from "./ants";
import { invertRegion, rectRing } from "./api";
import { SelectOptions } from "./SelectOptions";
import { getSettings } from "./settings";
import { activateLasso, activateMarquee, activatePolygon, activateWand, moveRegion } from "./tools";

const shared = { hideHandles: true, Options: SelectOptions } as const;

const tools: ToolDef[] = [
  { id: "marquee-rect", label: "Seleksi kotak", icon: SquareDashed, shortcut: "M", group: "marquee", order: 2, activate: activateMarquee(false), ...shared },
  { id: "marquee-ellipse", label: "Seleksi elips", icon: CircleDashed, shortcut: "M", group: "marquee", order: 3, activate: activateMarquee(true), ...shared },
  { id: "lasso", label: "Laso", icon: Lasso, shortcut: "L", group: "lasso", order: 4, activate: activateLasso, ...shared },
  { id: "lasso-poly", label: "Laso poligon", icon: LassoSelect, shortcut: "L", group: "lasso", order: 5, activate: activatePolygon, ...shared },
  { id: "wand", label: "Tongkat ajaib", icon: WandSparkles, shortcut: "W", group: "wand", order: 6, activate: activateWand, ...shared },
];

const usesSelectionTool = (editor: DesignEditor) => tools.some((t) => t.id === editor.tool);

/** Editors whose selection was made or changed after the last history step. */
const newest = new WeakSet<DesignEditor>();

/** Selections are not in the history, so undo releases one before it changes the artwork under it. */
export function undoRegion(editor: DesignEditor) {
  // With steps to redo, the last thing done was an undo: only the selection is left on top.
  if (!editor.region || !(newest.has(editor) || editor.getState().canRedo)) return false;
  editor.setRegion(null);
}

function trackNewest(editor: DesignEditor) {
  const offs = [
    editor.on("region", () => { newest.add(editor); }),
    editor.on("commit", () => { newest.delete(editor); }),
  ];
  return () => offs.forEach((off) => off());
}

const nudge = (keys: string, label: string, dx: number, dy: number): Shortcut => ({
  keys, label,
  run: (editor) => {
    if (!editor.region || !usesSelectionTool(editor)) return false;
    moveRegion(editor, editor.region, dx, dy);
  },
});
const NUDGE = "Geser garis seleksi 1 px (dengan alat seleksi)";
const NUDGE_FAR = "Geser garis seleksi 10 px (dengan alat seleksi)";

/**
 * Delete with a pixel selection removes its contents and releases it. The layer itself is only
 * deleted when nothing is selected in it, so holding the key down must not go on to the layer.
 */
function clearRegion(editor: DesignEditor, e: KeyboardEvent) {
  if (!editor.region) return e.repeat ? undefined : false;
  if (deleteRegionFromLayer(editor)) editor.setRegion(null);
}

function release(editor: DesignEditor) {
  if (!editor.region) return false;
  editor.setRegion(null);
}

/** With the Move tool, a click beside every layer releases the selection too. */
function installRelease(editor: DesignEditor) {
  return editor.canvas.on("mouse:down", ({ target }) => {
    if (!target && editor.tool === "select" && !editor.panning) editor.setRegion(null);
  });
}

export const selectFeature: EditorFeature = {
  id: "region",
  tools,
  install(editor) {
    const cleanups = [installAnts(editor), installRelease(editor), trackNewest(editor)];
    return () => cleanups.forEach((cleanup) => cleanup());
  },
  shortcuts: [
    { keys: "mod+z", label: "Urungkan", run: undoRegion },
    { keys: "mod+d", label: "Lepas seleksi (saat ada seleksi)", run: release },
    { keys: "mod+shift+i", label: "Balik seleksi", run: (e) => { if (!e.region) return false; invertRegion(e); } },
    {
      keys: "mod+a", label: "Seleksi seluruh area cetak (dengan alat seleksi)",
      run: (e) => {
        if (!usesSelectionTool(e)) return false;
        e.setRegion({ paths: [rectRing(e.area)], feather: getSettings().feather });
      },
    },
    { keys: "delete", label: "Hapus isi seleksi (saat ada seleksi)", run: clearRegion },
    { keys: "backspace", label: "Hapus isi seleksi (saat ada seleksi)", run: clearRegion },
    nudge("arrowleft", NUDGE, -1, 0),
    nudge("arrowright", NUDGE, 1, 0),
    nudge("arrowup", NUDGE, 0, -1),
    nudge("arrowdown", NUDGE, 0, 1),
    nudge("shift+arrowleft", NUDGE_FAR, -10, 0),
    nudge("shift+arrowright", NUDGE_FAR, 10, 0),
    nudge("shift+arrowup", NUDGE_FAR, 0, -10),
    nudge("shift+arrowdown", NUDGE_FAR, 0, 10),
  ],
};
