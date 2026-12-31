"use client";

import { filters, type FabricImage, type FabricObject } from "fabric";
import { meta, type DesignEditor } from "../../engine/editor";
import { Slider, Toggle } from "../../ui/kit/controls";
import { RotateCcw } from "../../ui/kit/icons";

const ADJUSTMENT_SLIDERS = [
  { key: "brightness", label: "Kecerahan" },
  { key: "contrast", label: "Kontras" },
  { key: "saturation", label: "Saturasi" },
] as const;

type Adjustments = Record<(typeof ADJUSTMENT_SLIDERS)[number]["key"], number> & { grayscale: boolean };
const DEFAULTS: Adjustments = { brightness: 0, contrast: 0, saturation: 0, grayscale: false };
const { Brightness, Contrast, Saturation, Grayscale } = filters;

function readAdjustments(image: FabricImage): Adjustments {
  const values = { ...DEFAULTS };
  for (const filter of image.filters) {
    if (filter instanceof Brightness) values.brightness = filter.brightness;
    else if (filter instanceof Contrast) values.contrast = filter.contrast;
    else if (filter instanceof Saturation) values.saturation = filter.saturation;
    else if (filter instanceof Grayscale) values.grayscale = true;
  }
  return values;
}

function applyAdjustments(image: FabricImage, values: Adjustments) {
  // Fabric serializes the filter stack and reapplies it to the original decoded asset on load.
  const next = image.filters.filter((filter) =>
    !(filter instanceof Brightness || filter instanceof Contrast || filter instanceof Saturation || filter instanceof Grayscale),
  );
  if (values.brightness) next.push(new Brightness({ brightness: values.brightness }));
  if (values.contrast) next.push(new Contrast({ contrast: values.contrast }));
  if (values.saturation) next.push(new Saturation({ saturation: values.saturation }));
  if (values.grayscale) next.push(new Grayscale({ mode: "luminosity" }));
  image.filters = next;
  image.applyFilters();
}

type SectionProps = { editor: DesignEditor; objects: FabricObject[] };

function ResetButton({ label, disabled, onClick }: { label: string; disabled: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      className="flex items-center gap-1.5 rounded px-1.5 py-1 text-xs font-medium text-jade-700 outline-none hover:bg-jade-50 focus-visible:ring-2 focus-visible:ring-jade-600/40 disabled:opacity-50"
      onClick={onClick}
    >
      <RotateCcw className="size-3" aria-hidden />
      {label}
    </button>
  );
}

export function ImageAdjustments({ editor, objects }: SectionProps) {
  const image = objects[0] as FabricImage;
  const values = readAdjustments(image);
  const locked = editor.isLocked(image);
  const adjusted = !!(values.brightness || values.contrast || values.saturation || values.grayscale);

  function change<K extends keyof Adjustments>(key: K, value: Adjustments[K], final: boolean) {
    const current = readAdjustments(image);
    if (current[key] !== value) {
      current[key] = value;
      applyAdjustments(image, current);
      editor.touch();
    }
    // The final event may repeat the last live value; it still closes the history step.
    if (final) editor.commit();
  }

  return (
    <div key={editor.idOf(image)} className="space-y-2">
      {ADJUSTMENT_SLIDERS.map(({ key, label }) => (
        <Slider
          key={key} label={label} unit="%" min={-100} max={100} disabled={locked}
          value={Math.round(values[key] * 100)}
          onChange={(value, final) => change(key, Math.round(value) / 100, final)}
        />
      ))}
      <Toggle label="Hitam putih" checked={values.grayscale} disabled={locked} onChange={(value) => change("grayscale", value, true)} />
      <ResetButton
        label="Atur ulang warna" disabled={locked || !adjusted}
        onClick={() => {
          applyAdjustments(image, DEFAULTS);
          editor.touch();
          editor.commit();
        }}
      />
    </div>
  );
}

export function ImageCrop({ editor, objects }: SectionProps) {
  const image = objects[0] as FabricImage;
  const assetId = meta(image).kkAssetId;
  const source = assetId && editor.assets.element(assetId);
  if (!source) return null;

  const width = ("naturalWidth" in source && source.naturalWidth) || source.width;
  const height = ("naturalHeight" in source && source.naturalHeight) || source.height;
  const maxX = Math.floor((width - 1) / 2);
  const maxY = Math.floor((height - 1) / 2);
  const locked = editor.isLocked(image);
  const cropped = image.cropX !== 0 || image.cropY !== 0;

  function crop(cropX: number, cropY: number, final: boolean) {
    if (cropX !== image.cropX || cropY !== image.cropY) {
      // Symmetric insets leave the artwork and any relative mask centered in the same place,
      // even if the layer has been flipped, rotated, or given a non-center origin.
      const center = image.getRelativeCenterPoint();
      image.set({ cropX, cropY, width: width - 2 * cropX, height: height - 2 * cropY });
      image.setPositionByOrigin(center, "center", "center");
      image.setCoords();
      editor.touch();
    }
    if (final) editor.commit();
  }

  return (
    <div key={editor.idOf(image)} className="space-y-2">
      <p className="text-[11px] leading-4 text-ink/60">Pangkas kedua tepi pada setiap sumbu tanpa mengubah posisi gambar.</p>
      <Slider
        label="Kiri dan kanan" unit=" px" min={0} max={maxX} disabled={locked || maxX === 0}
        value={image.cropX} onChange={(value, final) => crop(Math.round(value), image.cropY, final)}
      />
      <Slider
        label="Atas dan bawah" unit=" px" min={0} max={maxY} disabled={locked || maxY === 0}
        value={image.cropY} onChange={(value, final) => crop(image.cropX, Math.round(value), final)}
      />
      <ResetButton label="Atur ulang pangkasan" disabled={locked || !cropped} onClick={() => crop(0, 0, true)} />
    </div>
  );
}
