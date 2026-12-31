"use client";

import { useEditor, useSelection, useEditorState } from "../../engine/react";
import { Segmented, cx } from "../../ui/kit/controls";
import { setPaintSettings, usePaintSettings, type MaskMode } from "../draw/settings";
import { maskOf, updateMask } from "./api";
import { HIDDEN_TINT, isViewingMask, viewMask } from "./overlay";

const MODES: { value: MaskMode; label: string }[] = [
  { value: "hide", label: "Sembunyikan" }, { value: "reveal", label: "Munculkan lagi" },
];

const BUTTON = "h-7 shrink-0 rounded-md px-2.5 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-jade-600";

/** Shown over the canvas while the brush and eraser edit a mask: what red means, and the way out. */
export function MaskTargetBar() {
  const editor = useEditor();
  const targeted = useEditorState((s) => s.paintTarget === "mask");
  const tool = useEditorState((s) => s.tool);
  const preview = useEditorState((s) => s.previewMode);
  const viewing = useEditorState(() => isViewingMask(editor));
  const { brushMask, eraserMask } = usePaintSettings(editor);
  const obj = useSelection()[0];
  const mask = maskOf(obj);
  if (!targeted || !mask || preview) return null;
  return (
    <div
      role="status"
      className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-lg border border-neutral-200 bg-white py-1 pl-3 pr-1 text-xs text-ink shadow-lg"
    >
      <span className="font-semibold">Mengedit masker</span>
      {mask.kkMaskOff ? (
        <span className="text-ink/70">
          Masker mati{" "}
          <button type="button" className="font-semibold text-jade-700 underline" onClick={() => updateMask(editor, obj, { kkMaskOff: false })}>
            Aktifkan
          </button>
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-ink/70">
          <span aria-hidden className="size-3 rounded-sm border border-black/10" style={{ background: viewing ? "#000" : HIDDEN_TINT }} />
          {viewing ? "Hitam" : "Merah"} = tersembunyi, tidak ikut tercetak
        </span>
      )}
      <span className="flex items-center gap-1">
        {tool === "brush" || tool === "eraser" ? (
          <Segmented
            label="Mode masker" hideLabel className="shrink-0" value={tool === "brush" ? brushMask : eraserMask} options={MODES}
            onChange={(mode) => setPaintSettings(editor, tool === "brush" ? { brushMask: mode } : { eraserMask: mode })}
          />
        ) : (
          <button type="button" className={cx(BUTTON, "text-jade-700 hover:bg-jade-50")} onClick={() => editor.setTool("brush")}>
            Lukis masker
          </button>
        )}
        <button
          type="button" aria-pressed={viewing} onClick={() => viewMask(editor, obj, !viewing)}
          className={cx(BUTTON, viewing ? "bg-jade-50 text-jade-700" : "text-ink/70 hover:bg-neutral-100")}
        >
          Lihat masker saja
        </button>
        <button type="button" className={cx(BUTTON, "bg-jade-600 text-white hover:bg-jade-700")} onClick={() => editor.setTool("select")}>
          Selesai
        </button>
      </span>
    </div>
  );
}
