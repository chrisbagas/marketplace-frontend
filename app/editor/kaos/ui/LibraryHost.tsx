"use client";

import type { CSSProperties } from "react";
import { useEditor } from "../engine/react";
import { cx } from "./kit/controls";
import { X } from "./kit/icons";

/** Hosts one library panel: the desktop flyout next to the rail, or (`bare`) the mobile "Tambah" sheet. */
export function LibraryHost({ library, onClose, style, className, bare }: {
  library: string; onClose: () => void; style?: CSSProperties; className?: string; bare?: boolean;
}) {
  const editor = useEditor();
  const def = editor.features.flatMap((f) => f.libraries ?? []).find((l) => l.id === library);
  if (!def) return null;
  const body = <def.Component editor={editor} close={onClose} />;
  if (bare) return body;
  return (
    <section style={style} aria-label={def.label} className={cx("flex min-h-0 flex-col bg-white", className)}>
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-neutral-200 pl-3 pr-1.5">
        <h2 className="text-xs font-semibold">{def.label}</h2>
        <button
          type="button" aria-label={`Tutup ${def.label}`} title="Tutup" onClick={onClose}
          className="grid size-7 place-items-center rounded-md text-ink/60 hover:bg-neutral-100 hover:text-ink"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
    </section>
  );
}
