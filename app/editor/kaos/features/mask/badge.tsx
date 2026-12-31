"use client";

import { useLayoutEffect, useRef } from "react";
import type { DesignEditor } from "../../engine/editor";
import { useEditorState } from "../../engine/react";
import type { LayerInfo } from "../../engine/types";
import { cx } from "../../ui/kit/controls";
import { maskOf, targetMask, updateMask } from "./api";
import { paintHidden, tintBuffer, type TintBuffer } from "./LayerMask";
import { isViewingMask, viewMask } from "./overlay";

const SIZE = 64;

/**
 * Photoshop's mask thumbnail (white = shown, black = hidden). Click paints on the mask, Shift+click
 * switches it off and on, Alt+click shows it alone on the canvas.
 */
export function MaskBadge({ editor, layer }: { editor: DesignEditor; layer: LayerInfo }) {
  const revision = useEditorState((s) => s.revision);
  const targeted = useEditorState((s) => s.paintTarget === "mask" && s.selectedIds[0] === layer.id);
  const ref = useRef<HTMLCanvasElement>(null);
  const tint = useRef<TintBuffer | null>(null);
  const obj = layer.hasMask ? editor.find(layer.id) : undefined;
  const mask = maskOf(obj);

  useLayoutEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx || !mask || !obj) return;
    // Same framing as the layer thumbnail next to it: upright, the layer's bounding box.
    const { left, top, width, height } = obj.getBoundingRect();
    const scale = SIZE / Math.max(width, height, 1);
    ctx.save();
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.setTransform(scale, 0, 0, scale, SIZE / 2 - scale * (left + width / 2), SIZE / 2 - scale * (top + height / 2));
    ctx.beginPath();
    ctx.rect(left, top, width, height);
    ctx.clip();
    ctx.fillStyle = "#fff";
    ctx.fillRect(left, top, width, height);
    ctx.transform(...obj.calcTransformMatrix());
    paintHidden(ctx, mask, "#000", (tint.current ??= tintBuffer()));
    ctx.restore();
  }, [mask, obj, revision]);

  if (!obj || !mask) return null;
  const off = mask.kkMaskOff;
  return (
    <button
      type="button" aria-label={`Masker ${layer.name}`} aria-pressed={targeted} disabled={layer.locked}
      title={layer.locked
        ? "Masker — lapisan terkunci"
        : `Masker${off ? " (mati)" : ""}: putih terlihat, hitam tersembunyi\nKlik: lukis masker dengan Kuas/Penghapus\nShift+klik: ${off ? "aktifkan" : "matikan"} masker\nAlt+klik: lihat masker saja`}
      onClick={(e) => {
        e.stopPropagation();
        if (e.shiftKey) updateMask(editor, obj, { kkMaskOff: !off });
        else if (!layer.visible) editor.flash("Tampilkan lapisannya dulu untuk melukis masker.");
        else if (e.altKey) viewMask(editor, obj, !(targeted && isViewingMask(editor)));
        else targetMask(editor, obj);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      className={cx(
        "relative grid size-8 shrink-0 place-items-center overflow-hidden rounded border bg-neutral-300",
        targeted ? "border-white outline outline-2 outline-jade-600" : "border-neutral-300 hover:border-jade-600 disabled:hover:border-neutral-300",
      )}
    >
      <canvas ref={ref} width={SIZE} height={SIZE} className={cx("size-full", off && "opacity-40")} />
      {off && (
        <svg aria-hidden viewBox="0 0 32 32" className="absolute inset-0 size-full text-red-600">
          <path d="M5 5 27 27M27 5 5 27" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        </svg>
      )}
    </button>
  );
}
