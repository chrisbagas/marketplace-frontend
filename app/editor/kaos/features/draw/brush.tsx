"use client";

import type { DesignEditor } from "../../engine/editor";
import { meta } from "../../engine/editor";
import type { ToolContext, ToolDef } from "../../engine/feature";
import { isTypingTarget } from "../../engine/keys";
import { bindToolPointer } from "../../engine/pointer";
import { useEditorState, useSelection } from "../../engine/react";
import type { Pt } from "../../engine/region";
import { ColorPicker } from "../../ui/kit/ColorPicker";
import { NumberField } from "../../ui/kit/controls";
import { Eraser, Lock, Paintbrush, Plus } from "../../ui/kit/icons";
import { newPaintLayer, setForeground } from "./api";
import { paintTargetOf, type PaintTarget } from "./layers";
import { sampleColor } from "./sample";
import { beginPaint, type PaintSession } from "./session";
import { MAX_SIZE, paintSettings, setPaintSettings, usePaintSettings, type BrushSettings } from "./settings";
import { Trail } from "./trail";

type BrushTool = "brush" | "eraser";

const activateBrush = (tool: BrushTool) => ({ editor }: ToolContext) => {
  const { canvas } = editor;
  let hover: Pt | undefined;
  let press: { session: PaintSession; trail: Trail; anchor?: Pt; axis?: "x" | "y" } | undefined;
  let picking = false;
  let alt = false;
  /** Where the last stroke ended: Shift+click draws a straight line from there. */
  let last: Pt | undefined;

  const active = canvas.getActiveObject();
  if (active && "exitEditing" in active && editor.isEditingText()) (active.exitEditing as () => void)();

  const pick = (p: Pt) => {
    const color = sampleColor(editor, p);
    if (color) setForeground(editor, color);
  };
  const pressure = (e: PointerEvent) => (e.pointerType === "pen" && e.pressure > 0 ? 0.1 + 0.9 * e.pressure : undefined);
  const finish = (commit: boolean) => {
    const done = press;
    press = undefined;
    picking = false;
    if (!done) return;
    if (commit) {
      done.trail.finish();
      last = done.trail.current;
    }
    done.session.end(commit);
  };

  const unbind = bindToolPointer(editor, {
    cursor: "none",
    down(p, e) {
      hover = p;
      if (tool === "brush" && e.altKey) {
        picking = true;
        pick(p);
        return;
      }
      const from = e.shiftKey && last ? last : p;
      const width = pressure(e);
      const session = beginPaint(editor, tool, from, width);
      if (!session) return false;
      const trail = new Trail(from, width, editor.zoom, session.move);
      if (from !== p) trail.line(p, width);
      press = { session, trail, anchor: e.shiftKey ? p : undefined };
      canvas.renderOverlays();
    },
    drag(p, e) {
      hover = p;
      if (picking) pick(p);
      if (!press) return;
      const { trail } = press;
      if (!e.shiftKey) {
        press.anchor = press.axis = undefined;
        trail.add(p, pressure(e));
        return;
      }
      // Shift keeps the line horizontal or vertical from where it was pressed.
      const anchor = (press.anchor ??= trail.current);
      const dx = p.x - anchor.x, dy = p.y - anchor.y;
      if (!press.axis) {
        if (Math.hypot(dx, dy) * editor.zoom < 4) return;
        press.axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
      }
      trail.line(press.axis === "x" ? { x: p.x, y: anchor.y } : { x: anchor.x, y: p.y }, pressure(e));
    },
    up: () => finish(true),
    cancel: () => finish(false),
    hover(p, e) {
      hover = p;
      alt = !!e?.altKey;
      canvas.renderOverlays();
    },
  });

  const removeCursor = editor.addOverlay((ctx) => {
    if (!hover || editor.panning) return;
    drawCursor(ctx, hover, paintSettings(editor)[tool], editor.zoom, tool === "brush" && (alt || picking) && !press);
  });
  const onAlt = (e: KeyboardEvent) => {
    if (e.key !== "Alt" || tool !== "brush" || isTypingTarget(e.target)) return;
    // Otherwise Windows moves the focus to the browser menu.
    e.preventDefault();
    alt = e.type === "keydown";
    canvas.renderOverlays();
  };
  window.addEventListener("keydown", onAlt);
  window.addEventListener("keyup", onAlt);
  const offSide = editor.on("side", () => { last = undefined; });
  return () => {
    unbind();
    removeCursor();
    offSide();
    window.removeEventListener("keydown", onAlt);
    window.removeEventListener("keyup", onAlt);
  };
};

/** Outer ring = brush size, dashed inner ring = the part with full strength; a cross for tiny brushes and colour picking. */
function drawCursor(ctx: CanvasRenderingContext2D, { x, y }: Pt, { size, hardness }: BrushSettings, zoom: number, picking: boolean) {
  const r = size / 2, px = 1 / zoom;
  const outline = (dash: number[] = []) => {
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(0,0,0,0.65)";
    ctx.lineWidth = 3 * px;
    ctx.stroke();
    ctx.setLineDash(dash);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1.25 * px;
    ctx.stroke();
  };
  if (picking || r < 4 * px) {
    ctx.beginPath();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.moveTo(x + dx * 4 * px, y + dy * 4 * px);
      ctx.lineTo(x + dx * 10 * px, y + dy * 10 * px);
    }
    outline();
    if (picking) return;
  }
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  outline();
  if (hardness < 100 && (r * hardness) / 100 > 3 * px) {
    ctx.beginPath();
    ctx.arc(x, y, (r * hardness) / 100, 0, Math.PI * 2);
    outline([3 * px, 3 * px]);
  }
}

function describe(target: PaintTarget, tool: BrushTool) {
  if (target.kind === "none") return { label: "", name: target.reason };
  if (target.kind === "new") return { label: "Melukis di:", name: "lapisan lukis baru" };
  const name = meta(target.obj).kkName ?? "";
  if (target.kind === "layer") return { label: tool === "brush" ? "Melukis di:" : "Menghapus di:", name };
  return { label: target.viaEraser ? "Menghapus di:" : "Melukis masker:", name };
}

function BrushOptions({ editor, tool }: { editor: DesignEditor; tool: BrushTool }) {
  const settings = usePaintSettings(editor);
  // Both make the bar follow the selection and the mask target.
  useSelection();
  useEditorState((s) => s.paintTarget);
  const target = paintTargetOf(editor, tool);
  const { label, name } = describe(target, tool);
  const { size, hardness, opacity } = settings[tool];
  const change = (patch: Partial<BrushSettings>) => setPaintSettings(editor, { [tool]: { ...settings[tool], ...patch } });
  return (
    <>
      <span className="flex min-w-0 max-w-64 shrink-0 items-center gap-1 rounded-md bg-jade-50 px-2 py-1 text-xs text-jade-800" role="status">
        {target.kind === "none" && target.locked && <Lock aria-hidden className="size-3 shrink-0" />}
        <span className="shrink-0">{label}</span>
        <strong className="truncate font-semibold" title={name}>{name}</strong>
      </span>
      {tool === "brush" && target.kind !== "mask" && (
        <ColorPicker label="Warna kuas" hideLabel className="shrink-0" value={settings.fg}
          onChange={(value) => { if (typeof value === "string") setForeground(editor, value); }} />
      )}
      <NumberField label="Ukuran" className="w-28 shrink-0" value={size} min={1} max={MAX_SIZE} unit="px" onChange={(value) => change({ size: value })} />
      <NumberField label="Kekerasan" className="w-32 shrink-0" value={hardness} min={0} max={100} unit="%" onChange={(value) => change({ hardness: value })} />
      <NumberField label="Opasitas" className="w-28 shrink-0" value={opacity} min={1} max={100} unit="%" onChange={(value) => change({ opacity: value })} />
      {tool === "brush" && (
        <button type="button" className="btn-secondary btn-sm inline-flex shrink-0 items-center gap-1" title="Buat lapisan lukis kosong di atas lapisan ini"
          onClick={() => newPaintLayer(editor)}>
          <Plus aria-hidden className="size-3.5" /> Lapisan baru
        </button>
      )}
    </>
  );
}

export const brushTool: ToolDef = {
  id: "brush", label: "Kuas", icon: Paintbrush, shortcut: "B", order: 30, hideHandles: true,
  hint: "Lukis di lapisan terpilih. Shift+klik: garis lurus dari titik terakhir · Alt+klik: ambil warna · [ dan ]: ukuran",
  activate: activateBrush("brush"),
  Options: ({ editor }) => <BrushOptions editor={editor} tool="brush" />,
};

export const eraserTool: ToolDef = {
  id: "eraser", label: "Penghapus", icon: Eraser, shortcut: "E", order: 31, hideHandles: true,
  hint: "Hapus lukisan. Pada gambar, teks, dan bentuk, bagian yang dihapus disembunyikan lewat masker",
  activate: activateBrush("eraser"),
  Options: ({ editor }) => <BrushOptions editor={editor} tool="eraser" />,
};

/** [ and ] change the size in steps that grow with it, Shift+[ and ] the hardness. */
export function stepBrush(editor: DesignEditor, key: "size" | "hardness", direction: 1 | -1) {
  const tool = editor.tool;
  if (tool !== "brush" && tool !== "eraser") return false;
  const settings = paintSettings(editor)[tool];
  if (key === "hardness") {
    setPaintSettings(editor, { [tool]: { ...settings, hardness: Math.min(100, Math.max(0, settings.hardness + 25 * direction)) } });
    return;
  }
  const { size } = settings;
  const reach = direction < 0 ? size - 0.01 : size;
  const step = reach < 10 ? 1 : reach < 50 ? 5 : reach < 100 ? 10 : 25;
  const next = direction > 0 ? (Math.floor(size / step) + 1) * step : (Math.ceil(size / step) - 1) * step;
  setPaintSettings(editor, { [tool]: { ...settings, size: Math.min(MAX_SIZE, Math.max(1, next)) } });
}
