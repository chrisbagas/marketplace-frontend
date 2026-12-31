import type { DesignEditor } from "../../engine/editor";
import type { EditorFeature, Shortcut } from "../../engine/feature";
import { Hand, MousePointer2, Shirt, Upload } from "../../ui/kit/icons";
import { installAltDrag } from "./altDrag";
import { BackgroundLibrary } from "./BackgroundLibrary";
import { DocumentSection } from "./DocumentSection";
import { installGestureKeys } from "./gesture";
import { UploadLibrary } from "./UploadLibrary";

const ZOOM_STEP = 1.25;

const nudge = (keys: string, label: string, dx: number, dy: number): Shortcut => ({
  keys, label,
  run: (editor) => {
    if (!editor.selected().length) return false;
    editor.nudge(dx, dy);
  },
});

// With a pixel selection, the select feature's Delete comes first.
// The engine skips locked layers and explains why in a toast.
function removeSelected(e: DesignEditor) {
  if (!e.selected().length) return false;
  if (e.paintTarget === "mask") e.flash("Tekan Selesai dulu untuk menghapus lapisan.");
  else e.remove();
}

/** Esc leaves exactly one thing, the innermost first. Drags, fields, menus and typing handle it before this. */
function stepOut(e: DesignEditor, event: KeyboardEvent) {
  if (event.repeat) return;
  if (e.previewMode) e.setPreviewMode(false);
  else if (e.region) e.setRegion(null);
  else if (e.paintTarget === "mask") e.setPaintTarget("layer");
  else if (e.panel) e.setPanel(null);
  else if (e.tool !== "select") e.setTool("select");
  else if (e.selected().length) e.select([]);
  else return false;
}

/** With one of these tools, Ctrl+A selects the whole print area instead of all layers. */
const SELECTION_TOOLS = new Set(["marquee-rect", "marquee-ellipse", "lasso", "lasso-poly", "wand"]);

const shortcuts: Shortcut[] = [
  { keys: "mod+z", label: "Urungkan", run: (e) => void e.undo() },
  { keys: "mod+shift+z", label: "Ulangi", run: (e) => void e.redo() },
  { keys: "mod+y", label: "Ulangi", run: (e) => void e.redo() },
  { keys: "delete", label: "Hapus lapisan terpilih", run: removeSelected },
  { keys: "backspace", label: "Hapus lapisan terpilih", run: removeSelected },
  // Copy, cut and paste run through the native clipboard events (see DesignEditor), so an
  // image copied from another app can be pasted too. Returning false keeps those events.
  { keys: "mod+c", label: "Salin", run: () => false },
  { keys: "mod+x", label: "Potong", run: () => false },
  { keys: "mod+v", label: "Tempel", run: () => false },
  { keys: "mod+d", label: "Duplikat lapisan", run: (e) => { if (!e.duplicate().length) return false; } },
  { keys: "mod+a", label: "Pilih semua lapisan", run: (e) => (SELECTION_TOOLS.has(e.tool) ? false : e.selectAll()) },
  { keys: "escape", label: "Mundur satu langkah", run: stepOut },
  nudge("arrowleft", "Geser 1 px", -1, 0),
  nudge("arrowright", "Geser 1 px", 1, 0),
  nudge("arrowup", "Geser 1 px", 0, -1),
  nudge("arrowdown", "Geser 1 px", 0, 1),
  nudge("shift+arrowleft", "Geser 10 px", -10, 0),
  nudge("shift+arrowright", "Geser 10 px", 10, 0),
  nudge("shift+arrowup", "Geser 10 px", 0, -10),
  nudge("shift+arrowdown", "Geser 10 px", 0, 10),
  { keys: "mod+]", label: "Naikkan satu tingkat", run: (e) => e.bringForward() },
  { keys: "mod+[", label: "Turunkan satu tingkat", run: (e) => e.sendBackward() },
  { keys: "mod+shift+]", label: "Paling atas", run: (e) => e.bringToFront() },
  { keys: "mod+shift+[", label: "Paling bawah", run: (e) => e.sendToBack() },
  { keys: "mod+g", label: "Kelompokkan", run: (e) => { if (!e.group()) return false; } },
  { keys: "mod+shift+g", label: "Pisahkan grup", run: (e) => { if (!e.ungroup().length) return false; } },
  { keys: "mod+0", label: "Paskan layar", run: (e) => e.zoomToFit() },
  { keys: "mod+=", label: "Perbesar", run: (e) => e.setZoom(e.zoom * ZOOM_STEP) },
  { keys: "mod++", label: "Perbesar", run: (e) => e.setZoom(e.zoom * ZOOM_STEP) },
  { keys: "mod+-", label: "Perkecil", run: (e) => e.setZoom(e.zoom / ZOOM_STEP) },
];

export const coreFeature: EditorFeature = {
  id: "core",
  tools: [
    {
      id: "select", label: "Pilih", icon: MousePointer2, shortcut: "V", order: 0,
      hint: "Pilih, pindahkan, dan ubah ukuran lapisan", activate: () => {},
    },
    {
      id: "hand", label: "Tangan", icon: Hand, shortcut: "H", order: 900, hint: "Geser tampilan kanvas",
      activate: ({ editor }) => editor.startPanning(),
    },
  ],
  libraries: [
    { id: "upload", label: "Unggah", icon: Upload, order: 0, Component: UploadLibrary },
    { id: "background", label: "Latar", icon: Shirt, order: 900, Component: BackgroundLibrary },
  ],
  sections: [
    { id: "document", title: "Dokumen", order: 0, appliesTo: (objects) => objects.length === 0, Component: DocumentSection },
  ],
  shortcuts,
  install(editor) {
    const offAltDrag = installAltDrag(editor);
    const offGestureKeys = installGestureKeys(editor);
    return () => {
      offAltDrag();
      offGestureKeys();
    };
  },
};
