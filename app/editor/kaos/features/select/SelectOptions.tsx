"use client";

import type { DesignEditor } from "../../engine/editor";
import { useEditorState, useSelection } from "../../engine/react";
import { IconButton, NumberField, Segmented, Toggle, cx, focusRingClass } from "../../ui/kit/controls";
import {
  Contrast, CopyPlus, EyeOff, PaintBucket, Scissors, Square, SquaresIntersect, SquaresSubtract, SquaresUnite, type LucideIcon,
} from "../../ui/kit/icons";
import { fillRegion, layerViaCopy } from "../draw/api";
import { usePaintSettings } from "../draw/settings";
import { addAndEditMask, maskable } from "../mask/api";
import { invertRegion, type RegionOp } from "./api";
import { setSettings, useSettings } from "./settings";

const OPS: { value: RegionOp; label: string; icon: LucideIcon }[] = [
  { value: "replace", label: "Seleksi baru", icon: Square },
  { value: "add", label: "Tambah ke seleksi (Shift)", icon: SquaresUnite },
  { value: "subtract", label: "Kurangi dari seleksi (Alt)", icon: SquaresSubtract },
  { value: "intersect", label: "Iris dengan seleksi (Shift+Alt)", icon: SquaresIntersect },
];

const USAGE: Record<string, string> = {
  "marquee-rect": "Seret di kanvas · Shift: persegi · Alt: dari tengah",
  "marquee-ellipse": "Seret di kanvas · Shift: lingkaran · Alt: dari tengah",
  lasso: "Seret mengelilingi area yang ingin diseleksi",
  "lasso-poly": "Klik untuk menaruh titik · klik titik pertama atau Enter untuk menutup · Backspace menghapus titik · Esc: batal",
  wand: "Klik warna yang ingin diseleksi",
};

export function SelectOptions({ editor }: { editor: DesignEditor }) {
  const { op, feather, tolerance, contiguous, allLayers } = useSettings();
  const tool = useEditorState((s) => s.tool);
  const hasRegion = useEditorState((s) => s.hasRegion);
  return (
    <>
      <Segmented label="Cara menggabungkan seleksi" hideLabel value={op} options={OPS} className="shrink-0" onChange={(value) => setSettings({ op: value })} />
      {tool === "wand" && (
        <>
          <NumberField label="Toleransi" value={tolerance} min={0} max={255} className="w-28 shrink-0" onChange={(value) => setSettings({ tolerance: value })} />
          <Toggle label="Berdekatan" checked={contiguous} className="w-auto! shrink-0" onChange={(value) => setSettings({ contiguous: value })} />
          <Toggle label="Semua lapisan" checked={allLayers} className="w-auto! shrink-0" onChange={(value) => setSettings({ allLayers: value })} />
        </>
      )}
      <NumberField label="Feather" value={feather} min={0} max={100} unit="px" className="w-28 shrink-0" onChange={(value) => {
        setSettings({ feather: value });
        // The current selection follows, so the field always tells how soft its edge is.
        if (editor.region) editor.setRegion({ ...editor.region, feather: value });
      }} />
      {hasRegion ? <RegionActions editor={editor} compact={tool === "wand"} /> : (
        <span className="truncate text-[11px] text-ink/55 max-md:hidden">{USAGE[tool]}</span>
      )}
    </>
  );
}

/** `compact`: icons only, for tools whose own options already fill the bar. */
function RegionActions({ editor, compact }: { editor: DesignEditor; compact: boolean }) {
  const objects = useSelection();
  const { fg } = usePaintSettings(editor);
  const target = maskable(editor, objects);
  const textClass = compact ? "hidden" : "max-[1439px]:hidden";
  let hint: string | undefined;
  if (!target) {
    if (!editor.objects().length) hint = "Tambahkan gambar, teks, atau bentuk untuk memakai seleksi ini.";
    else if (!objects.length) hint = "Pilih lapisan di panel Lapisan untuk memakai seleksi ini.";
    else if (objects.length > 1) hint = "Pilih satu lapisan saja untuk memakai seleksi ini.";
    else hint = "Lapisan ini terkunci atau tersembunyi.";
  }
  return (
    <>
      <span aria-hidden className="h-5 w-px shrink-0 bg-neutral-200" />
      {target ? (
        <>
          <button
            type="button" title="Hanya bagian di dalam seleksi yang tetap terlihat"
            onClick={() => addAndEditMask(editor, target, { fromRegion: true })}
            className={cx("h-7 shrink-0 rounded-md bg-jade-700 px-2.5 text-xs font-semibold text-white hover:bg-jade-800", focusRingClass)}
          >
            Jadikan masker
          </button>
          <IconButton label="Sembunyikan isi seleksi dengan masker" icon={EyeOff} onClick={() => addAndEditMask(editor, target, { fromRegion: true, hide: true })}>
            <span className={textClass}>Sembunyikan isi</span>
          </IconButton>
          <IconButton label="Salin isi seleksi ke lapisan baru" shortcut="Ctrl+J" icon={CopyPlus} onClick={() => layerViaCopy(editor)}>
            <span className={textClass}>Salin ke lapisan baru</span>
          </IconButton>
          <IconButton label="Potong isi seleksi ke lapisan baru" shortcut="Ctrl+Shift+J" icon={Scissors} onClick={() => layerViaCopy(editor, true)}>
            <span className={textClass}>Potong</span>
          </IconButton>
        </>
      ) : <span role="status" className="shrink-0 text-[11px] text-ink/65">{hint}</span>}
      <IconButton label="Isi seleksi dengan warna depan" shortcut="Alt+Backspace" icon={PaintBucket} onClick={() => fillRegion(editor, fg)}>
        <span aria-hidden className="size-3.5 rounded-sm border border-ink/25" style={{ background: fg }} />
        <span className={textClass}>Isi warna</span>
      </IconButton>
      <IconButton label="Balik seleksi" shortcut="Ctrl+Shift+I" icon={Contrast} onClick={() => invertRegion(editor)}>
        <span className={textClass}>Balik</span>
      </IconButton>
    </>
  );
}
