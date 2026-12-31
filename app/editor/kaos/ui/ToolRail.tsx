"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { ToolDef } from "../engine/feature";
import { useEditor, useEditorState } from "../engine/react";
import { recentTool, toolSlots } from "../engine/toolSlots";
import { ColorSwatches } from "../features/draw/swatches";
import { cx } from "./kit/controls";
import { toolTitle } from "./toolHints";

const HOLD_MS = 350;

/**
 * Desktop: vertical rail with the tools, then the library tabs (which open the flyout).
 * Mobile (`horizontal`): a grid of all tools with labels inside the "Alat" sheet.
 */
export function ToolRail({ style, horizontal, onPicked }: {
  style?: CSSProperties;
  horizontal?: boolean;
  onPicked?: () => void;
}) {
  const editor = useEditor();
  const active = useEditorState((s) => s.tool);
  const panel = useEditorState((s) => s.panel);
  const slots = useMemo(() => toolSlots(editor.tools), [editor]);

  if (horizontal) {
    return (
      <div className="flex items-start gap-2 p-2">
        <div className="grid min-w-0 flex-1 grid-cols-4 gap-1" role="toolbar" aria-label="Alat">
          {slots.flat().map((t) => (
            <button
              key={t.id} type="button" aria-pressed={active === t.id} title={toolTitle(t)}
              onClick={() => { editor.setTool(t.id); onPicked?.(); }}
              className={cx(
                "flex h-14 flex-col items-center justify-center gap-1 rounded-lg px-0.5 text-center text-[11px] leading-3",
                active === t.id ? "bg-jade-50 font-semibold text-jade-700 ring-1 ring-jade-600/25" : "text-ink/70 hover:bg-neutral-100",
              )}
            >
              <t.icon className="size-5 shrink-0" />
              {t.label}
            </button>
          ))}
        </div>
        <ColorSwatches editor={editor} />
      </div>
    );
  }

  const libraries = editor.features.flatMap((f) => f.libraries ?? []).sort((a, b) => a.order - b.order);
  return (
    <nav style={style} aria-label="Alat dan pustaka" className="flex w-14 flex-col items-center overflow-y-auto border-r border-neutral-200 bg-white py-1.5 [scrollbar-width:none]">
      <div role="toolbar" aria-label="Alat" aria-orientation="vertical" className="flex shrink-0 flex-col items-center gap-0.5">
        {slots.map((slot) => (
          <ToolSlot key={slot[0].id} tools={slot} active={slot.find((t) => t.id === active)} />
        ))}
      </div>
      <div className="shrink-0 pb-2 pt-2.5"><ColorSwatches editor={editor} /></div>
      <div className="mb-1 h-px w-8 shrink-0 bg-neutral-200" />
      {libraries.map((l) => (
        <button
          key={l.id} type="button" aria-pressed={panel === l.id} title={l.label}
          onClick={() => editor.setPanel(panel === l.id ? null : l.id)}
          className={cx(
            "flex w-12 shrink-0 flex-col items-center gap-0.5 rounded-md py-1.5 text-[10px] font-medium leading-3 outline-none focus-visible:ring-2 focus-visible:ring-jade-600/40 [@media(max-height:760px)]:py-1",
            panel === l.id ? "bg-jade-50 text-jade-700" : "text-ink/60 hover:bg-neutral-100 hover:text-ink",
          )}
        >
          <l.icon className="size-[18px]" />
          {l.label}
        </button>
      ))}
    </nav>
  );
}

/**
 * One rail slot. A group shows its last used tool and a corner triangle; press and hold,
 * right-click, or the triangle opens the flyout with the others.
 */
function ToolSlot({ tools, active }: { tools: ToolDef[]; active: ToolDef | undefined }) {
  const editor = useEditor();
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<number>(undefined);
  /** The press opened the flyout: its click must not also select the slot's tool. */
  const held = useRef(false);
  const [open, setOpen] = useState(false);
  const grouped = tools.length > 1;
  const shown = active ?? recentTool(editor, tools);
  const Icon = shown.icon;

  useEffect(() => () => clearTimeout(timer.current), []);

  const pick = (id: string) => {
    setOpen(false);
    editor.setTool(id);
  };

  return (
    <div className="relative" onContextMenu={(e) => { e.preventDefault(); if (grouped) setOpen(true); }}>
      <button
        ref={button} type="button" aria-label={shown.label} title={toolTitle(shown)} aria-pressed={!!active}
        aria-haspopup={grouped ? "menu" : undefined} aria-expanded={grouped ? open : undefined} aria-keyshortcuts={shown.shortcut}
        data-tool-slot={shown.id}
        onPointerDown={(e) => {
          held.current = false;
          clearTimeout(timer.current);
          if (!grouped || e.button !== 0) return;
          // Touch captures the pointer to the button; releasing over a flyout item must reach us.
          timer.current = window.setTimeout(() => {
            held.current = true;
            setOpen(true);
          }, HOLD_MS);
          const up = (ev: PointerEvent) => {
            clearTimeout(timer.current);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", up);
            if (!held.current || ev.type !== "pointerup") return;
            const item = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-flyout-tool]");
            if (item) pick(item.dataset.flyoutTool!);
          };
          window.addEventListener("pointerup", up);
          window.addEventListener("pointercancel", up);
        }}
        onClick={() => { if (!held.current) pick(shown.id); }}
        onKeyDown={(e) => {
          if (!grouped || e.key !== "ArrowRight") return;
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className={cx(
          "grid size-8 touch-manipulation place-items-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-jade-600/40",
          active ? "bg-jade-50 text-jade-700 ring-1 ring-jade-600/25" : "text-ink/70 hover:bg-neutral-100 hover:text-ink",
        )}
      >
        <Icon className="size-[18px]" />
      </button>
      {grouped && (
        <button
          type="button" tabIndex={-1} aria-label={`Alat lain: ${tools.map((t) => t.label).join(", ")}`} title="Alat lain di grup ini"
          onClick={() => setOpen(true)}
          className="absolute bottom-0 right-0 grid size-3 place-items-end rounded-sm p-0.5 text-ink/60 hover:bg-neutral-200 hover:text-ink"
        >
          <svg aria-hidden viewBox="0 0 6 6" className="size-1.5"><path d="M6 0v6H0z" fill="currentColor" /></svg>
        </button>
      )}
      {open && (
        <ToolFlyout
          tools={tools} current={shown.id} anchor={button.current!} onPick={pick}
          onClose={(refocus) => { setOpen(false); if (refocus) button.current?.focus(); }}
        />
      )}
    </div>
  );
}

function ToolFlyout({ tools, current, anchor, onPick, onClose }: {
  tools: ToolDef[]; current: string; anchor: HTMLElement; onPick(id: string): void; onClose(refocus: boolean): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useLayoutEffect(() => { close.current = onClose; });

  useLayoutEffect(() => {
    const el = ref.current!;
    const a = anchor.getBoundingClientRect();
    el.style.left = `${a.right + 6}px`;
    el.style.top = `${Math.max(8, Math.min(a.top - 4, window.innerHeight - el.offsetHeight - 8))}px`;
    el.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
  }, [anchor]);

  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close.current(false); };
    const dismiss = () => close.current(false);
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
    };
  }, []);

  function keyDown(e: ReactKeyboardEvent) {
    e.stopPropagation();
    if (e.key === "Escape" || e.key === "ArrowLeft" || e.key === "Tab") {
      e.preventDefault();
      onClose(true);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = [...ref.current!.querySelectorAll<HTMLElement>("[data-flyout-tool]")];
      const i = items.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1);
      items[(i + items.length) % items.length].focus();
    }
  }

  return createPortal(
    <div
      ref={ref} role="menu" aria-label="Alat di grup ini" onKeyDown={keyDown} onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[60] min-w-52 rounded-lg border border-neutral-200 bg-white p-1 shadow-lg"
    >
      {tools.map((t) => (
        <button
          key={t.id} type="button" role="menuitemradio" aria-checked={t.id === current} data-flyout-tool={t.id} title={toolTitle(t)}
          onClick={() => onPick(t.id)}
          className={cx(
            "flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-xs outline-none hover:bg-neutral-100 focus-visible:bg-neutral-100",
            t.id === current ? "font-semibold text-jade-700" : "text-ink/80",
          )}
        >
          <t.icon className="size-4 shrink-0" />
          <span className="flex-1">{t.label}</span>
          {t.shortcut && <kbd className="font-sans text-[11px] font-normal text-ink/45">{t.shortcut}</kbd>}
        </button>
      ))}
    </div>,
    document.body,
  );
}
