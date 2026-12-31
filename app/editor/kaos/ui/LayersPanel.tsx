"use client";

import {
  useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Group as FabricGroup } from "fabric";
import { useEditor, useEditorState } from "../engine/react";
import type { LayerInfo, LayerKind } from "../engine/types";
import { LayerAppearance, blendLabel } from "../features/core/LayerAppearance";
import { selectionFromLayer } from "../features/select/api";
import { KKText, editText } from "../features/text/model";
import { OutsideHint } from "./OutsideHint";
import { IconButton, cx } from "./kit/controls";
import {
  Brush, ChevronsDown, ChevronsUp, Copy, Ellipsis, Eye, EyeOff, Group, ImageIcon, Layers, Link, Lock, LockOpen,
  Shapes, Sticker, Trash2, TriangleAlert, TypeIcon, Ungroup, ArrowDown, ArrowUp, GripVertical,
} from "./kit/icons";

const KIND: Record<LayerKind, { label: string; icon: typeof Layers }> = {
  image: { label: "Gambar", icon: ImageIcon },
  text: { label: "Teks", icon: TypeIcon },
  shape: { label: "Bentuk", icon: Shapes },
  element: { label: "Elemen", icon: Sticker },
  drawing: { label: "Lukisan", icon: Brush },
  group: { label: "Grup", icon: Group },
};

// Mid-grey, so both white and black artwork shows.
const CHECKER = {
  backgroundColor: "#8c8c8c",
  backgroundImage: "conic-gradient(#7a7a7a 25%, transparent 0 50%, #7a7a7a 0 75%, transparent 0)",
  backgroundSize: "8px 8px",
};

type Menu = { ids: string[]; x: number; y: number };
type Drop = { id: string; pos: "before" | "after" };

/**
 * Layers, top-most first, laid out as in Photoshop: blend mode and opacity on top, the list
 * (select, rename, hide, lock, drag to reorder, context menu), actions at the bottom.
 */
export function LayersPanel({ className, bare }: { className?: string; bare?: boolean }) {
  const editor = useEditor();
  const layers = useEditorState((s) => s.layers);
  const selectedIds = useEditorState((s) => s.selectedIds);
  const anchor = useRef<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const suppressClick = useRef(false);
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const selected = new Set(selectedIds);

  /**
   * Pointer-driven reorder (mouse, pen and touch). Mouse drags from anywhere on the row; touch
   * and pen only from the grip, so swiping the list still scrolls it. Esc, Ctrl+Z and dropping
   * outside the panel cancel it.
   */
  function startDrag(e: ReactPointerEvent, id: string, fromGrip: boolean) {
    if (e.button !== 0 || renaming) return;
    if (!fromGrip && e.pointerType !== "mouse") return;
    if (fromGrip) {
      e.stopPropagation();
      e.preventDefault();
    }
    const pointer = e.pointerId;
    const startY = e.clientY;
    let active = false;
    let cancelled = false;
    let target: Drop | null = null;
    const key = (ev: KeyboardEvent) => {
      if (!active) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (ev.key !== "Escape" && !((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z")) return;
      cancelled = true;
      setDragId(null);
      setDrop(null);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer || cancelled) return;
      if (!active) {
        if (Math.abs(ev.clientY - startY) < 4) return;
        active = true;
        setDragId(id);
      }
      ev.preventDefault();
      const list = listRef.current;
      if (!list) return;
      target = null;
      const panel = list.closest("section")!.getBoundingClientRect();
      if (ev.clientX < panel.left || ev.clientX > panel.right || ev.clientY < panel.top || ev.clientY > panel.bottom) {
        setDrop(null);
        return;
      }
      const box = list.getBoundingClientRect();
      if (ev.clientY < box.top + 24) list.scrollTop -= 8;
      else if (ev.clientY > box.bottom - 24) list.scrollTop += 8;
      const rows = [...list.querySelectorAll<HTMLElement>("[data-layer-id]")];
      for (const row of rows) {
        const r = row.getBoundingClientRect();
        if (ev.clientY < r.bottom) {
          target = { id: row.dataset.layerId!, pos: ev.clientY < r.top + r.height / 2 ? "before" : "after" };
          break;
        }
      }
      if (!target && rows.length) target = { id: rows.at(-1)!.dataset.layerId!, pos: "after" };
      setDrop(target);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", key, true);
      if (active) {
        // The click that follows a drag must not change the selection.
        suppressClick.current = true;
        setTimeout(() => { suppressClick.current = false; }, 0);
        if (target && !cancelled && ev.type === "pointerup") dropAt(id, target);
      }
      setDragId(null);
      setDrop(null);
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("keydown", key, true);
  }

  function click(e: ReactMouseEvent, id: string) {
    if (suppressClick.current) return;
    if (!layers.find((l) => l.id === id)?.visible) {
      editor.flash("Lapisan tersembunyi. Klik ikon mata untuk menampilkannya.");
      return;
    }
    if (e.shiftKey && anchor.current && layers.some((l) => l.id === anchor.current)) {
      const a = layers.findIndex((l) => l.id === anchor.current);
      const b = layers.findIndex((l) => l.id === id);
      const [from, to] = a < b ? [a, b] : [b, a];
      editor.select(layers.slice(from, to + 1).map((l) => l.id));
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      editor.select(selected.has(id) ? selectedIds.filter((s) => s !== id) : [...selectedIds, id]);
    } else {
      editor.select([id]);
    }
    anchor.current = id;
  }

  /** The thumbnail makes the layer itself (not its mask) the paint target; Ctrl+click selects its pixels. */
  function clickThumbnail(e: ReactMouseEvent, layer: LayerInfo) {
    e.stopPropagation();
    if (suppressClick.current) return;
    const obj = editor.find(layer.id);
    if ((e.ctrlKey || e.metaKey) && obj) {
      selectionFromLayer(editor, obj);
      return;
    }
    click(e, layer.id);
    if (!e.shiftKey && layer.visible) editor.setPaintTarget("layer");
  }

  function openMenu(e: ReactMouseEvent, id: string) {
    e.preventDefault();
    const ids = selected.has(id) ? selectedIds : [id];
    if (!selected.has(id)) editor.select([id]);
    // A click made with the keyboard has no position.
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    setMenu(e.clientX || e.clientY ? { ids, x: e.clientX, y: e.clientY } : { ids, x: left, y: bottom });
  }

  function dropAt(id: string, target: Drop) {
    const list = layersRef.current;
    const from = list.findIndex((l) => l.id === id);
    let to = list.findIndex((l) => l.id === target.id) + (target.pos === "after" ? 1 : 0);
    if (from < to) to -= 1;
    if (from >= 0 && to !== from) editor.reorder(id, to);
  }

  const none = selectedIds.length === 0;
  const lockedCount = layers.filter((l) => l.locked && selected.has(l.id)).length;
  const allLocked = !none && lockedCount === selectedIds.length;

  return (
    <section aria-label="Lapisan" className={cx("flex min-h-0 flex-col bg-white", className)}>
      {!bare && (
        <div className="flex h-8 shrink-0 items-center gap-1.5 px-3">
          <h2 className="text-xs font-semibold">Lapisan</h2>
          <span className="text-[11px] text-ink/45">{layers.length}</span>
        </div>
      )}
      <LayerAppearance editor={editor} />
      {layers.length === 0 ? (
        <p className="min-h-0 flex-1 overflow-y-auto px-4 py-5 text-center text-xs leading-5 text-ink/55">
          Belum ada lapisan. Tulis dengan alat Teks (T), lukis dengan Kuas (B), atau tambahkan gambar lewat Unggah.
        </p>
      ) : (
        <ul
          ref={listRef} role="listbox" aria-label="Daftar lapisan" aria-multiselectable
          className="min-h-0 flex-1 overflow-y-auto py-1"
          onClick={(e) => { if (e.target === e.currentTarget && !suppressClick.current) editor.select([]); }}
        >
          {layers.map((l, i) => (
            <Row
              key={l.id} layer={l} selected={selected.has(l.id)} renaming={renaming === l.id}
              clipBase={!!layers[i - 1]?.clipped && !l.clipped}
              drop={drop?.id === l.id ? drop.pos : null} dragging={dragId === l.id}
              onClick={(e) => click(e, l.id)}
              onMenu={(e) => openMenu(e, l.id)}
              onThumbnail={(e) => clickThumbnail(e, l)}
              onRename={(name) => { if (name !== null) editor.rename(l.id, name); setRenaming(null); }}
              onStartRename={() => setRenaming(l.id)}
              onDragStart={(e, fromGrip) => startDrag(e, l.id, fromGrip)}
            />
          ))}
        </ul>
      )}
      {/* On phones the options bar above the canvas already shows it. */}
      {!bare && <OutsideHint className="shrink-0 border-t border-neutral-200 bg-neutral-50 px-2 py-1.5" />}
      <div role="toolbar" aria-label="Tindakan lapisan" className={cx("flex shrink-0 items-center justify-center gap-1 border-t border-neutral-200 bg-white px-2 py-1", bare && "sticky bottom-0")}>
        {editor.features.map((f) => f.LayerFooter && <f.LayerFooter key={f.id} editor={editor} />)}
        <IconButton
          label={lockedCount ? "Kelompokkan — ada lapisan terkunci" : "Kelompokkan"} shortcut="Ctrl+G" icon={Group}
          disabled={selectedIds.length < 2 || lockedCount > 0} onClick={() => editor.group()}
        />
        <IconButton label="Duplikat" shortcut="Ctrl+J" icon={Copy} disabled={none} onClick={() => editor.duplicate()} />
        <IconButton
          label={allLocked ? "Hapus — lapisan terkunci" : "Hapus"} shortcut="Del" icon={Trash2}
          disabled={none || allLocked} onClick={() => editor.remove()}
        />
      </div>
      {menu && <LayerMenu menu={menu} onClose={() => setMenu(null)} />}
    </section>
  );
}

function Row({ layer: l, selected, renaming, clipBase, drop, dragging, onClick, onThumbnail, onMenu, onRename, onStartRename, onDragStart }: {
  layer: LayerInfo; selected: boolean; renaming: boolean; clipBase: boolean; drop: Drop["pos"] | null; dragging: boolean;
  onClick(e: ReactMouseEvent): void; onThumbnail(e: ReactMouseEvent): void; onMenu(e: ReactMouseEvent): void; onRename(name: string | null): void; onStartRename(): void;
  onDragStart(e: ReactPointerEvent, fromGrip: boolean): void;
}) {
  const editor = useEditor();
  const kind = KIND[l.kind];
  const place = useEditorState(() => {
    const obj = editor.find(l.id);
    return obj ? editor.outsidePrint(obj) : "inside";
  });
  const targeted = useEditorState((s) => l.hasMask && s.paintTarget === "layer" && s.selectedIds.length === 1 && s.selectedIds[0] === l.id);
  const details = [kind.label, l.opacity < 1 ? `${Math.round(l.opacity * 100)}%` : null, l.blend !== "normal" ? blendLabel(l.blend) : null]
    .filter(Boolean).join(" · ");
  return (
    <li
      role="option" aria-selected={selected} data-layer-id={l.id}
      onClick={onClick} onContextMenu={onMenu}
      onPointerDown={(e) => onDragStart(e, false)}
      className={cx(
        "group relative flex h-11 cursor-default select-none items-center gap-1.5 pl-0.5 pr-1 text-xs",
        selected ? "bg-jade-50" : "hover:bg-neutral-50",
        dragging && "opacity-40",
        !l.visible && "text-ink/45",
      )}
    >
      {drop && <span aria-hidden className={cx("absolute inset-x-1 h-0.5 rounded bg-jade-600", drop === "before" ? "top-0" : "bottom-0")} />}
      {selected && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-jade-600" />}
      <span
        aria-hidden title="Seret untuk mengubah urutan"
        onPointerDown={(e) => onDragStart(e, true)}
        className="grid h-full w-5 shrink-0 cursor-grab touch-none place-items-center text-ink/30 hover:text-ink/60 active:cursor-grabbing"
      >
        <GripVertical className="size-3.5" />
      </span>
      {l.clipped && <Link aria-label="Dijepit ke lapisan di bawahnya" className="size-3 shrink-0 text-ink/45" />}
      <button
        type="button" aria-label={`Lapisan ${l.name}`} onClick={onThumbnail}
        title={`Klik: pilih lapisan${l.hasMask ? " (bukan maskernya)" : ""}\nCtrl+klik: seleksi bentuknya${l.kind === "text" ? "\nKlik dua kali: edit teks" : ""}`}
        onDoubleClick={() => { const obj = editor.find(l.id); if (obj instanceof KKText) editText(editor, obj); }}
        className={cx(
          "relative grid size-8 shrink-0 place-items-center overflow-hidden rounded border",
          targeted ? "border-white outline outline-2 outline-jade-600" : clipBase ? "border-jade-600" : "border-neutral-300 hover:border-jade-600",
        )}
        style={CHECKER}
      >
        {l.thumbnail
          ? <img src={l.thumbnail} alt="" className={cx("max-h-full max-w-full object-contain", !l.visible && "opacity-40")} draggable={false} />
          : <kind.icon className="size-4 text-white" />}
      </button>
      {editor.features.map((f) => f.LayerBadge && <f.LayerBadge key={f.id} editor={editor} layer={l} />)}
      <span className="min-w-0 flex-1">
        {renaming ? (
          <RenameInput initial={l.name} onDone={onRename} />
        ) : (
          <span className="block truncate font-medium" title={`${l.name} — klik dua kali untuk mengganti nama`} onDoubleClick={onStartRename}>{l.name}</span>
        )}
        <span className="flex items-center gap-1 text-[10px] leading-3 text-ink/50">
          <kind.icon aria-hidden className="size-2.5 shrink-0" />
          <span className="truncate">{details}</span>
        </span>
      </span>
      {place !== "inside" && (
        <span
          role="img" aria-label={place === "outside" ? "Di luar area cetak" : "Sebagian di luar area cetak"}
          title={place === "outside" ? "Di luar area cetak: tidak terlihat dan tidak tercetak" : "Sebagian di luar area cetak: bagian itu terpotong"}
          className={cx("shrink-0", place === "outside" ? "text-coral-600" : "text-sun-600")}
        >
          <TriangleAlert className="size-3.5" />
        </span>
      )}
      {l.dpi !== undefined && l.dpi < 300 && (
        <span
          title={`Resolusi cetak ${l.dpi} DPI${l.dpi < 150 ? " — akan terlihat pecah. Perkecil atau pakai gambar lebih besar." : " — cukup, ideal 300 DPI."}`}
          className={cx("shrink-0 rounded px-1 text-[10px] font-semibold tabular-nums", l.dpi < 150 ? "bg-coral-100 text-coral-600" : "bg-sun-100 text-sun-600")}
        >
          {l.dpi} DPI
        </span>
      )}
      <span className={cx("flex shrink-0 items-center", !selected && "md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100", (!l.visible || l.locked) && "md:opacity-100")}>
        <button
          type="button" aria-label={l.visible ? `Sembunyikan ${l.name}` : `Tampilkan ${l.name}`} title={l.visible ? "Sembunyikan" : "Tampilkan"}
          aria-pressed={!l.visible}
          onClick={(e) => { e.stopPropagation(); editor.setVisible(l.id, !l.visible); }}
          className="grid size-6 place-items-center rounded text-ink/55 hover:bg-neutral-200/60 hover:text-ink"
        >
          {l.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
        </button>
        <button
          type="button" aria-label={l.locked ? `Buka kunci ${l.name}` : `Kunci ${l.name}`} title={l.locked ? "Buka kunci" : "Kunci"}
          aria-pressed={l.locked}
          onClick={(e) => { e.stopPropagation(); editor.setLocked(l.id, !l.locked); }}
          className={cx("grid size-6 place-items-center rounded hover:bg-neutral-200/60 hover:text-ink", l.locked ? "text-ink/80" : "text-ink/55")}
        >
          {l.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
        </button>
        <button
          type="button" aria-label={`Menu ${l.name}`} title="Menu lapisan"
          onClick={(e) => { e.stopPropagation(); onMenu(e); }}
          className="grid size-6 place-items-center rounded text-ink/55 hover:bg-neutral-200/60 hover:text-ink"
        >
          <Ellipsis className="size-3.5" />
        </button>
      </span>
    </li>
  );
}

function RenameInput({ initial, onDone }: { initial: string; onDone(name: string | null): void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => { ref.current?.select(); }, []);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      ref={ref} autoFocus defaultValue={initial} aria-label="Nama lapisan" maxLength={80}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(e.currentTarget.value);
        else if (e.key === "Escape") finish(null);
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
      className="h-6 w-full rounded border border-jade-600 bg-white px-1 text-xs outline-none"
    />
  );
}

function LayerMenu({ menu, onClose }: { menu: Menu; onClose(): void }) {
  const editor = useEditor();
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef(document.activeElement);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });
  const ids = menu.ids;
  const single = ids.length === 1 ? editor.find(ids[0]) : undefined;
  const lockedCount = ids.filter((id) => { const o = editor.find(id); return o && editor.isLocked(o); }).length;
  const actions = single
    ? editor.features.flatMap((f) => f.layerActions ?? []).filter((a) => a.appliesTo(single)).sort((a, b) => a.order - b.order)
    : [];

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const m = 8;
    setPos({
      left: Math.max(m, Math.min(menu.x, window.innerWidth - el.offsetWidth - m)),
      top: Math.max(m, Math.min(menu.y, window.innerHeight - el.offsetHeight - m)),
    });
    el.focus();
  }, [menu.x, menu.y]);

  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  function keyDown(e: ReactKeyboardEvent) {
    // The editor's shortcuts would change the layer behind the menu.
    e.stopPropagation();
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      onClose();
      if (opener.current instanceof HTMLElement) opener.current.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = [...ref.current!.querySelectorAll<HTMLElement>("[role=menuitem]:enabled")];
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next = e.key === "ArrowDown" ? i + 1 : i < 0 ? -1 : i - 1;
      items.at(next % items.length)!.focus();
    }
  }

  const item = (label: string, Icon: typeof Layers, run: () => void, shortcut?: string, disabled?: boolean) => (
    <button
      key={label} type="button" role="menuitem" disabled={disabled}
      onClick={() => { onClose(); run(); }}
      className="flex h-7 w-full items-center gap-2 rounded px-2 text-left text-xs outline-none hover:bg-neutral-100 focus-visible:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent"
    >
      <Icon className="size-3.5 shrink-0 text-ink/60" />
      <span className="flex-1">{label}</span>
      {shortcut && <span className="text-[10px] text-ink/40">{shortcut}</span>}
    </button>
  );

  return (
    <div
      ref={ref} role="menu" aria-label="Menu lapisan" tabIndex={-1} onKeyDown={keyDown}
      style={{ position: "fixed", ...pos }}
      className="z-[60] w-56 rounded-lg border border-neutral-200 bg-white p-1 shadow-lg outline-none"
    >
      {lockedCount > 0 && (
        <p className="flex items-center gap-1.5 px-2 pb-1 pt-0.5 text-[11px] text-ink/55">
          <Lock className="size-3 shrink-0" />
          {ids.length === 1 ? "Terkunci" : `${lockedCount} terkunci`}: tidak bisa dihapus, dipindah, atau dikelompokkan.
        </p>
      )}
      {item("Duplikat", Copy, () => editor.duplicate(ids), "Ctrl+J")}
      {item("Hapus", Trash2, () => editor.remove(ids), "Del", lockedCount === ids.length)}
      <div className="my-1 border-t border-neutral-200" />
      {item("Kelompokkan", Group, () => editor.group(ids), "Ctrl+G", ids.length < 2 || lockedCount > 0)}
      {item("Pisahkan grup", Ungroup, () => editor.ungroup(ids[0]), "Ctrl+Shift+G", !(single instanceof FabricGroup) || lockedCount > 0)}
      <div className="my-1 border-t border-neutral-200" />
      {item("Naikkan", ArrowUp, () => editor.bringForward(ids), "Ctrl+]")}
      {item("Turunkan", ArrowDown, () => editor.sendBackward(ids), "Ctrl+[")}
      {item("Paling atas", ChevronsUp, () => editor.bringToFront(ids), "Ctrl+Shift+]")}
      {item("Paling bawah", ChevronsDown, () => editor.sendToBack(ids), "Ctrl+Shift+[")}
      {actions.length > 0 && <div className="my-1 border-t border-neutral-200" />}
      {actions.map((a) => (
        <button
          key={a.id} type="button" role="menuitem"
          onClick={() => { onClose(); a.run(editor, single!); }}
          className="flex h-7 w-full items-center rounded px-2 text-left text-xs outline-none hover:bg-neutral-100 focus-visible:bg-neutral-100"
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}
