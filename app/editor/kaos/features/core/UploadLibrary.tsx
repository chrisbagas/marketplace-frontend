"use client";

import { useRef, useState } from "react";
import type { DesignEditor } from "../../engine/editor";
import { useEditorState } from "../../engine/react";
import { stockTemplates } from "../../templates";
import { cx } from "../../ui/kit/controls";
import { ImagePlus, LoaderCircle } from "../../ui/kit/icons";

export const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/svg+xml,.svg";

export function UploadLibrary({ editor, close }: { editor: DesignEditor; close(): void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const { printCm } = stockTemplates[useEditorState((s) => s.side)];

  async function add(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    await editor.addFiles(files);
    setBusy(false);
    // On small screens the sheet covers the canvas; show the result.
    if (window.matchMedia("(max-width: 767px)").matches) close();
  }

  const px = (cm: number) => Math.round((cm / 2.54) * 300);

  return (
    <div className="space-y-3 p-3">
      <input
        ref={input} type="file" multiple accept={IMAGE_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          void add(files);
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        className={cx(
          "flex w-full flex-col items-center gap-2 rounded-lg border border-dashed border-neutral-300 px-3 py-6 text-center text-xs text-ink/70",
          "transition-colors outline-none hover:border-jade-600 hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-jade-600/40 disabled:opacity-60",
        )}
      >
        {busy ? <LoaderCircle className="size-6 animate-spin" /> : <ImagePlus className="size-6 text-jade-700" />}
        <span className="font-semibold text-ink">{busy ? "Menambahkan…" : "Pilih atau seret gambar"}</span>
        <span>PNG, JPG, WebP, atau SVG</span>
      </button>
      <ul className="space-y-1.5 text-[11px] leading-4 text-ink/60">
        <li>Seret file ke mana saja di editor, atau tempel gambar dengan Ctrl+V.</li>
        <li>
          Untuk cetak tajam di seluruh area ({printCm.w} × {printCm.h} cm), pakai gambar minimal{" "}
          <span className="font-semibold text-ink/80">{px(printCm.w)} × {px(printCm.h)} px</span> (300 DPI).
        </li>
        <li>PNG transparan paling cocok untuk kaos: bagian kosong tidak ikut tercetak.</li>
      </ul>
    </div>
  );
}
