import type { FabricObject } from "fabric";
import { meta } from "../../engine/editor";
import type { EditorFeature } from "../../engine/feature";
import { addAndEditMask, maskOf, removeMask, updateMask } from "./api";
import { MaskBadge } from "./badge";
import { MaskSection } from "./controls";
import { LayerMask } from "./LayerMask";
import { MaskFooter } from "./MaskFooter";
import { installMasks } from "./overlay";

const editableMask = (obj: FabricObject) => (meta(obj).kkLocked ? undefined : maskOf(obj));

/** Masks that hide nothing would only cost memory and time in a print-size render. */
function dropIdleMasks(layers: Record<string, unknown>[]) {
  for (const layer of layers) {
    const mask = layer.clipPath as (Partial<LayerMask> & { type?: string }) | undefined;
    if (mask?.type === LayerMask.type
      && (mask.kkMaskOff || (mask.kkBase === "full" && !mask.kkMaskOps?.length && !mask.inverted))) delete layer.clipPath;
    if (Array.isArray(layer.objects)) dropIdleMasks(layer.objects);
  }
}

export const maskFeature: EditorFeature = {
  id: "mask",
  customProperties: ["kkBase", "kkInset", "kkMaskOps", "kkMaskOff", "kkDensity", "kkMaskFeather"],
  LayerBadge: MaskBadge,
  LayerFooter: MaskFooter,
  install: installMasks,
  beforeExport: (_editor, json) => dropIdleMasks(json),
  sections: [{
    id: "mask", title: "Masker lapisan", order: 80, appliesTo: (objects) => objects.length === 1,
    Component: MaskSection,
  }],
  layerActions: [
    {
      id: "add-mask", label: "Tambah masker", order: 80,
      appliesTo: (obj) => !obj.clipPath && obj.visible && !meta(obj).kkLocked,
      run: (editor, obj) => addAndEditMask(editor, obj, { fromRegion: !!editor.region }),
    },
    {
      id: "disable-mask", label: "Nonaktifkan masker", order: 81,
      appliesTo: (obj) => editableMask(obj)?.kkMaskOff === false,
      run: (editor, obj) => updateMask(editor, obj, { kkMaskOff: true }),
    },
    {
      id: "enable-mask", label: "Aktifkan masker", order: 81,
      appliesTo: (obj) => editableMask(obj)?.kkMaskOff === true,
      run: (editor, obj) => updateMask(editor, obj, { kkMaskOff: false }),
    },
    {
      id: "invert-mask", label: "Balik masker", order: 82,
      appliesTo: (obj) => !!editableMask(obj),
      run: (editor, obj) => updateMask(editor, obj, { inverted: !maskOf(obj)?.inverted }),
    },
    {
      id: "remove-mask", label: "Hapus masker", order: 83,
      appliesTo: (obj) => !!editableMask(obj),
      run: removeMask,
    },
  ],
};
