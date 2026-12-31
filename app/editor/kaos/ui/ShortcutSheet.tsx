"use client";

import { useEffect, useMemo, useRef } from "react";
import { isTypingTarget } from "../engine/keys";
import { useEditor } from "../engine/react";
import { toolSlots } from "../engine/toolSlots";
import { IconButton } from "./kit/controls";
import { CircleQuestionMark, X } from "./kit/icons";
import { toolHint } from "./toolHints";

const KEY_NAMES: Record<string, string> = {
  mod: "Ctrl", shift: "Shift", alt: "Alt", delete: "Del", backspace: "Backspace", escape: "Esc", enter: "Enter",
  arrowleft: "←", arrowright: "→", arrowup: "↑", arrowdown: "↓",
};
/** "mod+shift+arrowleft" → "Ctrl+Shift+←"; "mod++" keeps its plus. */
const keyLabel = (keys: string) => keys.split(/(?<!\+)\+|\+(?=\+$)/).filter(Boolean)
  .map((k) => KEY_NAMES[k] ?? (k.length === 1 ? k.toUpperCase() : k)).join("+");

/** Alternatives as "A / B"; many with the same modifiers (the arrows) as "Shift+← → ↑ ↓". */
function joinKeys(keys: string[]) {
  if (keys.length < 3) return keys.join(" / ");
  const modifiers = keys[0].slice(0, keys[0].lastIndexOf("+") + 1);
  return modifiers + keys.map((k) => k.slice(modifiers.length)).join(" ");
}

const MOUSE: [string, string][] = [
  ["Tahan tombol alat", "Lihat alat lain di grup yang sama"],
  ["Alt+seret", "Duplikat lapisan"],
  ["Spasi+seret", "Geser tampilan"],
  ["Ctrl+gulir", "Perbesar atau perkecil"],
  ["Shift / Alt saat menyeleksi", "Tambah / kurangi seleksi"],
  ["Ctrl+klik gambar kecil lapisan", "Seleksi bentuk lapisan"],
  ["Klik dua kali teks", "Edit teks"],
];

/** The "?" button and its sheet of all tools and shortcuts, built from the features themselves. */
export function ShortcutSheet() {
  const editor = useEditor();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const open = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.defaultPrevented || isTypingTarget(e.target) || editor.isEditingText()) return;
      e.preventDefault();
      dialog.current?.showModal();
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, [editor]);

  const tools = useMemo(() => toolSlots(editor.tools).flat(), [editor]);
  const shortcuts = useMemo(() => {
    const byLabel = new Map<string, Set<string>>();
    for (const s of editor.features.flatMap((f) => f.shortcuts ?? [])) {
      const keys = byLabel.get(s.label) ?? new Set();
      byLabel.set(s.label, keys.add(keyLabel(s.keys)));
    }
    return [...byLabel].map(([label, keys]) => [joinKeys([...keys]), label] as [string, string]);
  }, [editor]);

  return (
    <>
      <IconButton label="Alat dan pintasan" shortcut="?" icon={CircleQuestionMark} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()} />
      <dialog
        ref={dialog} aria-label="Alat dan pintasan"
        // Keep editor shortcuts from firing behind the sheet.
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "?") e.currentTarget.close();
        }}
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
        className="m-auto max-h-[85dvh] w-[min(56rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl bg-white p-0 text-ink shadow-xl backdrop:bg-black/40"
      >
        <div className="flex max-h-[85dvh] flex-col">
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-neutral-200 pl-4 pr-2">
            <h2 className="text-sm font-bold">Alat dan pintasan</h2>
            <IconButton label="Tutup" icon={X} onClick={() => dialog.current?.close()} />
          </div>
          <div className="grid min-h-0 gap-x-8 gap-y-4 overflow-y-auto p-4 md:grid-cols-2">
            <section aria-label="Alat">
              <h3 className="mb-1.5 text-xs font-semibold text-ink/55">Alat · tekan huruf yang sama lagi untuk berganti dalam grup</h3>
              <ul className="space-y-1.5">
                {tools.map((t) => (
                  <li key={t.id} className="flex items-start gap-2.5 text-xs">
                    <t.icon className="mt-px size-4 shrink-0 text-ink/60" />
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold">{t.label}</span>
                      <span className="block text-[11px] leading-4 text-ink/60">{toolHint(t)}</span>
                    </span>
                    {t.shortcut && <Keys>{t.shortcut}</Keys>}
                  </li>
                ))}
              </ul>
            </section>
            <div className="space-y-4">
              <ShortcutList title="Mouse" rows={MOUSE} />
              <ShortcutList title="Keyboard" rows={shortcuts} />
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}

const Keys = ({ children }: { children: string }) => (
  <kbd className="shrink-0 whitespace-pre rounded border border-neutral-200 bg-neutral-50 px-1.5 font-sans text-[11px] leading-4 text-ink/70">{children}</kbd>
);

function ShortcutList({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-1.5 text-xs font-semibold text-ink/55">{title}</h3>
      <ul className="space-y-1">
        {rows.map(([keys, label]) => (
          <li key={label} className="flex items-center justify-between gap-3 text-xs"><span>{label}</span><Keys>{keys}</Keys></li>
        ))}
      </ul>
    </section>
  );
}
