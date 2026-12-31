"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { DesignEditor, type EditorMessage } from "../engine/editor";
import { EditorProvider, useEditor, useEditorState } from "../engine/react";
import { FEATURES } from "../features";
import { MaskTargetBar } from "../features/mask/MaskTargetBar";
import { LayersPanel } from "./LayersPanel";
import { LibraryHost } from "./LibraryHost";
import { PropertiesPanel } from "./PropertiesPanel";
import { ToolOptionsBar } from "./ToolOptionsBar";
import { ToolRail } from "./ToolRail";
import { TopBar } from "./TopBar";
import { cx } from "./kit/controls";
import { ImagePlus, Layers, LoaderCircle, MousePointer2, Plus, SlidersHorizontal, X } from "./kit/icons";

const DESKTOP = "(min-width: 768px)";

function useIsDesktop() {
  return useSyncExternalStore(
    (fn) => {
      const mq = window.matchMedia(DESKTOP);
      mq.addEventListener("change", fn);
      return () => mq.removeEventListener("change", fn);
    },
    () => window.matchMedia(DESKTOP).matches,
    () => true,
  );
}

type MobileTab = "tools" | "layers" | "props" | "add";
const MOBILE_TABS: { id: MobileTab; label: string; icon: typeof Layers }[] = [
  { id: "tools", label: "Alat", icon: MousePointer2 },
  { id: "layers", label: "Lapisan", icon: Layers },
  { id: "props", label: "Properti", icon: SlidersHorizontal },
  { id: "add", label: "Tambah", icon: Plus },
];

export default function EditorShell() {
  const viewport = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<DesignEditor | null>(null);
  const [failed, setFailed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const desktop = useIsDesktop();

  // The page is a full-screen app: keep the document itself from scrolling behind it.
  useEffect(() => {
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    return () => { html.style.overflow = prev; };
  }, []);

  useEffect(() => {
    const host = viewport.current!;
    // Created imperatively so React never reuses a canvas Fabric has already initialized.
    const el = document.createElement("canvas");
    host.appendChild(el);
    const ed = new DesignEditor(el, FEATURES);
    let alive = true;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      ed.resize(Math.floor(width), Math.floor(height));
    });
    ro.observe(host);
    // Dev-only handle for browser debugging and automated checks.
    if (process.env.NODE_ENV !== "production") Object.assign(window, { __kkEditor: ed });
    ed.init().then(
      () => { if (alive) setEditor(ed); },
      (err) => {
        console.error(err);
        if (alive) setFailed(true);
      },
    );
    return () => {
      alive = false;
      ro.disconnect();
      ed.dispose();
      host.replaceChildren();
      setEditor(null);
    };
  }, []);

  const areas: CSSProperties = desktop
    ? {
      gridTemplateColumns: "auto auto minmax(0,1fr) 288px",
      gridTemplateRows: "auto auto minmax(0,1fr)",
      gridTemplateAreas: '"top top top top" "rail lib opts right" "rail lib canvas right"',
    }
    : {
      gridTemplateColumns: "minmax(0,1fr)",
      gridTemplateRows: "auto auto minmax(0,1fr) auto auto",
      gridTemplateAreas: '"top" "opts" "canvas" "sheet" "tabs"',
    };

  return (
    <div
      className="fixed inset-0 z-50 grid overflow-hidden bg-neutral-100 text-ink" style={areas}
      // Files may be dropped anywhere: the browser would otherwise leave the editor to open them.
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        setDragging(false);
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        void editor?.addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      {editor && (
        <EditorProvider editor={editor}>
          {desktop ? <DesktopChrome /> : <MobileChrome />}
          <div style={{ gridArea: "canvas" }} className="pointer-events-none z-10 flex min-w-0 items-start justify-center p-2 [&>*]:pointer-events-auto">
            <PreviewPill />
            <MaskTargetBar />
          </div>
          <Toast />
        </EditorProvider>
      )}
      <div
        ref={viewport}
        aria-label="Kanvas desain"
        role="application"
        className="relative min-h-0 min-w-0 overflow-hidden"
        style={{ gridArea: "canvas" }}
      />
      {(!editor || dragging) && (
        <div
          className={cx(
            "pointer-events-none z-10 grid place-items-center text-sm",
            dragging ? "m-3 rounded-xl border-2 border-dashed border-jade-600 bg-jade-50/70 text-jade-800" : "bg-neutral-100 text-ink/60",
          )}
          style={{ gridArea: "canvas" }}
        >
          {failed ? (
            <span className="text-coral-600">Editor gagal dimuat. Muat ulang halaman.</span>
          ) : dragging ? (
            <span className="flex items-center gap-2 font-semibold"><ImagePlus className="size-5" /> Lepaskan untuk menambahkan gambar</span>
          ) : (
            <span className="flex items-center gap-2"><LoaderCircle className="size-4 animate-spin" /> Memuat editor…</span>
          )}
        </div>
      )}
    </div>
  );
}

function PreviewPill() {
  const editor = useEditor();
  if (!useEditorState((s) => s.previewMode)) return null;
  return (
    <button
      type="button" onClick={() => editor.setPreviewMode(false)}
      className="flex h-8 items-center gap-1.5 rounded-full bg-neutral-900 px-3.5 text-xs text-white shadow-lg outline-none hover:bg-neutral-800 focus-visible:ring-2 focus-visible:ring-jade-600/40"
    >
      Mode pratinjau · <span className="font-semibold">Kembali mengedit</span>
    </button>
  );
}

function DesktopChrome() {
  const editor = useEditor();
  const library = useEditorState((s) => s.panel);
  return (
    <>
      <TopBar style={{ gridArea: "top" }} />
      <ToolRail style={{ gridArea: "rail" }} />
      {library && (
        <LibraryHost
          style={{ gridArea: "lib" }}
          className="w-72 border-r border-neutral-200"
          library={library}
          onClose={() => editor.setPanel(null)}
        />
      )}
      <ToolOptionsBar style={{ gridArea: "opts" }} />
      <aside style={{ gridArea: "right" }} className="flex min-h-0 flex-col border-l border-neutral-200 bg-white" aria-label="Panel kanan">
        <PropertiesPanel className="min-h-0 flex-1 basis-1/2" />
        <LayersPanel className="min-h-0 flex-1 basis-1/2 border-t border-neutral-200" />
      </aside>
    </>
  );
}

function MobileChrome() {
  const editor = useEditor();
  const panel = useEditorState((s) => s.panel);
  const libraries = FEATURES.flatMap((f) => f.libraries ?? []).sort((a, b) => a.order - b.order);
  const [lastLibrary, setLastLibrary] = useState(libraries[0].id);
  // An open library is the "Tambah" tab.
  const library = libraries.find((l) => l.id === panel)?.id;
  const tab = library ? "add" : MOBILE_TABS.find((t) => t.id === panel)?.id;
  const close = () => editor.setPanel(null);
  return (
    <>
      <TopBar style={{ gridArea: "top" }} />
      <ToolOptionsBar style={{ gridArea: "opts" }} />
      {tab && (
        <section
          style={{ gridArea: "sheet" }}
          className="flex max-h-[48vh] min-h-0 flex-col border-t border-neutral-200 bg-white shadow-[0_-4px_16px_rgba(0,0,0,0.06)]"
          aria-label={MOBILE_TABS.find((t) => t.id === tab)?.label}
        >
          <div className="flex h-9 shrink-0 items-center justify-between border-b border-neutral-200 pl-3 pr-1">
            <span className="text-xs font-semibold">{MOBILE_TABS.find((t) => t.id === tab)?.label}</span>
            <button type="button" aria-label="Tutup panel" title="Tutup panel" onClick={close} className="grid size-7 place-items-center rounded-md text-ink/60 hover:bg-neutral-100">
              <X className="size-4" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {tab === "tools" && <ToolRail horizontal onPicked={close} />}
            {tab === "layers" && <LayersPanel bare />}
            {tab === "props" && <PropertiesPanel bare />}
            {library && (
              <>
                <div className="flex gap-1 overflow-x-auto border-b border-neutral-200 px-2 py-1.5" role="tablist" aria-label="Pustaka">
                  {libraries.map((l) => (
                    <button
                      key={l.id} type="button" role="tab" aria-selected={l.id === library}
                      onClick={() => { setLastLibrary(l.id); editor.setPanel(l.id); }}
                      className={cx(
                        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs",
                        l.id === library ? "bg-jade-50 font-semibold text-jade-700" : "text-ink/70 hover:bg-neutral-100",
                      )}
                    >
                      <l.icon className="size-3.5" /> {l.label}
                    </button>
                  ))}
                </div>
                <LibraryHost bare library={library} onClose={close} />
              </>
            )}
          </div>
        </section>
      )}
      <nav style={{ gridArea: "tabs" }} className="grid grid-cols-4 border-t border-neutral-200 bg-white" aria-label="Panel editor">
        {MOBILE_TABS.map((t) => (
          <button
            key={t.id} type="button" aria-pressed={tab === t.id}
            onClick={() => editor.setPanel(tab === t.id ? null : t.id === "add" ? lastLibrary : t.id)}
            className={cx(
              "flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium",
              tab === t.id ? "text-jade-700" : "text-ink/60",
            )}
          >
            <t.icon className="size-5" />
            {t.label}
          </button>
        ))}
      </nav>
    </>
  );
}

function Toast() {
  const editor = useEditor();
  const [msg, setMsg] = useState<EditorMessage | null>(null);
  useEffect(() => editor.on("message", () => setMsg(editor.message)), [editor]);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), msg.tone === "error" ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [msg]);
  if (!msg) return null;
  return (
    <div style={{ gridArea: "canvas" }} className="pointer-events-none z-20 flex items-end justify-center p-4">
      <div
        role={msg.tone === "error" ? "alert" : "status"}
        className={cx(
          "pointer-events-auto flex max-w-md items-start gap-2 rounded-lg px-3 py-2 text-xs shadow-lg",
          msg.tone === "error" ? "bg-coral-600 text-white" : "bg-neutral-900 text-white",
        )}
      >
        <span className="min-w-0 flex-1">{msg.text}</span>
        <button type="button" aria-label="Tutup pesan" onClick={() => setMsg(null)} className="shrink-0 opacity-80 hover:opacity-100">
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  );
}
