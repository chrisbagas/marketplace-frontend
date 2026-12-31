import { Point, type FabricObject } from "fabric";
import type { DesignEditor } from "../../engine/editor";
import type { ToolContext } from "../../engine/feature";
import { isTypingTarget } from "../../engine/keys";
import { bindToolPointer } from "../../engine/pointer";
import { mapRegion, regionBounds, type Pt, type Region } from "../../engine/region";
import { touches } from "../mask/api";
import {
  SCENE_BOX, combineRegions, isBackdrop, outlineRings, rectRing, regionContains, smoothRing, wandRegion, type RegionOp,
} from "./api";
import { selectionView } from "./ants";
import { closeCursor, moveCursor, opCursor } from "./cursors";
import { getSettings, onSettings, setSettings } from "./settings";

/** Screen px a press may wander and still be a click. */
const CLICK_SLOP = 3;
/** Screen px around the first dot that close a polygon. */
const CLOSE_RADIUS = { mouse: 10, touch: 24 };
/** Ignores the second click of a double-click that already closed a polygon. */
const SETTLE_MS = 350;

/** One press of the pointer, from down to up. */
interface Press {
  start: Pt;
  p: Pt;
  op: RegionOp;
  /** Shift/Alt chose `op`, not the options bar. */
  opByKey: boolean;
  moved: boolean;
  /** Dragging the existing selection instead of drawing. */
  moving: Region | null;
  /** Shift/Alt chose the combine mode at the start, so they only constrain once released. */
  shiftUsed: boolean;
  altUsed: boolean;
  shift: boolean;
  alt: boolean;
  /** One screen px in scene units. */
  px: number;
  touch: boolean;
  client: Pt;
}

interface Shape {
  down?(press: Press): void;
  drag?(press: Press): void;
  /** Returns true when the second click of a double-click must be ignored. */
  up(press: Press): boolean | void;
  /** The press was interrupted; `all` also drops a multi-click selection in progress. */
  cancel?(all: boolean): void;
  hover?(p: Pt | undefined, shift: boolean): void;
  doubleClick?(): void;
  /** Keys that win over the editor's shortcuts; true = handled. */
  key?(e: KeyboardEvent): boolean;
  /** The combine mode of a multi-click selection in progress. */
  pending?(): RegionOp | undefined;
  /** The next click closes the outline. */
  closing?(): boolean;
}

function commitRegion(editor: DesignEditor, region: Region, op: RegionOp) {
  const next = combineRegions(editor.region, { ...region, feather: getSettings().feather }, op, SCENE_BOX);
  editor.setRegion(next);
  if (!next) {
    editor.flash("Tidak ada area yang terseleksi.");
    return;
  }
  // The selection's actions change the selected layer: make that one the selection is on.
  if (editor.selected().some((o) => touches(o, next))) return;
  const { x, y, w, h } = regionBounds(next);
  const open = editor.objects().filter((o) => o.visible && !editor.isLocked(o));
  const hit = layerAt(editor, open, { x: x + w / 2, y: y + h / 2 }) ?? open.findLast((o) => touches(o, next));
  if (hit) editor.select([editor.idOf(hit)]);
  else pickOnlyLayer(editor);
}

/** The topmost of `objects` with artwork at `p`. */
function layerAt({ canvas }: DesignEditor, objects: FabricObject[], p: Pt) {
  const point = new Point(p.x, p.y);
  const { x, y } = point.transform(canvas.viewportTransform);
  return objects.findLast((o) => o.visible && o.containsPoint(point) && !canvas.isTargetTransparent(o, x, y));
}

/** With nothing selected and just one editable layer, selects that. */
function pickOnlyLayer(editor: DesignEditor) {
  if (editor.selected().length) return;
  const open = editor.objects().filter((o) => o.visible && !editor.isLocked(o));
  if (open.length === 1) editor.select([editor.idOf(open[0])]);
}

/** What every selection tool shares: combine modes, moving the selection, cursors, deselecting. */
function bindSelection(editor: DesignEditor, shape: Shape) {
  const { canvas } = editor;
  const view = selectionView(editor);
  let press: Press | undefined;
  let hovered: Pt | undefined;
  let mods = { shift: false, alt: false };
  let settledAt = -SETTLE_MS;
  pickOnlyLayer(editor);

  // Without a selection there is nothing to combine with: Shift and Alt shape the marquee.
  const nextOp = (): RegionOp => {
    if (!editor.region) return "replace";
    if (mods.shift || mods.alt) return mods.shift ? (mods.alt ? "intersect" : "add") : "subtract";
    return getSettings().op;
  };
  const movable = (p: Pt) => {
    const region = editor.region;
    return region && !shape.pending?.() && nextOp() === "replace" && regionContains(region, p) ? region : null;
  };
  const showCursor = () => {
    if (editor.panning) return;
    const p = press?.p ?? hovered;
    const css = shape.closing?.() ? closeCursor
      : press ? (press.moving ? moveCursor : opCursor[press.op])
        : p && movable(p) ? moveCursor : opCursor[shape.pending?.() ?? nextOp()];
    canvas.defaultCursor = css;
    canvas.setCursor(css);
  };
  const track = (e: MouseEvent | KeyboardEvent) => { mods = { shift: e.shiftKey, alt: e.altKey }; };
  const constrain = (g: Press) => {
    g.shiftUsed &&= mods.shift;
    g.altUsed &&= mods.alt;
    g.shift = mods.shift && !g.shiftUsed;
    g.alt = mods.alt && !g.altUsed;
  };
  const abort = (all: boolean) => {
    press = undefined;
    view.setOffset(0, 0);
    if (shape.cancel) shape.cancel(all);
    else view.setDraft(null);
    showCursor();
  };

  const unbind = bindToolPointer(editor, {
    cursor: opCursor[nextOp()],
    down(p, e) {
      if (e.timeStamp - settledAt < SETTLE_MS) return false;
      // The preview hides selections.
      editor.setPreviewMode(false);
      track(e);
      const pending = shape.pending?.();
      const combining = !!editor.region && !pending;
      press = {
        start: p, p, op: pending ?? nextOp(), opByKey: combining && (e.shiftKey || e.altKey), moved: false, moving: movable(p),
        shiftUsed: combining && e.shiftKey, altUsed: combining && e.altKey, shift: false, alt: false,
        px: 1 / editor.zoom, touch: e.pointerType === "touch", client: { x: e.clientX, y: e.clientY },
      };
      constrain(press);
      if (!press.moving) shape.down?.(press);
      showCursor();
    },
    drag(p, e) {
      if (!press) return;
      track(e);
      press.p = p;
      press.moved ||= Math.hypot(e.clientX - press.client.x, e.clientY - press.client.y) > CLICK_SLOP;
      constrain(press);
      if (!press.moving) shape.drag?.(press);
      else if (press.moved) view.setOffset(p.x - press.start.x, p.y - press.start.y);
    },
    up(p, e) {
      const g = press;
      if (!g) return;
      track(e);
      press = undefined;
      hovered = g.p = p;
      constrain(g);
      if (g.moving && g.moved) {
        moveRegion(editor, g.moving, p.x - g.start.x, p.y - g.start.y);
      } else if (shape.up(g)) settledAt = e.timeStamp;
      showCursor();
    },
    cancel: () => abort(false),
    hover(p, e) {
      hovered = p;
      if (e) track(e);
      shape.hover?.(p, mods.shift);
      showCursor();
    },
    doubleClick() {
      shape.doubleClick?.();
      showCursor();
    },
  });

  const onKey = (e: KeyboardEvent) => {
    if (isTypingTarget(e.target)) return;
    if (e.key === "Shift" || e.key === "Alt") {
      track(e);
      // A lone Alt would open the browser menu.
      e.preventDefault();
      if (press) {
        constrain(press);
        if (!press.moving) shape.drag?.(press);
      } else shape.hover?.(hovered, mods.shift);
      showCursor();
      return;
    }
    // In the preview, Escape leaves that first.
    if (e.type !== "keydown" || (e.key === "Escape" && editor.previewMode)) return;
    if (!shape.key?.(e)) return;
    if (press && !shape.pending?.()) press = undefined;
    e.preventDefault();
    e.stopImmediatePropagation();
    showCursor();
  };
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKey, true);
  const offs = [
    onSettings(showCursor),
    editor.on("region", () => {
      // Adding or subtracting ends with the selection it was meant for.
      if (!editor.region) setSettings({ op: "replace" });
      showCursor();
    }),
    editor.on("side", () => {
      abort(true);
      pickOnlyLayer(editor);
    }),
  ];
  return () => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("keyup", onKey, true);
    offs.forEach((off) => off());
    unbind();
    abort(true);
  };
}

/** A click without a drag drops the selection, unless Shift or Alt says to keep it. */
function deselect(editor: DesignEditor, g: Press) {
  if (!g.opByKey) editor.setRegion(null);
}

/** Moves the selection outline, not the artwork. */
export function moveRegion(editor: DesignEditor, region: Region, dx: number, dy: number) {
  const moved = mapRegion(region, (q) => ({ x: q.x + dx, y: q.y + dy }));
  editor.setRegion(combineRegions(null, moved, "replace", SCENE_BOX));
}

function ellipseRing(cx: number, cy: number, rx: number, ry: number): Pt[] {
  // Chords stay within 0.02 scene px of the curve.
  const n = Math.max(16, Math.ceil(Math.PI / Math.acos(1 - 0.02 / Math.max(rx, ry, 1))));
  return Array.from({ length: n }, (_, i) => {
    const a = i * 2 * Math.PI / n;
    return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
  });
}

export const activateMarquee = (ellipse: boolean) => ({ editor }: ToolContext) => {
  const view = selectionView(editor);
  const outline = ({ start, p, shift, alt }: Press) => {
    let dx = p.x - start.x, dy = p.y - start.y;
    if (shift) {
      const size = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * size;
      dy = Math.sign(dy || 1) * size;
    }
    const from = alt ? { x: start.x - dx, y: start.y - dy } : start;
    const x = Math.min(from.x, start.x + dx), y = Math.min(from.y, start.y + dy);
    const w = Math.abs(start.x + dx - from.x), h = Math.abs(start.y + dy - from.y);
    return ellipse ? ellipseRing(x + w / 2, y + h / 2, w / 2, h / 2) : rectRing({ x, y, w, h });
  };
  return bindSelection(editor, {
    drag(g) {
      if (g.moved) view.setDraft({ line: outline(g) }, g.op === "replace");
    },
    up(g) {
      view.setDraft(null);
      if (g.moved) commitRegion(editor, { paths: [outline(g)], feather: 0 }, g.op);
      else deselect(editor, g);
    },
  });
};

export function activateLasso({ editor }: ToolContext) {
  const view = selectionView(editor);
  let trail: Pt[] = [];
  return bindSelection(editor, {
    down(g) { trail = [g.start]; },
    drag(g) {
      const last = trail[trail.length - 1];
      if (Math.hypot(g.p.x - last.x, g.p.y - last.y) < g.px) return;
      trail.push(g.p);
      if (g.moved) view.setDraft({ line: trail, open: true }, g.op === "replace");
    },
    up(g) {
      view.setDraft(null);
      if (!g.moved) deselect(editor, g);
      else if (trail.length > 2) commitRegion(editor, { paths: outlineRings(smoothRing(trail, g.px)), feather: 0 }, g.op);
    },
  });
}

export function activatePolygon({ editor }: ToolContext) {
  const view = selectionView(editor);
  let dots: Pt[] = [];
  let op: RegionOp = "replace";
  let cursor: Pt | undefined;
  let closing = false;
  /** This press placed the first dot; dragging on makes the first line. */
  let fresh = false;

  const draw = () => {
    const line = cursor ? [...dots, closing ? dots[0] : cursor] : dots;
    view.setDraft(dots.length ? { line, open: true, dots, closing } : null, op === "replace");
  };
  const aim = (p: Pt | undefined, shift: boolean, radius: number) => {
    closing = false;
    cursor = p;
    if (p && dots.length) {
      closing = dots.length > 2 && Math.hypot(p.x - dots[0].x, p.y - dots[0].y) * editor.zoom <= radius;
      if (shift && !closing) {
        const last = dots[dots.length - 1];
        const step = Math.PI / 4;
        const angle = Math.round(Math.atan2(p.y - last.y, p.x - last.x) / step) * step;
        const length = (p.x - last.x) * Math.cos(angle) + (p.y - last.y) * Math.sin(angle);
        cursor = { x: last.x + length * Math.cos(angle), y: last.y + length * Math.sin(angle) };
      }
    }
    draw();
  };
  const aimPress = (g: Press) => aim(g.p, g.shift, g.touch ? CLOSE_RADIUS.touch : CLOSE_RADIUS.mouse);
  const clear = () => {
    dots = [];
    closing = fresh = false;
    cursor = undefined;
    view.setDraft(null);
  };
  const finish = () => {
    if (dots.length < 3) {
      if (dots.length) editor.flash("Butuh minimal 3 titik untuk menutup seleksi.");
      return false;
    }
    const ring = dots;
    clear();
    commitRegion(editor, { paths: outlineRings(ring), feather: 0 }, op);
    return true;
  };

  return bindSelection(editor, {
    pending: () => (dots.length ? op : undefined),
    closing: () => closing,
    down(g) {
      if (!dots.length) {
        // This click only releases the selection; the next one starts a new outline.
        if (g.op === "replace" && editor.region) return;
        op = g.op;
        dots = [g.start];
        fresh = true;
      }
      aimPress(g);
    },
    drag: aimPress,
    up(g) {
      if (!dots.length) {
        deselect(editor, g);
        return true;
      }
      const first = fresh;
      fresh = false;
      aimPress(g);
      if (first && !g.moved) return;
      if (closing) return finish();
      const last = dots[dots.length - 1];
      if (cursor && Math.hypot(cursor.x - last.x, cursor.y - last.y) > 2 * g.px) dots.push(cursor);
      draw();
    },
    cancel(all) {
      // A second finger only interrupts the current press: the dots placed so far stay.
      if (all || fresh) clear();
    },
    hover: (p, shift) => aim(p, shift, CLOSE_RADIUS.mouse),
    doubleClick: finish,
    key(e) {
      if (!dots.length) return false;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (key === "enter") finish();
      else if (key === "escape" || (mod && key === "d")) clear();
      else if (key === "backspace" || key === "delete" || (mod && key === "z")) {
        dots = dots.slice(0, -1);
        closing = false;
        if (dots.length) draw();
        else clear();
      } else return false;
      return true;
    },
  });
}

export function activateWand({ editor }: ToolContext) {
  return bindSelection(editor, {
    up(g) {
      const { tolerance, contiguous, allLayers } = getSettings();
      const visible = editor.objects().filter((o) => o.visible);
      if (!visible.length) {
        editor.flash("Belum ada lapisan. Tambahkan gambar, teks, atau bentuk dulu.");
        return;
      }
      const selected = editor.selected();
      const onSelected = !!layerAt(editor, selected, g.start);
      const clicked = onSelected ? undefined : layerAt(editor, visible.filter((o) => !editor.isLocked(o)), g.start);
      if (!allLayers && !onSelected && !clicked && layerAt(editor, visible, g.start)) {
        editor.flash("Lapisan ini terkunci. Buka kuncinya dulu, atau aktifkan Semua lapisan.");
        return;
      }
      const objects = allLayers ? visible : clicked ? [clicked] : selected;
      const region = wandRegion(editor, objects, g.start, { tolerance, contiguous });
      // A click beside the artwork releases the selection instead of selecting everything around it.
      if (!region || isBackdrop(editor, objects, g.start, region)) {
        if (!editor.region) editor.flash("Area ini kosong. Klik warna pada desainmu untuk menyeleksinya.");
        else deselect(editor, g);
        return;
      }
      if (clicked && g.op === "replace") editor.select([editor.idOf(clicked)]);
      commitRegion(editor, region, g.op);
    },
  });
}
