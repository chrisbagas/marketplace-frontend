import { classRegistry, FabricObject, util, type FabricObjectProps, type TMat2D } from "fabric";
import { PrintCanvas } from "../../engine/canvas";
import type { Pt } from "../../engine/region";
import {
  drawOps, growBox, intersectBox, isEmptyBox, mapBox, opBounds, thinStroke, type Box, type PaintOp, type StrokeOp,
} from "../../engine/strokes";
import { shiftMask } from "../mask/api";

const MAX_PIXELS = 8e6;
const MAX_SIDE = 4096;
/** Zooming or scaling redraws the picture at the new resolution once it settles. */
const REFINE_DELAY = 150;

/**
 * The picture drawn at screen resolution, axis-aligned in ink space: pixel = (ink − origin) × scale.
 * `ops` is the list it shows, so appended ops are drawn on top instead of starting over.
 */
type Raster = { ctx: CanvasRenderingContext2D; sx: number; sy: number; x0: number; y0: number; ops: readonly PaintOp[] };
type Geometry = { left: number; top: number; width: number; height: number; kkInk: Pt };
type Live = { op: StrokeOp; base: CanvasRenderingContext2D; drawn: number; before: Geometry; blank: boolean };

type PaintOptions = Partial<FabricObjectProps> & { kkOps?: readonly PaintOp[]; kkInk?: Pt };

function newContext(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, w);
  canvas.height = Math.max(1, h);
  return canvas.getContext("2d")!;
}

/**
 * A raster-like layer made of paint ops, so it prints sharp at any size. Ops live in "ink
 * space", which never moves; `kkInk` is the ink point at the object's centre, and follows the
 * bounds of the paint. Op lists are immutable: history and clones share them.
 */
export class PaintLayer extends FabricObject {
  static type = "KkPaint";
  declare kkOps: readonly PaintOp[];
  declare kkInk: Pt;
  private raster: Raster | undefined;
  private live: Live | undefined;
  private refineTimer: number | undefined;

  constructor({ kkOps = [], kkInk = { x: 0, y: 0 }, ...options }: PaintOptions = {}) {
    super({ originX: "center", originY: "center", strokeWidth: 0, fill: null, ...options });
    this.kkOps = kkOps;
    this.kkInk = kkInk;
    // Clicks between the strokes reach the layers below.
    this.perPixelTargetFind = true;
  }

  get empty() { return !this.kkOps.length && !this.live; }

  /** The object's box in ink space. */
  private get box(): Box {
    const { kkInk: { x, y }, width: w, height: h } = this;
    return { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 };
  }

  // ---------------------------------------------------------------- editing

  /** Adds a finished op. */
  append(op: PaintOp) {
    this.include(op, this.empty);
    this.setOps([...this.kkOps, op]);
    if (op.mode === "remove") this.trim();
  }

  setOps(ops: readonly PaintOp[]) {
    this.kkOps = ops;
    this.set("dirty", true);
  }

  /**
   * Starts a stroke that is drawn while its `points` grow (call `extend` after adding some).
   * `reach` = scene box where it will probably stay, to avoid growing the picture midway.
   */
  begin(op: StrokeOp, reach: Box) {
    const { left, top, width, height, kkInk } = this;
    const before = { left, top, width, height, kkInk };
    // The first point counts too: a dot is a stroke that never extends.
    const wasEmpty = this.empty;
    const blank = !this.include(op, wasEmpty) && wasEmpty;
    const toInk = util.multiplyTransformMatrices([1, 0, 0, 1, kkInk.x, kkInk.y], util.invertTransform(this.matrixFor(before)));
    const raster = this.fresh(mapBox(reach, toInk));
    const { canvas } = raster.ctx;
    const base = newContext(canvas.width, canvas.height);
    base.drawImage(canvas, 0, 0);
    this.live = { op, base, drawn: 0, before, blank };
    this.set("dirty", true);
  }

  extend() {
    const { live } = this;
    if (!live) return;
    if (this.include(live.op, live.blank, live.drawn - 4)) live.blank = false;
    this.set("dirty", true);
  }

  /** Stores the stroke, or removes every trace of it. False when nothing was painted. */
  end(commit: boolean, tolerance?: number) {
    const { live, raster } = this;
    if (!live || !raster) return false;
    // Entirely outside the pixel selection.
    if (isEmptyBox(opBounds(live.op))) commit = false;
    this.live = undefined;
    // The stored op differs from the live one by its thinned points: draw it as a reload would.
    this.restore(raster, live.base, this.opBox(raster, live.op, 0));
    if (commit) {
      const op = thinStroke(live.op, tolerance);
      this.setOps([...this.kkOps, op]);
      if (op.mode === "remove") this.trim();
    } else {
      const moved = { x: live.before.kkInk.x - this.kkInk.x, y: live.before.kkInk.y - this.kkInk.y };
      this.set(live.before);
      if (this.clipPath) shiftMask(this, -moved.x, -moved.y);
      this.setCoords();
      this.set("dirty", true);
    }
    live.base.canvas.width = 0;
    return commit;
  }

  /** The transform the object had with other bounds. */
  private matrixFor(geometry: Geometry): TMat2D {
    const [a, b, c, d] = this.calcOwnMatrix();
    return [a, b, c, d, geometry.left, geometry.top];
  }

  /** Grows the bounds around `op` (`fresh`: replaces them) without moving what is painted. */
  private include(op: PaintOp, fresh: boolean, from = 0) {
    if (op.mode === "remove") return false;
    const added = mapBox(opBounds(op, from), op.toLayer);
    if (isEmptyBox(added)) return false;
    const old = this.box;
    this.setBox(fresh ? added : {
      x0: Math.min(old.x0, added.x0), y0: Math.min(old.y0, added.y0),
      x1: Math.max(old.x1, added.x1), y1: Math.max(old.y1, added.y1),
    });
    return true;
  }

  private setBox(b: Box) {
    const old = this.box;
    if (b.x0 === old.x0 && b.y0 === old.y0 && b.x1 === old.x1 && b.y1 === old.y1) return;
    const ink = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
    const dx = ink.x - this.kkInk.x, dy = ink.y - this.kkInk.y;
    const centre = util.transformPoint({ x: dx, y: dy }, this.calcOwnMatrix());
    this.set({ kkInk: ink, width: b.x1 - b.x0, height: b.y1 - b.y0, left: centre.x, top: centre.y });
    if (this.clipPath) shiftMask(this, -dx, -dy);
    this.setCoords();
  }

  /** Tightens the bounds after erasing; a layer with nothing left forgets its ops. */
  private trim() {
    const raster = this.sync();
    if (!raster) return;
    const { canvas } = raster.ctx;
    const k = Math.min(1, 1024 / Math.max(canvas.width, canvas.height));
    const w = Math.ceil(canvas.width * k), h = Math.ceil(canvas.height * k);
    const probe = document.createElement("canvas");
    probe.width = w;
    probe.height = h;
    const ctx = probe.getContext("2d", { willReadFrequently: true })!;
    // "medium" averages, so hairlines survive the reduction.
    ctx.imageSmoothingQuality = "medium";
    ctx.drawImage(canvas, 0, 0, canvas.width * k, canvas.height * k);
    const { data } = ctx.getImageData(0, 0, w, h);
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!data[(y * w + x) * 4 + 3]) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
    if (x1 < 0) {
      this.setOps([]);
      return;
    }
    const ux = 1 / (raster.sx * k), uy = 1 / (raster.sy * k);
    this.setBox(intersectBox(this.box, {
      x0: raster.x0 + (x0 - 1) * ux, y0: raster.y0 + (y0 - 1) * uy,
      x1: raster.x0 + (x1 + 2) * ux, y1: raster.y0 + (y1 + 2) * uy,
    }));
  }

  // ---------------------------------------------------------------- raster

  /** Device pixels per ink unit on the editor canvas, limited so the picture fits in memory. */
  private viewScale(box: Box) {
    const m = util.multiplyTransformMatrices(this.getViewportTransform(), this.calcTransformMatrix());
    const retina = this.getCanvasRetinaScaling();
    const sx = Math.hypot(m[0], m[1]) * retina, sy = Math.hypot(m[2], m[3]) * retina;
    const w = Math.max(1, (box.x1 - box.x0) * sx), h = Math.max(1, (box.y1 - box.y0) * sy);
    const fit = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)), MAX_SIDE / w, MAX_SIDE / h);
    return { sx: sx * fit, sy: sy * fit };
  }

  private build(box: Box): Raster {
    const { sx, sy } = this.viewScale(box);
    const ctx = newContext(Math.ceil((box.x1 - box.x0) * sx) + 4, Math.ceil((box.y1 - box.y0) * sy) + 4);
    const raster: Raster = { ctx, sx, sy, x0: box.x0 - 2 / sx, y0: box.y0 - 2 / sy, ops: [] };
    this.discard();
    this.raster = raster;
    return raster;
  }

  /** The picture up to date with the ops. */
  private sync(): Raster {
    let raster = this.raster ?? this.build(this.box);
    const { ops } = raster;
    if (ops === this.kkOps) return raster;
    const n = ops.length;
    if (n > this.kkOps.length || (n && (ops[0] !== this.kkOps[0] || ops[n - 1] !== this.kkOps[n - 1]))) {
      raster = this.build(this.box);
    } else {
      raster = this.cover(raster, this.box);
    }
    raster.ctx.save();
    raster.ctx.setTransform(raster.sx, 0, 0, raster.sy, -raster.x0 * raster.sx, -raster.y0 * raster.sy);
    drawOps(raster.ctx, raster.ops.length ? this.kkOps.slice(raster.ops.length) : this.kkOps);
    raster.ctx.restore();
    raster.ops = this.kkOps;
    return raster;
  }

  /** The synced picture at the current zoom, with room for `reach`. */
  private fresh(reach: Box): Raster {
    const box = this.box;
    const room = { x0: Math.min(box.x0, reach.x0), y0: Math.min(box.y0, reach.y0), x1: Math.max(box.x1, reach.x1), y1: Math.max(box.y1, reach.y1) };
    const scale = this.viewScale(room);
    if (!this.raster || Math.abs(this.raster.sx / scale.sx - 1) > 0.01 || Math.abs(this.raster.sy / scale.sy - 1) > 0.01) this.build(room);
    return this.cover(this.sync(), room);
  }

  /** Enlarges the picture to contain `box`, by whole pixels so nothing is resampled. */
  private cover(raster: Raster, box: Box): Raster {
    const { ctx: { canvas }, sx, sy, x0, y0 } = raster;
    const left = Math.max(0, Math.ceil((x0 - box.x0) * sx)), top = Math.max(0, Math.ceil((y0 - box.y0) * sy));
    const right = Math.max(0, Math.ceil((box.x1 - x0) * sx) - canvas.width), bottom = Math.max(0, Math.ceil((box.y1 - y0) * sy) - canvas.height);
    if (!left && !top && !right && !bottom) return raster;
    // Some slack on the sides that grew, since a stroke usually keeps going.
    const slack = (by: number, size: number) => (by ? by + Math.ceil(size / 8) : 0);
    const dx = slack(left, canvas.width), dy = slack(top, canvas.height);
    const enlarge = (from: CanvasRenderingContext2D) => {
      const to = newContext(from.canvas.width + dx + slack(right, from.canvas.width), from.canvas.height + dy + slack(bottom, from.canvas.height));
      to.drawImage(from.canvas, dx, dy);
      return to;
    };
    const grown = { ...raster, ctx: enlarge(raster.ctx), x0: x0 - dx / sx, y0: y0 - dy / sy };
    if (this.live) this.live.base = enlarge(this.live.base);
    this.raster = grown;
    return grown;
  }

  /** The op's box from point index `from` on, in whole raster pixels. */
  private opBox({ sx, sy, x0, y0 }: Raster, op: PaintOp, from: number): Box {
    const b = growBox(mapBox(mapBox(opBounds(op, from), op.toLayer), [sx, 0, 0, sy, -x0 * sx, -y0 * sy]), 2);
    return { x0: Math.floor(b.x0), y0: Math.floor(b.y0), x1: Math.ceil(b.x1), y1: Math.ceil(b.y1) };
  }

  /** Puts back the picture without the live stroke inside `b`. */
  private restore({ ctx }: Raster, base: CanvasRenderingContext2D, b: Box) {
    const { x0, y0, x1, y1 } = intersectBox(b, { x0: 0, y0: 0, x1: ctx.canvas.width, y1: ctx.canvas.height });
    if (x1 <= x0 || y1 <= y0) return;
    ctx.clearRect(x0, y0, x1 - x0, y1 - y0);
    ctx.drawImage(base.canvas, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  }

  /** Draws what the live stroke gained; only the pixels it touches are redone. */
  private drawLive(live: Live) {
    const { op, drawn } = live;
    if (drawn === op.points.length) return;
    // The last corner changes shape when a point follows it.
    const from = Math.max(0, drawn - 4);
    const raster = this.cover(this.raster!, this.box);
    const b = this.opBox(raster, op, from);
    const { ctx, sx, sy, x0, y0 } = raster;
    this.restore(raster, live.base, b);
    ctx.save();
    ctx.beginPath();
    ctx.rect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    ctx.clip();
    ctx.setTransform(sx, 0, 0, sy, -x0 * sx, -y0 * sy);
    drawOps(ctx, [op], b);
    ctx.restore();
    live.drawn = op.points.length;
  }

  private discard() {
    if (this.raster) this.raster.ctx.canvas.width = 0;
    this.raster = undefined;
  }

  private refine() {
    if (this.refineTimer !== undefined) return;
    this.refineTimer = window.setTimeout(() => {
      this.refineTimer = undefined;
      if (this.live || !this.canvas) return;
      this.build(this.box);
      this.set("dirty", true);
      this.canvas.requestRenderAll();
    }, REFINE_DELAY);
  }

  // ---------------------------------------------------------------- rendering

  /** The raster is the cache; Fabric's own is only needed to apply a mask. */
  override shouldCache() {
    this.ownCaching = this.needsItsOwnCache();
    return this.ownCaching;
  }

  override _render(ctx: CanvasRenderingContext2D) {
    if (this.empty) return;
    ctx.save();
    ctx.translate(-this.kkInk.x, -this.kkInk.y);
    const onScreen = this.objectCaching && this.canvas instanceof PrintCanvas;
    if (onScreen || (this.objectCaching && this.raster)) {
      if (this.live) this.drawLive(this.live);
      else this.sync();
      const { ctx: { canvas }, sx, sy, x0, y0 } = this.raster!;
      if (onScreen && !this.live) {
        const want = this.viewScale(this.box);
        if (Math.abs(sx / want.sx - 1) > 0.01 || Math.abs(sy / want.sy - 1) > 0.01) this.refine();
      }
      ctx.drawImage(canvas, x0, y0, canvas.width / sx, canvas.height / sy);
    } else {
      this.drawExact(ctx);
    }
    ctx.restore();
  }

  /** Exports: ops drawn at the output's own resolution, apart from the layers below. */
  private drawExact(ctx: CanvasRenderingContext2D) {
    if (ctx === this._cacheContext) {
      drawOps(ctx, this.kkOps);
      return;
    }
    const { a, b, c, d, e, f } = ctx.getTransform();
    const area = intersectBox(growBox(mapBox(this.box, [a, b, c, d, e, f]), 1), { x0: 0, y0: 0, x1: ctx.canvas.width, y1: ctx.canvas.height });
    if (isEmptyBox(area)) return;
    const x = Math.floor(area.x0), y = Math.floor(area.y0);
    const own = newContext(Math.ceil(area.x1) - x, Math.ceil(area.y1) - y);
    own.setTransform(a, b, c, d, e - x, f - y);
    drawOps(own, this.kkOps);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(own.canvas, x, y);
    own.canvas.width = 0;
  }

  /** An empty layer has nothing to transform. */
  override _renderControls(ctx: CanvasRenderingContext2D, style?: Parameters<FabricObject["_renderControls"]>[1]) {
    if (!this.empty) super._renderControls(ctx, style);
  }

  override dispose() {
    clearTimeout(this.refineTimer);
    this.discard();
    super.dispose();
  }
}

classRegistry.setClass(PaintLayer);
