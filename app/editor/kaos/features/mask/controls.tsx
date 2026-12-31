"use client";

import type { FabricObject } from "fabric";
import type { DesignEditor } from "../../engine/editor";
import { useEditorState } from "../../engine/react";
import { Select, Slider, Toggle } from "../../ui/kit/controls";
import { addAndEditMask, maskable, maskOf, removeMask, targetMask, updateMask } from "./api";
import type { MaskBase } from "./LayerMask";

const BASES: { value: MaskBase; label: string }[] = [
  { value: "full", label: "Tampilkan semua" },
  { value: "empty", label: "Sembunyikan semua" },
  { value: "rect", label: "Persegi panjang" },
  { value: "ellipse", label: "Elips" },
];

const BUTTON = "btn-secondary btn-sm";

export function MaskSection({ editor, objects }: { editor: DesignEditor; objects: FabricObject[] }) {
  const obj = objects[0];
  const mask = maskOf(obj);
  const disabled = !maskable(editor, objects);
  const hasRegion = useEditorState((s) => s.hasRegion);
  const painting = useEditorState((s) => s.paintTarget === "mask" && (s.tool === "brush" || s.tool === "eraser"));

  const regionButtons = hasRegion && (
    <>
      <button type="button" className={BUTTON} disabled={disabled} onClick={() => addAndEditMask(editor, obj, { fromRegion: true })}>
        Tampilkan hanya area seleksi
      </button>
      <button type="button" className={BUTTON} disabled={disabled} onClick={() => addAndEditMask(editor, obj, { fromRegion: true, hide: true })}>
        Sembunyikan area seleksi
      </button>
    </>
  );

  if (!mask) {
    return (
      <div className="space-y-2">
        <p className="text-[11px] text-ink/60">
          Masker menyembunyikan bagian lapisan tanpa menghapusnya. Setelah ditambahkan, semua tetap terlihat sampai kamu melukisnya.
        </p>
        <div className="flex flex-wrap gap-2">
          {regionButtons || (
            <button type="button" className={BUTTON} disabled={disabled} onClick={() => addAndEditMask(editor, obj)}>Tambah masker</button>
          )}
        </div>
      </div>
    );
  }

  // Layer units per scene pixel: the feather is stored with the layer and grows with it.
  const [a, b, c, d] = obj.calcTransformMatrix();
  const scale = Math.sqrt(Math.abs(a * d - b * c)) || 1;
  return (
    <div className="space-y-2">
      <Select<MaskBase | "custom">
        label="Isi masker" value={mask.kkMaskOps.length ? "custom" : mask.kkBase} disabled={disabled}
        options={mask.kkMaskOps.length ? [{ value: "custom", label: "Hasil lukisan / seleksi" }, ...BASES] : BASES}
        onChange={(base) => { if (base !== "custom") updateMask(editor, obj, { kkBase: base, kkMaskOps: [] }); }}
      />
      {(mask.kkBase === "rect" || mask.kkBase === "ellipse") && (
        <Slider label="Margin" value={mask.kkInset} min={0} max={45} unit="%" disabled={disabled}
          onChange={(kkInset, final) => updateMask(editor, obj, { kkInset }, final)} />
      )}
      <Slider label="Kepadatan" value={Math.round(mask.kkDensity * 100)} min={0} max={100} unit="%" disabled={disabled}
        onChange={(value, final) => updateMask(editor, obj, { kkDensity: value / 100 }, final)} />
      <Slider label="Haluskan tepi" value={Math.round(mask.kkMaskFeather * scale * 10) / 10} min={0} max={50} step={0.5} unit="px" disabled={disabled}
        onChange={(value, final) => updateMask(editor, obj, { kkMaskFeather: value / scale }, final)} />
      <Toggle label="Masker aktif" checked={!mask.kkMaskOff} disabled={disabled}
        onChange={(on) => updateMask(editor, obj, { kkMaskOff: !on })} />
      <Toggle label="Balik masker" checked={mask.inverted} disabled={disabled}
        onChange={(inverted) => updateMask(editor, obj, { inverted })} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} aria-pressed={painting} disabled={disabled} onClick={() => {
          if (painting) return editor.setTool("select");
          targetMask(editor, obj);
          editor.setTool("brush");
        }}>
          {painting ? "Selesai melukis" : "Lukis masker"}
        </button>
        {regionButtons}
        <button type="button" className={BUTTON} disabled={disabled} onClick={() => removeMask(editor, obj)}>Hapus masker</button>
      </div>
    </div>
  );
}
