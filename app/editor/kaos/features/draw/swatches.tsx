"use client";

import type { DesignEditor } from "../../engine/editor";
import { ColorPickerPanel } from "../../ui/kit/ColorPicker";
import { Popover, cx, focusRingClass } from "../../ui/kit/controls";
import { ArrowLeftRight, RotateCcw } from "../../ui/kit/icons";
import { DEFAULT_COLORS, setPaintSettings, swapColors, usePaintSettings } from "./settings";

function Swatch({ editor, slot, label, className }: { editor: DesignEditor; slot: "fg" | "bg"; label: string; className: string }) {
  const color = usePaintSettings(editor)[slot];
  return (
    <div className={cx("absolute", className)}>
      <Popover
        label={label} className="w-60"
        trigger={
          <button
            type="button" aria-label={`${label}: ${color}`} title={label} style={{ background: color }}
            className={cx("block size-6 rounded-sm border-2 border-white ring-1 ring-black/40", focusRingClass)}
          />
        }
      >
        <ColorPickerPanel label={label} value={color} onChange={(value) => {
          if (typeof value === "string") setPaintSettings(editor, { [slot]: value });
        }} />
      </Popover>
    </div>
  );
}

/** Photoshop's foreground/background colours, shared by the brush, bucket and eyedropper. */
export function ColorSwatches({ editor }: { editor: DesignEditor }) {
  const small = `absolute grid size-4 place-items-center rounded text-ink/60 hover:bg-neutral-100 hover:text-ink ${focusRingClass}`;
  return (
    <div role="group" aria-label="Warna lukis" className="relative h-[42px] w-[42px] shrink-0">
      <Swatch editor={editor} slot="bg" label="Warna latar belakang" className="bottom-0 right-0" />
      <Swatch editor={editor} slot="fg" label="Warna latar depan" className="left-0 top-0" />
      <button type="button" aria-label="Tukar warna" title="Tukar warna (X)" className={`${small} right-0 top-0`} onClick={() => swapColors(editor)}>
        <ArrowLeftRight className="size-3" />
      </button>
      <button type="button" aria-label="Warna bawaan" title="Warna bawaan (D)" className={`${small} bottom-0 left-0`} onClick={() => setPaintSettings(editor, DEFAULT_COLORS)}>
        <RotateCcw className="size-3" />
      </button>
    </div>
  );
}
