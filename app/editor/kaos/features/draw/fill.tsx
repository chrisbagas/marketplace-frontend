"use client";

import { useState } from "react";
import type { DesignEditor } from "../../engine/editor";
import type { ToolDef } from "../../engine/feature";
import { bindToolPointer } from "../../engine/pointer";
import type { Pt } from "../../engine/region";
import { ColorPicker } from "../../ui/kit/ColorPicker";
import { NumberField } from "../../ui/kit/controls";
import { PaintBucket, Pipette } from "../../ui/kit/icons";
import { bucketFill, foreground, setForeground } from "./api";
import { sampleColor } from "./sample";
import { usePaintSettings } from "./settings";

/** How different (0–255) a neighbouring colour may be to count as the same area. */
let tolerance = 32;

function ForegroundPicker({ editor }: { editor: DesignEditor }) {
  const { fg } = usePaintSettings(editor);
  return (
    <ColorPicker label="Warna latar depan" hideLabel className="shrink-0" value={fg}
      onChange={(value) => { if (typeof value === "string") setForeground(editor, value); }} />
  );
}

function BucketOptions({ editor }: { editor: DesignEditor }) {
  const [value, setValue] = useState(tolerance);
  return (
    <>
      <ForegroundPicker editor={editor} />
      <NumberField label="Toleransi" className="w-28 shrink-0" value={value} min={0} max={255}
        onChange={(next) => { tolerance = next; setValue(next); }} />
      <span className="shrink-0 text-[11px] text-ink/60">Klik bentuk, teks, seleksi, atau area di lapisan lukis</span>
    </>
  );
}

function EyedropperOptions({ editor }: { editor: DesignEditor }) {
  return (
    <>
      <ForegroundPicker editor={editor} />
      <span className="shrink-0 text-[11px] text-ink/60">Klik desain atau kaos untuk mengambil warnanya</span>
    </>
  );
}

export const bucketTool: ToolDef = {
  id: "bucket", label: "Isi warna", icon: PaintBucket, shortcut: "G", order: 32, hideHandles: true,
  hint: "Isi seleksi, bentuk, teks, atau area lukisan dengan warna latar depan",
  activate: ({ editor }) => bindToolPointer(editor, {
    cursor: "crosshair",
    down: (p) => bucketFill(editor, p, tolerance),
  }),
  Options: BucketOptions,
};

const previousTool = new WeakMap<DesignEditor, string>();

/** Remembers which tool the eyedropper returns to. Returns a cleanup. */
export function trackPreviousTool(editor: DesignEditor) {
  return editor.on("tool", () => {
    if (editor.tool !== eyedropperTool.id) previousTool.set(editor, editor.tool);
  });
}

export const eyedropperTool: ToolDef = {
  id: "eyedropper", label: "Pipet warna", icon: Pipette, shortcut: "I", order: 33, hideHandles: true,
  hint: "Ambil warna dari desain atau kaos, lalu kembali ke alat sebelumnya",
  activate: ({ editor }) => {
    let before = "";
    let picked: string | null = null;
    const pick = (p: Pt) => {
      picked = sampleColor(editor, p) ?? picked;
      if (picked) setForeground(editor, picked);
    };
    return bindToolPointer(editor, {
      cursor: "crosshair",
      down(p) {
        before = foreground(editor);
        picked = null;
        pick(p);
      },
      drag: pick,
      up() {
        const previous = previousTool.get(editor);
        if (picked && previous) editor.setTool(previous);
      },
      cancel: () => setForeground(editor, before),
    });
  },
  Options: EyedropperOptions,
};
