"use client";

import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import type { FabricObject } from "fabric";
import type { DesignEditor } from "./editor";
import type { EditorState } from "./types";

const EditorContext = createContext<DesignEditor | null>(null);

export function EditorProvider({ editor, children }: { editor: DesignEditor; children: ReactNode }) {
  return <EditorContext.Provider value={editor}>{children}</EditorContext.Provider>;
}

export function useEditor() {
  const editor = useContext(EditorContext);
  if (!editor) throw new Error("useEditor must be used inside <EditorProvider>.");
  return editor;
}

/**
 * Subscribes to a slice of the editor state. The selector must return a stable value for
 * unchanged state (a field, or a primitive) — not a fresh object or array each call.
 */
export function useEditorState<T>(select: (s: EditorState) => T): T {
  const editor = useEditor();
  const read = () => select(editor.getState());
  return useSyncExternalStore(editor.subscribe, read, read);
}

/** The selected layer objects; re-renders on selection and on any change to the document. */
export function useSelection(): FabricObject[] {
  const editor = useEditor();
  const revision = useEditorState((s) => s.revision);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => editor.selected(), [editor, revision]);
}
