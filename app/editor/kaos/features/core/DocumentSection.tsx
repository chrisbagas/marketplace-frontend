"use client";

import { useEditor, useEditorState } from "../../engine/react";
import { DEFAULT_SHADING } from "../../engine/shading";
import { sideLabel, stockTemplates } from "../../templates";
import { Slider, Toggle, cx, focusRingClass } from "../../ui/kit/controls";
import { RotateCcw } from "../../ui/kit/icons";

/** Shown in "Properti" when nothing is selected. */
export function DocumentSection() {
  const side = useEditorState((s) => s.side);
  const background = useEditorState((s) => s.background);
  const layers = useEditorState((s) => s.layers.length);
  const { printCm, area } = stockTemplates[side];
  const px = (cm: number) => Math.round((cm / 2.54) * 300);
  const rows: [string, string][] = [
    ["Sisi", sideLabel(side)],
    ["Ukuran cetak", `${printCm.w} × ${printCm.h} cm`],
    ["Resolusi 300 DPI", `${px(printCm.w)} × ${px(printCm.h)} px`],
    ["Skala kanvas", `${(area.w / printCm.w).toLocaleString("id-ID", { maximumFractionDigits: 1 })} px/cm`],
    ["Latar", background.custom ? (background.name ?? "Foto sendiri") : "Kaos hitam bawaan"],
    ["Lapisan", String(layers)],
  ];
  return (
    <>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink/55">{k}</dt>
            <dd className="truncate text-right font-medium text-ink" title={v}>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[11px] leading-4 text-ink/55">
        Lapisan boleh keluar dari garis cetak; bagian di luar garis tampak redup dan tidak ikut dicetak atau diekspor.
      </p>
      <ClothControls />
    </>
  );
}

function ClothControls() {
  const editor = useEditor();
  const { on, folds, texture } = useEditorState((s) => s.shading);
  const isDefault = on === DEFAULT_SHADING.on && folds === DEFAULT_SHADING.folds && texture === DEFAULT_SHADING.texture;
  return (
    <div className="space-y-2 border-t border-neutral-200 pt-2">
      <Toggle label="Efek kain pada desain" checked={on} onChange={(v) => editor.setShading({ on: v })} />
      <Slider
        label="Bayangan & lipatan" value={folds} min={0} max={100} unit="%" disabled={!on}
        onChange={(v, final) => editor.setShading({ folds: v }, final)}
      />
      <Slider
        label="Tekstur kain" value={texture} min={0} max={100} unit="%" disabled={!on}
        onChange={(v, final) => editor.setShading({ texture: v }, final)}
      />
      <button
        type="button" disabled={isDefault} onClick={() => editor.setShading(DEFAULT_SHADING)}
        className={cx("flex items-center gap-1.5 rounded px-1.5 py-1 text-xs font-medium text-jade-700 hover:bg-jade-50 disabled:opacity-50", focusRingClass)}
      >
        <RotateCcw className="size-3" aria-hidden /> Kembalikan bawaan
      </button>
      <p className="text-[11px] leading-4 text-ink/55">Hanya untuk tampilan mockup; file cetak tetap polos.</p>
    </div>
  );
}
