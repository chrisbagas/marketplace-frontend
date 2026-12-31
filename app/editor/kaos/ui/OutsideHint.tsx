"use client";

import type { ReactNode } from "react";
import { useEditor, useEditorState } from "../engine/react";
import { moveToArea } from "../features/core/placement";
import { cx } from "./kit/controls";
import { TriangleAlert } from "./kit/icons";

/** Explains why the selected layer is (partly) invisible, with the fix; `fallback` while it is inside. */
export function OutsideHint({ className, fallback = null }: { className?: string; fallback?: ReactNode }) {
  const editor = useEditor();
  const place = useEditorState(() => {
    const [obj, more] = editor.selected();
    return obj && !more ? editor.outsidePrint(obj) : "inside";
  });
  if (place === "inside") return fallback;
  return (
    <div role="status" className={cx("flex items-center gap-2 text-[11px] leading-4", className)}>
      <TriangleAlert aria-hidden className={cx("size-3.5 shrink-0", place === "outside" ? "text-coral-600" : "text-sun-600")} />
      <span className="min-w-0 flex-1 text-ink/70">
        {place === "outside" ? "Di luar area cetak, jadi tidak terlihat." : "Bagian di luar area cetak terpotong."}
      </span>
      <button
        type="button" onClick={() => { const [obj] = editor.selected(); if (obj) moveToArea(editor, obj); }}
        className="h-6 shrink-0 rounded-md border border-neutral-200 bg-white px-2 font-semibold text-jade-700 hover:bg-jade-50"
      >
        Pindahkan ke area cetak
      </button>
    </div>
  );
}
