"use client";

import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { downloadBlob } from "../engine/export";
import { useEditor, useEditorState } from "../engine/react";
import type { Side } from "../engine/types";
import { undoRegion } from "../features/select";
import { SIDES, sideLabel, stockTemplates } from "../templates";
import { ShortcutSheet } from "./ShortcutSheet";
import { IconButton, Popover, cx, focusRingClass } from "./kit/controls";
import {
  ChevronDown, ChevronLeft, CloudCheck, Download, Eye, FileImage, FilePlus, Frame, ImageIcon, LoaderCircle, Printer, Redo2,
  TriangleAlert, Undo2, ZoomIn, ZoomOut,
} from "./kit/icons";

const ZOOM_STEP = 1.25;
const SIDE_FILE: Record<Side, string> = { front: "depan", back: "belakang", left: "lengan-kiri", right: "lengan-kanan" };

export function TopBar({ style }: { style?: CSSProperties }) {
  const editor = useEditor();
  const side = useEditorState((s) => s.side);
  const canUndo = useEditorState((s) => s.canUndo);
  const canRedo = useEditorState((s) => s.canRedo);
  const zoom = useEditorState((s) => s.zoom);
  const saveStatus = useEditorState((s) => s.saveStatus);
  const layerCount = useEditorState((s) => s.layers.length);
  const preview = useEditorState((s) => s.previewMode);
  const [busy, setBusy] = useState<string | null>(null);

  async function run(key: string, make: () => Promise<Blob>, filename: string) {
    setBusy(key);
    try {
      downloadBlob(await make(), filename);
    } catch (err) {
      console.error(err);
      editor.flash("Gagal membuat file. Silakan coba lagi.", "error");
    } finally {
      setBusy(null);
    }
  }

  function startNew() {
    if (!window.confirm("Mulai desain baru? Semua lapisan di keempat sisi, latar, dan riwayat akan dihapus.")) return;
    void editor.reset().then(() => editor.flash("Desain baru siap."));
  }

  const { printCm } = stockTemplates[side];
  const px = (cm: number, dpi: number) => Math.round((cm / 2.54) * dpi);

  return (
    <header style={style} className="flex h-11 min-w-0 items-center gap-1 border-b border-neutral-200 bg-white px-1.5 md:gap-2 md:px-2">
      <Link
        href="/designer/studio"
        title="Kembali ke Studio Kreator"
        aria-label="Kembali ke Studio Kreator"
        className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-md px-1.5 text-xs text-ink/70 hover:bg-neutral-100 hover:text-ink"
      >
        <ChevronLeft className="size-4" /><span className="hidden lg:inline">Studio</span>
      </Link>
      <div className="hidden min-w-0 items-center gap-2 md:flex">
        <h1 className="truncate text-sm font-bold">Editor kaos</h1>
        <SaveStatus status={saveStatus} />
      </div>

      {/* Sides: tabs on desktop, a compact select on phones. */}
      <div role="tablist" aria-label="Sisi kaos" className="mx-auto hidden h-7 items-center gap-0.5 rounded-md bg-neutral-100 p-0.5 md:flex">
        {SIDES.map((s) => (
          <button
            key={s.id} type="button" role="tab" aria-selected={side === s.id} onClick={() => void editor.setSide(s.id)}
            className={cx(
              "h-6 rounded-[5px] px-2.5 text-xs font-medium transition-colors",
              side === s.id ? "bg-white text-jade-700 shadow-sm ring-1 ring-neutral-200" : "text-ink/60 hover:text-ink",
            )}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div className="min-w-0 flex-1 md:hidden">
        <label className="relative inline-flex w-full max-w-36">
          <span className="sr-only">Sisi kaos</span>
          <select
            value={side} onChange={(e) => void editor.setSide(e.target.value as Side)}
            className="h-7 w-full appearance-none truncate rounded-md border border-neutral-200 bg-white pl-2 pr-6 text-xs font-medium"
          >
            {SIDES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 size-3.5 -translate-y-1/2 text-ink/45" />
        </label>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <IconButton label="Urungkan" shortcut="Ctrl+Z" icon={Undo2} disabled={!canUndo} onClick={() => { if (undoRegion(editor) === false) void editor.undo(); }} />
        <IconButton label="Ulangi" shortcut="Ctrl+Shift+Z" icon={Redo2} disabled={!canRedo} onClick={() => void editor.redo()} />
        <IconButton label="Paskan ke layar" icon={Frame} onClick={() => editor.zoomToFit()} className="sm:hidden" />
      </div>
      <div className="hidden shrink-0 items-center gap-0.5 border-l border-neutral-200 pl-1.5 sm:flex">
        <IconButton label="Perkecil" shortcut="Ctrl+-" icon={ZoomOut} onClick={() => editor.setZoom(editor.zoom / ZOOM_STEP)} />
        <button
          type="button" title="Perbesaran — klik untuk 100%" aria-label={`Perbesaran ${Math.round(zoom * 100)}%, klik untuk 100%`}
          onClick={() => editor.setZoom(1)}
          className="h-7 w-12 rounded-md text-xs tabular-nums text-ink/70 hover:bg-neutral-100 hover:text-ink"
        >
          {Math.round(zoom * 100)}%
        </button>
        <IconButton label="Perbesar" shortcut="Ctrl+=" icon={ZoomIn} onClick={() => editor.setZoom(editor.zoom * ZOOM_STEP)} />
        <IconButton label="Paskan ke layar" shortcut="Ctrl+0" icon={Frame} onClick={() => editor.zoomToFit()} />
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1 md:ml-0 md:border-l md:border-neutral-200 md:pl-1.5">
        <button
          type="button" aria-label="Pratinjau" aria-pressed={preview}
          title={preview ? "Kembali mengedit" : "Pratinjau: lihat kaos tanpa garis bantu"}
          onClick={() => editor.setPreviewMode(!preview)}
          className={cx(
            "inline-flex h-7 min-w-7 items-center justify-center gap-1.5 rounded-md text-xs lg:px-2",
            focusRingClass,
            preview ? "bg-jade-50 font-semibold text-jade-700 ring-1 ring-jade-600/25" : "text-ink/70 hover:bg-neutral-100 hover:text-ink",
          )}
        >
          <Eye className="size-4" /><span className="hidden lg:inline">Pratinjau</span>
        </button>
        <ShortcutSheet />
        <IconButton label="Desain baru" icon={FilePlus} onClick={startNew} className="lg:hidden" />
        <button
          type="button" onClick={startNew}
          className="hidden h-7 items-center gap-1.5 rounded-md px-2 text-xs text-ink/70 hover:bg-neutral-100 hover:text-ink lg:inline-flex"
        >
          <FilePlus className="size-4" /> Desain baru
        </button>
        <Popover
          align="end"
          label="Ekspor"
          trigger={
            <button
              type="button"
              aria-label="Ekspor"
              className="inline-flex h-7 items-center gap-1.5 rounded-md bg-jade-700 px-2.5 text-xs font-semibold text-white hover:bg-jade-800 disabled:opacity-60"
            >
              {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Download className="size-4" />}
              <span className="hidden sm:inline">Ekspor</span>
            </button>
          }
        >
          {(close) => (
            <div className="w-72 p-1" role="menu" aria-label="Ekspor">
              <MenuItem
                icon={ImageIcon} title="Unduh mockup sisi ini" detail={`${sideLabel(side)} · PNG 640 × 800`} busy={busy === "mockup"}
                onClick={() => { close(); void run("mockup", () => editor.exportMockup(side), `karyakita-kaos-${SIDE_FILE[side]}-mockup.png`); }}
              />
              <MenuItem
                icon={FileImage} title="Unduh semua sisi" detail="Lembar 4 tampilan berlabel · PNG" busy={busy === "sheet"}
                onClick={() => { close(); void run("sheet", () => editor.exportSheet(), "karyakita-kaos-semua-sisi.png"); }}
              />
              <div className="my-1 border-t border-neutral-200" />
              {([300, 150] as const).map((dpi) => (
                <MenuItem
                  key={dpi} icon={Printer} title={`Unduh file cetak ${dpi} DPI`} busy={busy === `print${dpi}`}
                  disabled={!layerCount}
                  detail={layerCount
                    ? `${sideLabel(side)} · ${printCm.w} × ${printCm.h} cm · ${px(printCm.w, dpi)} × ${px(printCm.h, dpi)} px, transparan`
                    : `${sideLabel(side)} belum punya lapisan`}
                  onClick={() => {
                    close();
                    void run(`print${dpi}`, () => editor.exportPrintFile(side, dpi), `karyakita-kaos-${SIDE_FILE[side]}-cetak-${dpi}dpi.png`);
                  }}
                />
              ))}
            </div>
          )}
        </Popover>
      </div>
    </header>
  );
}

function MenuItem({ icon: Icon, title, detail, onClick, busy, disabled }: {
  icon: typeof Download; title: string; detail: string; onClick(): void; busy?: boolean; disabled?: boolean;
}) {
  return (
    <button
      type="button" role="menuitem" onClick={onClick} disabled={disabled || busy}
      className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-neutral-100 disabled:opacity-50 disabled:hover:bg-transparent"
    >
      {busy ? <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin text-jade-700" /> : <Icon className="mt-0.5 size-4 shrink-0 text-jade-700" />}
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-ink">{title}</span>
        <span className="block text-[11px] leading-4 text-ink/55">{detail}</span>
      </span>
    </button>
  );
}

function SaveStatus({ status }: { status: "saved" | "saving" | "error" }) {
  if (status === "saving") {
    return <span className="inline-flex items-center gap-1 text-[11px] text-ink/50"><LoaderCircle className="size-3 animate-spin" /> Menyimpan…</span>;
  }
  if (status === "error") {
    return <span role="alert" className="inline-flex items-center gap-1 text-[11px] text-coral-600"><TriangleAlert className="size-3" /> Gagal menyimpan</span>;
  }
  return <span className="inline-flex items-center gap-1 text-[11px] text-ink/50" title="Tersimpan otomatis di perangkat ini"><CloudCheck className="size-3" /> Tersimpan</span>;
}
