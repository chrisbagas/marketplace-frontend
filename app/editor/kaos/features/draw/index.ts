import type { EditorFeature } from "../../engine/feature";
import { Shapes, Sticker } from "../../ui/kit/icons";
import { fillRegion, foreground, layerViaCopy } from "./api";
import { brushTool, eraserTool, stepBrush } from "./brush";
import { bucketTool, eyedropperTool, trackPreviousTool } from "./fill";
import { DrawFooter } from "./footer";
import { ElementsLibrary, ShapesLibrary } from "./libraries";
import { vectorPaintSection } from "./paint";
import { DEFAULT_COLORS, setPaintSettings, swapColors } from "./settings";

export const drawFeature: EditorFeature = {
  id: "draw",
  customProperties: ["kkOps", "kkInk"],
  tools: [eyedropperTool, brushTool, eraserTool, bucketTool],
  libraries: [
    { id: "shapes", label: "Bentuk", icon: Shapes, order: 20, Component: ShapesLibrary },
    { id: "elements", label: "Elemen", icon: Sticker, order: 30, Component: ElementsLibrary },
  ],
  sections: [vectorPaintSection],
  LayerFooter: DrawFooter,
  install: trackPreviousTool,
  shortcuts: [
    { keys: "[", label: "Perkecil kuas", run: (e) => stepBrush(e, "size", -1) },
    { keys: "]", label: "Perbesar kuas", run: (e) => stepBrush(e, "size", 1) },
    { keys: "shift+[", label: "Tepi kuas lebih lembut", run: (e) => stepBrush(e, "hardness", -1) },
    { keys: "shift+]", label: "Tepi kuas lebih keras", run: (e) => stepBrush(e, "hardness", 1) },
    { keys: "x", label: "Tukar warna depan & belakang", run: swapColors },
    { keys: "d", label: "Warna bawaan", run: (e) => setPaintSettings(e, { ...DEFAULT_COLORS, brushMask: "hide", eraserMask: "reveal" }) },
    { keys: "alt+backspace", label: "Isi dengan warna depan", run: (e) => fillRegion(e, foreground(e)) },
    { keys: "mod+j", label: "Lapisan dari salinan (atau duplikat)", run: (e) => { if (!layerViaCopy(e) && !e.duplicate().length) return false; } },
    { keys: "mod+shift+j", label: "Lapisan dari potongan seleksi", run: (e) => {
      if (!layerViaCopy(e, true)) e.flash("Buat seleksi pada satu lapisan dulu untuk memotongnya.");
    } },
  ],
};
