import { FabricImage, Group, Line, Path, util, type FabricObject } from "fabric";
import { scrubAssets } from "../../engine/assets";
import { meta, type DesignEditor } from "../../engine/editor";
import type { Pt } from "../../engine/region";
import { fillMask, hasMask, maskable, touches } from "../mask/api";
import { combineRegions, isBackdrop, rectRing, wandRegion } from "../select/api";
import { createPaintLayer, ensureMask, fillLayer, outsideOf } from "./layers";
import { updatePaint } from "./paint";
import { PaintLayer } from "./PaintLayer";
import { hitLayer, inPrintArea } from "./sample";
import { paintSettings, setPaintSettings } from "./settings";

export const foreground = (editor: DesignEditor) => paintSettings(editor).fg;
export const setForeground = (editor: DesignEditor, color: string) => setPaintSettings(editor, { fg: color });

/** The filled edge goes this far (scene px) under the line that bounds it, so no gap shows in print. */
const FILL_SPREAD = 0.3;

function refuseLocked(editor: DesignEditor, obj: FabricObject) {
  if (!editor.isLocked(obj)) return false;
  editor.flash(`“${meta(obj).kkName}” terkunci. Buka kuncinya dulu.`, "error");
  return true;
}

function single(editor: DesignEditor) {
  const objects = editor.selected();
  return objects.length === 1 ? objects[0] : undefined;
}

export function newPaintLayer(editor: DesignEditor): string {
  const layer = createPaintLayer(editor);
  editor.commit("Lapisan lukis baru");
  return editor.idOf(layer);
}

/**
 * Delete with a pixel selection: erases paint, and hides that part of any other layer. False (with
 * a message) when nothing was removed and the selection should stay.
 */
export function deleteRegionFromLayer(editor: DesignEditor): boolean {
  const { region } = editor;
  const obj = single(editor);
  if (!region) return false;
  if (!obj) {
    if (!editor.objects().length) return true;
    editor.flash("Pilih satu lapisan dulu untuk menghapus isi seleksi.");
    return false;
  }
  if (refuseLocked(editor, obj)) return false;
  if (!touches(obj, region) || (obj instanceof PaintLayer && obj.empty)) {
    editor.flash("Seleksi tidak mengenai isi lapisan ini.");
    return false;
  }
  if (obj instanceof PaintLayer && editor.paintTarget === "layer") {
    fillLayer(obj, region, "remove");
    editor.touch();
    editor.commit("Hapus isi seleksi");
    return true;
  }
  if (!maskable(editor, [obj])) {
    editor.flash("Isi lapisan ini tidak bisa dihapus sebagian.");
    return false;
  }
  ensureMask(editor, obj);
  fillMask(editor, obj, region, "hide");
  if (editor.paintTarget === "layer") editor.flash("Isi seleksi disembunyikan lewat masker lapisan.");
  return true;
}

/** Fills the pixel selection, or without one the whole selected layer (never a whole mask: that hides everything). */
export function fillRegion(editor: DesignEditor, color: string): void {
  const { region } = editor;
  const obj = single(editor);
  if (obj && editor.paintTarget === "mask") {
    if (!region) editor.flash("Buat seleksi dulu, atau pakai Kuas untuk melukis masker.");
    else if (!refuseLocked(editor, obj)) fillMask(editor, obj, region, paintSettings(editor).brushMask);
    return;
  }
  if (obj && !region && !(obj instanceof PaintLayer)) {
    recolor(editor, obj, obj, color);
    return;
  }
  if (!region && !obj) {
    editor.flash("Pilih lapisan atau buat seleksi dulu untuk mengisi warna.");
    return;
  }
  if (obj instanceof PaintLayer && refuseLocked(editor, obj)) return;
  const layer = obj instanceof PaintLayer ? obj : createPaintLayer(editor);
  fillLayer(layer, region ?? { paths: [rectRing(editor.area)], feather: 0 }, "add", color);
  editor.touch();
  editor.commit("Isi warna");
}

/** Changes the colour of `part`, which is `layer` itself or an object inside that group. */
function recolor(editor: DesignEditor, layer: FabricObject, part: FabricObject, color: string) {
  if (refuseLocked(editor, layer)) return;
  if (part instanceof FabricImage || part instanceof PaintLayer) {
    editor.flash(part instanceof FabricImage
      ? "Gambar tidak bisa diisi warna langsung. Buat seleksi atau lapisan lukis di atasnya."
      : "Pilih lapisan lukis ini dulu, lalu klik area yang ingin diisi.");
    return;
  }
  if (part instanceof Group && part.getObjects().some((o) => o instanceof FabricImage || o instanceof PaintLayer)) {
    editor.flash("Klik bagian grup yang ingin diwarnai dengan alat Isi warna.");
    return;
  }
  // Freehand lines from older designs, and straight lines, only have an outline.
  const outlined = part instanceof Line || (part instanceof Path && !part.fill);
  updatePaint(part, outlined ? "stroke" : "fill", color);
  if ("removeStyle" in part && typeof part.removeStyle === "function") part.removeStyle("fill");
  part.set("dirty", true);
  editor.touch();
  editor.commit("Isi warna");
}

/** Moves outlines traced by the wand (inside on their right) outwards by `by`. */
function spread(ring: Pt[], by: number): Pt[] {
  return ring.map((p, i) => {
    const a = ring.at(i - 1)!, b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy) || 1;
    return { x: p.x + (dy / length) * by, y: p.y - (dx / length) * by };
  });
}

/** The top-most paint layer whose drawing surrounds the empty spot `p`. */
function enclosing(editor: DesignEditor, p: Pt, tolerance: number) {
  return editor.objects().findLast((o): o is PaintLayer => {
    if (!(o instanceof PaintLayer) || !o.visible || o.empty) return false;
    const b = o.getBoundingRect();
    if (p.x < b.left || p.y < b.top || p.x > b.left + b.width || p.y > b.top + b.height) return false;
    const region = wandRegion(editor, [o], p, { tolerance, contiguous: true, content: true });
    return !!region && !isBackdrop(editor, [o], p, region);
  });
}

/** Paint bucket click. */
export function bucketFill(editor: DesignEditor, p: Pt, tolerance: number) {
  const { fg } = paintSettings(editor);
  const obj = single(editor);
  if (editor.region || (obj && editor.paintTarget === "mask")) {
    fillRegion(editor, fg);
    return;
  }
  const hit = hitLayer(editor, p);
  // A selected paint layer is filled wherever the click lands; others when their paint is hit.
  const layer = obj instanceof PaintLayer ? obj : hit ? hit.layer : enclosing(editor, p, tolerance);
  if (layer instanceof PaintLayer) {
    if (refuseLocked(editor, layer)) return;
    const wand = inPrintArea(editor, p) && wandRegion(editor, [layer], p, { tolerance, contiguous: true, content: true });
    const region = wand && combineRegions(null, { ...wand, paths: wand.paths.map((ring) => spread(ring, FILL_SPREAD)) }, "replace", editor.area);
    if (!region) {
      editor.flash("Klik di dalam area cetak untuk mengisi warna.");
      return;
    }
    fillLayer(layer, region, "add", fg);
    editor.select([editor.idOf(layer)]);
    editor.commit("Isi warna");
    return;
  }
  if (!hit) {
    editor.flash("Klik bentuk atau teks untuk mewarnainya, atau buat lapisan lukis dulu untuk mengisi area kosong.");
    return;
  }
  // Elements are one drawing made of parts; other groups are coloured part by part.
  const isElement = meta(hit.layer).kkKind === "element";
  recolor(editor, hit.layer, isElement ? hit.layer : hit.part, fg);
}

/** Ctrl+J with a pixel selection: a copy of the layer showing only that part; `cut` takes it off the original. */
export function layerViaCopy(editor: DesignEditor, cut = false): boolean {
  const { region } = editor;
  const obj = single(editor);
  if (!region || !obj) return false;
  if (cut && refuseLocked(editor, obj)) return true;
  if (!touches(obj, region) || (obj instanceof PaintLayer && obj.empty)) {
    editor.flash("Seleksi tidak mengenai isi lapisan ini.");
    return true;
  }
  void editor.batch(async () => {
    const json = scrubAssets(editor.canvas.serialize(obj));
    const [copy] = await util.enlivenObjects<FabricObject>([json]);
    const at = editor.objects().indexOf(obj);
    // The side was switched or the layer deleted in the meantime.
    if (at < 0) return;
    // Without an id, the editor adopts the object as a new layer.
    Object.assign(meta(copy), { kkId: undefined, kkLocked: false, kkName: editor.copyName(meta(obj).kkName) });
    editor.canvas.insertAt(at + 1, copy);
    if (copy instanceof PaintLayer) {
      fillLayer(copy, outsideOf(region), "remove");
      if (copy.empty) {
        editor.canvas.remove(copy);
        editor.flash("Seleksi tidak mengenai isi lapisan ini.");
        return;
      }
    } else if (hasMask(copy)) {
      fillMask(editor, copy, outsideOf(region), "hide");
    } else {
      ensureMask(editor, copy, "empty");
      fillMask(editor, copy, region, "reveal");
    }
    if (cut) {
      if (obj instanceof PaintLayer) fillLayer(obj, region, "remove");
      else {
        ensureMask(editor, obj);
        fillMask(editor, obj, region, "hide");
      }
    }
    editor.select([editor.idOf(copy)]);
    editor.setRegion(null);
    editor.commit(cut ? "Lapisan dari potongan" : "Lapisan dari salinan");
    editor.flash(cut ? "Dipotong ke lapisan baru." : "Disalin ke lapisan baru.");
  });
  return true;
}
