"use client";

import type { DesignEditor } from "../../engine/editor";
import { useSelection } from "../../engine/react";
import type { BlendMode } from "../../engine/types";
import { NumberField, Select } from "../../ui/kit/controls";

// Photoshop's names, with the effect in plain words; the most useful ones on a shirt first.
const BLEND_MODES: { value: BlendMode; label: string }[] = [
  { value: "normal", label: "Normal" },
  { value: "multiply", label: "Multiply (gelapkan)" },
  { value: "screen", label: "Screen (terangkan)" },
  { value: "overlay", label: "Overlay (kontras)" },
  { value: "soft-light", label: "Soft Light (kontras lembut)" },
  { value: "hard-light", label: "Hard Light (kontras kuat)" },
  { value: "darken", label: "Darken (ambil yang gelap)" },
  { value: "color-burn", label: "Color Burn (gelap pekat)" },
  { value: "lighten", label: "Lighten (ambil yang terang)" },
  { value: "color-dodge", label: "Color Dodge (terang menyala)" },
  { value: "difference", label: "Difference (selisih)" },
  { value: "exclusion", label: "Exclusion (selisih lembut)" },
  { value: "hue", label: "Hue (corak)" },
  { value: "saturation", label: "Saturation (kejenuhan)" },
  { value: "color", label: "Color (warna)" },
  { value: "luminosity", label: "Luminosity (kecerahan)" },
];
/** Modes that turn artwork black on the stock black shirt. */
const DARKENING = new Set<BlendMode>(["multiply", "darken", "color-burn"]);
export const blendLabel = (mode: BlendMode) => BLEND_MODES.find((b) => b.value === mode)?.label ?? mode;

/** Blend mode and opacity of the selected layers, at the top of the layers panel as in Photoshop. */
export function LayerAppearance({ editor }: { editor: DesignEditor }) {
  const objects = useSelection();
  const first = objects[0];
  const disabled = !first || objects.some((o) => editor.isLocked(o));
  const op = first?.globalCompositeOperation;
  const blend = (!op || op === "source-over" ? "normal" : op) as BlendMode;

  function setAll(props: Record<string, unknown>, commit: boolean) {
    for (const o of objects) editor.update(o, props);
    if (commit) editor.commit();
  }

  return (
    <div className="flex shrink-0 items-center gap-1.5 border-b border-neutral-200 px-2 py-1.5">
      <Select
        className="flex-1" label="Mode campur" hideLabel value={blend} options={BLEND_MODES} disabled={disabled}
        onChange={(v) => {
          setAll({ globalCompositeOperation: v === "normal" ? "source-over" : v }, true);
          if (DARKENING.has(v) && !editor.getBackground()) {
            editor.flash("Mode ini membuat desain nyaris hilang di kaos hitam. Untuk memunculkan lipatan kain, pakai Efek kain di Properti.");
          }
        }}
      />
      <NumberField
        className="w-[7.5rem] shrink-0" label="Opasitas" unit="%" min={0} max={100} disabled={disabled}
        value={Math.round((first?.opacity ?? 1) * 100)}
        onChange={(v, final) => setAll({ opacity: v / 100 }, final)}
      />
    </div>
  );
}
