"use client";

import { useRef, useState } from "react";
import type { DesignEditor } from "../../engine/editor";
import { useEditorState } from "../../engine/react";
import { sideLabel } from "../../templates";
import { Slider, cx } from "../../ui/kit/controls";
import { ImageUp, LoaderCircle, RotateCcw, Shirt } from "../../ui/kit/icons";

export function BackgroundLibrary({ editor }: { editor: DesignEditor; close(): void }) {
  const side = useEditorState((s) => s.side);
  useEditorState((s) => s.revision); // placement lives outside EditorState
  const bg = editor.getBackground(side);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function apply(file: File | null) {
    setBusy(true);
    setError("");
    try {
      await editor.setBackground(side, file);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Foto tidak dapat dibuka.");
    } finally {
      setBusy(false);
    }
  }

  const option = (active: boolean) => cx(
    "flex w-full items-center gap-2.5 rounded-lg border p-2 text-left text-xs transition-colors outline-none",
    "focus-visible:ring-2 focus-visible:ring-jade-600/40 disabled:opacity-60",
    active ? "border-jade-600 bg-jade-50" : "border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50",
  );

  return (
    <div className="space-y-3 p-3">
      <p className="text-[11px] leading-4 text-ink/60">
        Latar hanya untuk mockup sisi <span className="font-semibold text-ink/80">{sideLabel(side)}</span>; file cetak
        tidak memuat latar.
      </p>
      <input
        ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          e.target.value = "";
          if (file) void apply(file);
        }}
      />
      <button type="button" disabled={busy || !bg} aria-pressed={!bg} className={option(!bg)} onClick={() => void apply(null)}>
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-neutral-900 text-white"><Shirt className="size-4" /></span>
        <span className="min-w-0">
          <span className="block font-semibold text-ink">Kaos hitam bawaan</span>
          <span className="block text-ink/55">Oversized, garis cetak standar</span>
        </span>
      </button>
      <button type="button" disabled={busy} aria-pressed={!!bg} className={option(!!bg)} onClick={() => input.current?.click()}>
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-neutral-100 text-jade-700">
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <ImageUp className="size-4" />}
        </span>
        <span className="min-w-0">
          <span className="block font-semibold text-ink">{bg ? "Ganti foto sendiri" : "Pakai foto sendiri"}</span>
          <span className="block truncate text-ink/55">{bg ? bg.name : "Foto model atau kaosmu (PNG, JPG, WebP)"}</span>
        </span>
      </button>
      {error && <p role="alert" className="text-xs text-coral-600">{error}</p>}
      {bg && (
        <div className="space-y-3 border-t border-neutral-200 pt-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-ink">Posisi foto</p>
            <button
              type="button"
              className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-ink/60 hover:bg-neutral-100 hover:text-ink"
              onClick={() => editor.setBackgroundPlacement(side, { x: 0, y: 0, scale: 1 })}
            >
              <RotateCcw className="size-3" /> Atur ulang
            </button>
          </div>
          <p className="text-[11px] leading-4 text-ink/60">Geser dan perbesar foto sampai kaosnya pas di bawah garis cetak.</p>
          <Slider
            label="Skala" unit="%" min={30} max={300} value={Math.round(bg.placement.scale * 100)}
            onChange={(v, final) => editor.setBackgroundPlacement(side, { ...bg.placement, scale: v / 100 }, final)}
          />
          <Slider
            label="Geser horizontal" unit="px" min={-640} max={640} value={Math.round(bg.placement.x)}
            onChange={(v, final) => editor.setBackgroundPlacement(side, { ...bg.placement, x: v }, final)}
          />
          <Slider
            label="Geser vertikal" unit="px" min={-800} max={800} value={Math.round(bg.placement.y)}
            onChange={(v, final) => editor.setBackgroundPlacement(side, { ...bg.placement, y: v }, final)}
          />
        </div>
      )}
    </div>
  );
}
