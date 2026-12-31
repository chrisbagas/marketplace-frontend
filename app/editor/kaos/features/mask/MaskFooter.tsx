"use client";

import type { FabricObject } from "fabric";
import type { DesignEditor } from "../../engine/editor";
import { useEditorState, useSelection } from "../../engine/react";
import { IconButton } from "../../ui/kit/controls";
import { addAndEditMask, hasMask, maskable } from "./api";

/** Photoshop's "Add layer mask" symbol; Lucide has no equivalent. */
function MaskIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
    </svg>
  );
}

function blockedReason(editor: DesignEditor, objects: FabricObject[], hasRegion: boolean) {
  if (!objects.length) return "Pilih satu lapisan dulu untuk menambah masker.";
  if (objects.length > 1) return "Masker hanya untuk satu lapisan. Pilih satu, atau kelompokkan dulu.";
  if (editor.isLocked(objects[0])) return "Lapisan terkunci. Buka kuncinya dulu untuk menambah masker.";
  if (!maskable(editor, objects)) return "Lapisan ini tidak bisa diberi masker.";
  if (hasMask(objects[0]) && !hasRegion) return "Lapisan ini sudah punya masker. Klik gambar kecil maskernya untuk melukis.";
  return undefined;
}

export function MaskFooter({ editor }: { editor: DesignEditor }) {
  const objects = useSelection();
  const hasRegion = useEditorState((s) => s.hasRegion);
  const blocked = blockedReason(editor, objects, hasRegion);
  return (
    <IconButton
      size="sm" icon={MaskIcon} label="Tambah masker" aria-disabled={!!blocked}
      className={blocked && "opacity-35"}
      title={blocked ?? (hasRegion
        ? "Tambah masker: hanya area seleksi yang terlihat\nAlt+klik: sembunyikan area seleksi"
        : "Tambah masker: sembunyikan bagian lapisan tanpa menghapusnya. Awalnya semua tetap terlihat.\nAlt+klik: mulai dengan semua tersembunyi")}
      onClick={(e) => {
        // Not a native `disabled`: the reason must also be reachable by touch and keyboard.
        if (blocked) editor.flash(blocked);
        else addAndEditMask(editor, objects[0], { fromRegion: hasRegion, hide: e.altKey });
      }}
    />
  );
}
