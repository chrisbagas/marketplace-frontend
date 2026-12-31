"use client";

// Canvas and image-tool workflow originally adapted from zyadhajaji/threadforge (MIT).
// License: /licenses/threadforge.txt. Stock garment credits: /models/CREDITS.md.
import dynamic from "next/dynamic";

// Fabric touches `window`/`document` at import time: the editor only runs in the browser.
const EditorShell = dynamic(() => import("./ui/EditorShell"), {
  ssr: false,
  loading: () => (
    <div className="fixed inset-0 z-50 grid place-items-center bg-neutral-100 text-sm text-ink/60">Memuat editor…</div>
  ),
});

export default function ShirtEditorPage() {
  return <EditorShell />;
}
