"use client";

import { useCallback, useSyncExternalStore, type CSSProperties } from "react";
import { useEditor, useEditorState } from "../engine/react";
import { SelectOptions } from "../features/select/SelectOptions";
import { IconButton } from "./kit/controls";
import { X } from "./kit/icons";
import { OutsideHint } from "./OutsideHint";
import { toolHint } from "./toolHints";

/** Fuller usage hints for the tools without options; phones show the one-line description. */
const USAGE: Record<string, { mouse: string; touch: string }> = {
  select: {
    mouse: "Klik untuk memilih · Shift+klik menambah pilihan · Alt+seret menduplikat · klik dua kali teks untuk mengedit · Spasi+seret menggeser tampilan",
    touch: "Ketuk lapisan untuk memilih, seret untuk memindah",
  },
  hand: {
    mouse: "Seret untuk menggeser tampilan · Ctrl+gulir memperbesar · tahan Spasi untuk memakainya sementara dari alat lain",
    touch: "Seret untuk menggeser, cubit untuk memperbesar",
  },
};

/** Entering text editing changes nothing in the editor state, so this follows Fabric's events. */
function useTyping() {
  const editor = useEditor();
  const subscribe = useCallback((fn: () => void) => {
    const offs = [editor.canvas.on("text:editing:entered", fn), editor.canvas.on("text:editing:exited", fn)];
    return () => offs.forEach((off) => off());
  }, [editor]);
  const read = () => editor.isEditingText();
  return useSyncExternalStore(subscribe, read, read);
}

/** The active tool's options (its `Options` component), or a short usage hint. */
export function ToolOptionsBar({ style }: { style?: CSSProperties }) {
  const editor = useEditor();
  const toolId = useEditorState((s) => s.tool);
  const tool = editor.tools.find((t) => t.id === toolId);
  const hasRegion = useEditorState((s) => s.hasRegion);
  const typing = useTyping();
  const Options = tool?.Options;
  const usage = USAGE[toolId];
  return (
    <div
      style={style}
      role="toolbar"
      aria-label={tool ? `Opsi ${tool.label}` : "Opsi alat"}
      className="flex h-10 min-w-0 items-center border-b border-neutral-200 bg-white"
    >
      <div className="flex h-full min-w-0 flex-1 items-center gap-2 overflow-x-auto px-3">
        {tool && <span className="shrink-0 text-xs font-semibold text-ink">{tool.label}</span>}
        {typing && (
          <span role="status" className="shrink-0 rounded-md bg-jade-50 px-2 py-1 text-[11px] text-jade-800">
            Sedang mengetik · Esc atau klik di luar untuk selesai
          </span>
        )}
        {Options ? (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Options editor={editor} />
          </div>
        ) : !typing && (
          <OutsideHint
            className="min-w-0 flex-1 md:max-w-md"
            fallback={(
              <span className="truncate text-[11px] text-ink/55">
                {usage ? (
                  <>
                    <span className="hidden md:inline">{usage.mouse}</span>
                    <span className="md:hidden">{usage.touch}</span>
                  </>
                ) : tool && toolHint(tool)}
              </span>
            )}
          />
        )}
      </div>
      {/* Beside the scrolling options, never among them: it is the way out of a selection. */}
      {hasRegion && (
        <span className="flex shrink-0 items-center gap-1 border-l border-neutral-200 px-2 text-[11px] text-jade-800">
          {/* Elsewhere than in the selection tools, a selection limits what the tool does. */}
          {Options !== SelectOptions && "Seleksi aktif"}
          <IconButton label="Batal pilih" shortcut="Esc" icon={X} onClick={() => editor.setRegion(null)}>
            Batal pilih
          </IconButton>
        </span>
      )}
    </div>
  );
}
