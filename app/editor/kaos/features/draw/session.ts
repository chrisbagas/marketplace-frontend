import type { DesignEditor } from "../../engine/editor";
import { regionBounds, type Pt } from "../../engine/region";
import type { StrokeOp } from "../../engine/strokes";
import { beginMaskStroke, hasMask } from "../mask/api";
import { createPaintLayer, ensureMask, inkSpace, paintTargetOf, regionInOps } from "./layers";
import { PaintLayer } from "./PaintLayer";
import { hitLayer } from "./sample";
import { paintSettings } from "./settings";

export interface PaintSession {
  /** `width` = pen pressure factor, when the stroke started with one. */
  move(p: Pt, width?: number): void;
  end(commit: boolean): void;
}

const explained = new WeakSet<DesignEditor>();

/** Starts painting or erasing at `p` on whatever is targeted; null (with a message) when nothing can be. */
export function beginPaint(editor: DesignEditor, tool: "brush" | "eraser", p: Pt, width?: number): PaintSession | null {
  const before = editor.selected().map((o) => editor.idOf(o));
  const { size } = paintSettings(editor)[tool];
  if (tool === "eraser" && editor.paintTarget === "layer") aimEraser(editor, p, size);
  const session = beginOnTarget(editor, tool, p, width);
  if (!session) return null;
  const touched = regionProbe(editor, p, size);
  return {
    move(to, w) {
      touched?.add(to);
      session.move(to, w);
    },
    end(commit) {
      const missed = touched?.missed();
      session.end(commit && !missed);
      if (!commit || missed) editor.select(before);
      if (commit && missed) editor.flash("Hanya bagian di dalam seleksi yang bisa diubah. Tekan Esc untuk melepas seleksi.");
    },
  };
}

/** Pressing on other artwork, away from the selected layer, erases that artwork instead. */
function aimEraser(editor: DesignEditor, { x, y }: Pt, size: number) {
  const [obj, more] = editor.selected();
  if (obj && !more && !(obj instanceof PaintLayer && obj.empty)) {
    const b = obj.getBoundingRect(), r = size / 2;
    if (x > b.left - r && y > b.top - r && x < b.left + b.width + r && y < b.top + b.height + r) return;
  }
  const hit = hitLayer(editor, { x, y });
  if (hit) editor.select([editor.idOf(hit.layer)]);
}

/** Follows whether a stroke comes near the pixel selection; undefined without one. */
function regionProbe({ region }: DesignEditor, { x, y }: Pt, size: number) {
  if (!region) return;
  const b = regionBounds(region), r = size / 2;
  let x0 = x, y0 = y, x1 = x, y1 = y;
  return {
    add(p: Pt) {
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
    },
    missed: () => x1 + r <= b.x || y1 + r <= b.y || x0 - r >= b.x + b.w || y0 - r >= b.y + b.h,
  };
}

function beginOnTarget(editor: DesignEditor, tool: "brush" | "eraser", p: Pt, width?: number): PaintSession | null {
  const target = paintTargetOf(editor, tool);
  if (target.kind === "none") {
    editor.flash(target.reason);
    return null;
  }
  const { size, hardness, opacity } = paintSettings(editor)[tool];
  if (target.kind === "layer") {
    if (tool === "eraser" && target.obj.empty) {
      editor.flash("Lapisan ini masih kosong.");
      return null;
    }
    return paintOnLayer(editor, target.obj, tool, p, width);
  }
  if (target.kind === "new") {
    const layer = createPaintLayer(editor);
    const session = paintOnLayer(editor, layer, tool, p, width);
    return session && {
      move: session.move,
      end(commit) {
        session.end(commit);
        if (layer.empty) editor.canvas.remove(layer);
      },
    };
  }

  const { obj, mode, viaEraser } = target;
  const isNew = viaEraser && !hasMask(obj);
  if (viaEraser) ensureMask(editor, obj);
  const dropMask = () => { if (isNew) editor.update(obj, { clipPath: undefined, kkMask: undefined }); };
  const stroke = beginMaskStroke(editor, obj, { mode, diameter: size, hardness: hardness / 100, opacity: opacity / 100 }, p);
  if (!stroke) {
    dropMask();
    editor.flash("Lapisan ini terlalu pipih untuk dihapus.");
    return null;
  }
  return {
    move: stroke.move,
    end(commit) {
      stroke.end(commit);
      if (!commit) dropMask();
      else if (viaEraser && !explained.has(editor)) {
        explained.add(editor);
        editor.flash("Bagian yang dihapus hanya disembunyikan lewat masker lapisan, jadi bisa dimunculkan lagi kapan saja.");
      }
    },
  };
}

function paintOnLayer(editor: DesignEditor, layer: PaintLayer, tool: "brush" | "eraser", p: Pt, width?: number): PaintSession | null {
  const space = inkSpace(layer);
  if (!space) {
    editor.flash("Lapisan ini terlalu pipih untuk dilukis.");
    return null;
  }
  const settings = paintSettings(editor);
  const { size, hardness, opacity } = settings[tool];
  const { x, y } = space.toOp(p);
  const op: StrokeOp = {
    kind: "stroke", mode: tool === "eraser" ? "remove" : "add", color: tool === "eraser" ? "#000000" : settings.fg,
    diameter: size, hardness: hardness / 100, opacity: opacity / 100, toLayer: space.toLayer, points: [x, y],
    ...(width !== undefined && { widths: [width] }),
    ...(editor.region && { clip: regionInOps(editor.region, space.toOp) }),
  };
  const { area } = editor;
  layer.begin(op, { x0: area.x, y0: area.y, x1: area.x + area.w, y1: area.y + area.h });
  editor.canvas.requestRenderAll();
  return {
    move(to, w) {
      const q = space.toOp(to);
      op.points.push(q.x, q.y);
      op.widths?.push(w ?? 1);
      layer.extend();
      editor.canvas.requestRenderAll();
    },
    end(commit) {
      // Zoomed in, details smaller than a scene pixel are intended.
      const painted = layer.end(commit, Math.min(0.1, 0.3 / editor.zoom));
      editor.touch();
      if (painted) editor.commit("Lukis");
    },
  };
}
