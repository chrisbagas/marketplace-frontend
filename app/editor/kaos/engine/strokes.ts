import { util, type FabricObject, type TMat2D } from "fabric";
import { regionBounds, traceRegion, type Pt, type Region } from "./region";

/** One brush gesture. `points`, `clip` and `diameter` share the op's space; `toLayer` maps it to the layer. */
export type StrokeOp = {
  kind: "stroke"; mode: "add" | "remove"; color: string; diameter: number;
  /** 0..1: the solid part of the radius; the rest fades out. */
  hardness: number;
  /** 0..1, applied to the stroke as a whole: overlaps within it do not build up. */
  opacity: number;
  toLayer: TMat2D;
  /** Flat x, y pairs. */
  points: number[];
  /** Pen pressure: a 0..1 factor of `diameter` per point. */
  widths?: number[];
  clip?: Region;
};
export type FillOp = {
  kind: "fill"; mode: "add" | "remove"; color: string; opacity: number; toLayer: TMat2D; region: Region;
};
export type PaintOp = StrokeOp | FillOp;
export type Box = { x0: number; y0: number; x1: number; y1: number };

/** Largest distance (op units) by which a drawn corner is rounded off. */
const CORNER = 0.25;
/** A blur needs no more pixels than this per standard deviation; larger ones are drawn small and scaled up. */
const BLUR_PX = 10;
/** Pooled canvases above this size are released after use. */
const POOL_PIXELS = 4e6;

export const intersectBox = (a: Box, b: Box): Box => ({
  x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1),
});
export const isEmptyBox = (b: Box) => !(b.x1 > b.x0 && b.y1 > b.y0);
export const growBox = (b: Box, by: number): Box => ({ x0: b.x0 - by, y0: b.y0 - by, x1: b.x1 + by, y1: b.y1 + by });

/** Bounding box of `b` after the transform `m`; empty boxes stay empty. */
export function mapBox(b: Box, m: TMat2D): Box {
  if (isEmptyBox(b)) return { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const xs = [m[0] * b.x0, m[0] * b.x1], xt = [m[2] * b.y0, m[2] * b.y1];
  const ys = [m[1] * b.x0, m[1] * b.x1], yt = [m[3] * b.y0, m[3] * b.y1];
  return {
    x0: Math.min(...xs) + Math.min(...xt) + m[4], x1: Math.max(...xs) + Math.max(...xt) + m[4],
    y0: Math.min(...ys) + Math.min(...yt) + m[5], y1: Math.max(...ys) + Math.max(...yt) + m[5],
  };
}

const boxOfRegion = (region: Region): Box => {
  const { x, y, w, h } = regionBounds(region);
  return growBox({ x0: x, y0: y, x1: x + w, y1: y + h }, 3 * regionSigma(region));
};

// A soft edge is a Gaussian blur: solid up to `hardness` × radius, invisible at the radius (2.5 σ).
const strokeSigma = (op: StrokeOp) => (op.diameter * (1 - op.hardness)) / 10;
const inkWidth = (op: StrokeOp) => (op.diameter * (1 + op.hardness)) / 2;
const regionSigma = (region: Region) => region.feather / 2;

/** What an op can touch, in its own space (soft edges included). */
export function opBounds(op: PaintOp, from = 0): Box {
  if (op.kind === "fill") return boxOfRegion(op.region);
  const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const { points } = op;
  for (let i = Math.max(0, from); i < points.length; i += 2) {
    if (points[i] < box.x0) box.x0 = points[i];
    if (points[i] > box.x1) box.x1 = points[i];
    if (points[i + 1] < box.y0) box.y0 = points[i + 1];
    if (points[i + 1] > box.y1) box.y1 = points[i + 1];
  }
  const reach = growBox(box, op.diameter / 2 + strokeSigma(op));
  return op.clip ? intersectBox(reach, boxOfRegion(op.clip)) : reach;
}

type Ctx = CanvasRenderingContext2D;

const pool: Ctx[] = [];
/** A cleared canvas of at least `w × h`. Slots are reused, so nested users need different ones. */
function scratch(slot: number, w: number, h: number) {
  const ctx = (pool[slot] ??= document.createElement("canvas").getContext("2d")!);
  const { canvas } = ctx;
  if (canvas.width < w || canvas.height < h) {
    canvas.width = Math.max(w, canvas.width);
    canvas.height = Math.max(h, canvas.height);
  } else {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Scaled drawing also samples the pixels just outside the used part.
    ctx.clearRect(0, 0, w + 2, h + 2);
  }
  return ctx;
}
function release(ctx: Ctx) {
  if (ctx.canvas.width * ctx.canvas.height > POOL_PIXELS) ctx.canvas.width = ctx.canvas.height = 1;
}

const matrixOf = (ctx: Ctx): TMat2D => {
  const { a, b, c, d, e, f } = ctx.getTransform();
  return [a, b, c, d, e, f];
};
const scaleOf = (m: TMat2D) => Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]));

/** Draws the parts of a stroke that reach into `view` (op space). */
function paintStroke(ctx: Ctx, op: StrokeOp, view: Box) {
  const { points: p, widths } = op;
  const width = inkWidth(op);
  const near = growBox(view, width / 2);
  const misses = (i: number) =>
    Math.max(p[i], p[i + 2]) < near.x0 || Math.min(p[i], p[i + 2]) > near.x1
    || Math.max(p[i + 1], p[i + 3]) < near.y0 || Math.min(p[i + 1], p[i + 3]) > near.y1;
  ctx.beginPath();
  if (p.length === 2) {
    ctx.arc(p[0], p[1], (width / 2) * (widths?.[0] ?? 1), 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  if (widths) {
    // Tapered capsules with one winding direction: a non-zero fill is their union.
    for (let i = 0; i + 3 < p.length; i += 2) {
      if (misses(i)) continue;
      const [x0, y0, x1, y1] = [p[i], p[i + 1], p[i + 2], p[i + 3]];
      const r0 = (width / 2) * widths[i / 2], r1 = (width / 2) * widths[i / 2 + 1];
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
      ctx.moveTo(x0 + nx * r0, y0 + ny * r0);
      ctx.lineTo(x1 + nx * r1, y1 + ny * r1);
      ctx.lineTo(x1 - nx * r1, y1 - ny * r1);
      ctx.lineTo(x0 - nx * r0, y0 - ny * r0);
      ctx.closePath();
      ctx.moveTo(x0 + r0, y0);
      ctx.arc(x0, y0, r0, 0, Math.PI * 2, true);
      ctx.moveTo(x1 + r1, y1);
      ctx.arc(x1, y1, r1, 0, Math.PI * 2, true);
    }
    ctx.fill();
    return;
  }
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.lineWidth = width;
  let down = false;
  for (let i = 0; i + 3 < p.length; i += 2) {
    if (misses(i)) { down = false; continue; }
    if (!down) ctx.moveTo(p[i], p[i + 1]);
    down = true;
    const x = p[i + 2], y = p[i + 3];
    if (i + 5 >= p.length || misses(i + 2)) { ctx.lineTo(x, y); continue; }
    // Stored points are thinned to a polyline: round its corners a little so curves print smooth.
    const la = Math.hypot(p[i] - x, p[i + 1] - y), lb = Math.hypot(p[i + 4] - x, p[i + 5] - y);
    if (!la || !lb) { ctx.lineTo(x, y); continue; }
    const ax = (p[i] - x) / la, ay = (p[i + 1] - y) / la, bx = (p[i + 4] - x) / lb, by = (p[i + 5] - y) / lb;
    const trim = Math.min(la / 2, lb / 2, (4 * CORNER) / (Math.hypot(ax + bx, ay + by) || 1e-9));
    ctx.lineTo(x + ax * trim, y + ay * trim);
    ctx.quadraticCurveTo(x, y, x + bx * trim, y + by * trim);
  }
  ctx.stroke();
}

function paintRegion(ctx: Ctx, region: Region) {
  ctx.beginPath();
  traceRegion(ctx, region);
  ctx.fill("evenodd");
}

/**
 * Draws `paint` blurred. The blur is a canvas shadow (the shape itself stays outside the canvas):
 * unlike `ctx.filter` that works in Safari, and being one shape it has no build-up at overlaps.
 */
function drawBlurred(ctx: Ctx, sigma: number, bounds: Box, view: Box, color: string, paint: (ctx: Ctx, view: Box) => void) {
  const k = Math.min(scaleOf(matrixOf(ctx)), BLUR_PX / sigma);
  const box = intersectBox(bounds, growBox(view, 2 / k));
  if (isEmptyBox(box)) return;
  const w = Math.ceil((box.x1 - box.x0) * k) + 1, h = Math.ceil((box.y1 - box.y0) * k) + 1;
  const s = scratch(0, w, h);
  const shift = Math.ceil((bounds.x1 - box.x0) * k) + 8;
  s.save();
  s.setTransform(k, 0, 0, k, -box.x0 * k - shift, -box.y0 * k);
  s.shadowColor = color;
  s.shadowBlur = 2 * sigma * k;
  s.shadowOffsetX = shift;
  paint(s, growBox(box, 3 * sigma));
  s.restore();
  ctx.drawImage(s.canvas, 0, 0, w, h, box.x0, box.y0, w / k, h / k);
  release(s);
}

/** Draws the op's shape with full strength; `ctx` is in op space. */
function drawShape(ctx: Ctx, op: PaintOp, color: string, view: Box) {
  const scale = scaleOf(matrixOf(ctx));
  const sigma = op.kind === "stroke" ? strokeSigma(op) : regionSigma(op.region);
  const paint = (c: Ctx, v: Box) => (op.kind === "stroke" ? paintStroke(c, op, v) : paintRegion(c, op.region));
  if (sigma * scale > 0.2) {
    const bounds = op.kind === "stroke" ? opBounds({ ...op, clip: undefined }) : opBounds(op);
    drawBlurred(ctx, sigma, bounds, view, color, paint);
  } else {
    ctx.fillStyle = ctx.strokeStyle = color;
    paint(ctx, view);
  }
}

/**
 * Draws ops in layer-local units onto an ISOLATED context ("remove" = destination-out). `limit`
 * (device pixels) restricts the work to what is needed; it does not clip.
 */
export function drawOps(ctx: CanvasRenderingContext2D, ops: readonly PaintOp[], limit?: Box): void {
  const pixels = limit ?? { x0: 0, y0: 0, x1: ctx.canvas.width, y1: ctx.canvas.height };
  for (const op of ops) {
    ctx.save();
    ctx.transform(...op.toLayer);
    const toDevice = matrixOf(ctx);
    if (Math.abs(toDevice[0] * toDevice[3] - toDevice[1] * toDevice[2]) < 1e-12) { ctx.restore(); continue; }
    const touched = intersectBox(growBox(mapBox(opBounds(op), toDevice), 1), pixels);
    if (isEmptyBox(touched)) { ctx.restore(); continue; }
    const view = mapBox(touched, util.invertTransform(toDevice));
    const color = op.mode === "remove" ? "#000" : op.color;
    const clip = op.kind === "stroke" ? op.clip : undefined;
    if (clip && regionSigma(clip) * scaleOf(toDevice) > 0.2) {
      // A soft selection multiplies the stroke's alpha, which needs its own canvas.
      const x = Math.floor(touched.x0), y = Math.floor(touched.y0);
      const w = Math.ceil(touched.x1) - x, h = Math.ceil(touched.y1) - y;
      const s = scratch(1, w, h);
      s.save();
      s.beginPath();
      s.rect(0, 0, w, h);
      s.clip();
      s.setTransform(toDevice[0], toDevice[1], toDevice[2], toDevice[3], toDevice[4] - x, toDevice[5] - y);
      drawShape(s, op, color, view);
      s.globalCompositeOperation = "destination-in";
      drawBlurred(s, regionSigma(clip), boxOfRegion(clip), view, "#000", (c) => paintRegion(c, clip));
      s.restore();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = op.opacity;
      ctx.globalCompositeOperation = op.mode === "remove" ? "destination-out" : "source-over";
      ctx.drawImage(s.canvas, 0, 0, w, h, x, y, w, h);
      release(s);
    } else {
      if (clip) {
        ctx.beginPath();
        traceRegion(ctx, clip);
        ctx.clip("evenodd");
      }
      ctx.globalAlpha = op.opacity;
      ctx.globalCompositeOperation = op.mode === "remove" ? "destination-out" : "source-over";
      drawShape(ctx, op, color, view);
    }
    ctx.restore();
  }
}

const round = (v: number, digits: number) => Number(v.toFixed(digits));

/**
 * Space for painting on `obj` (or on its `mask`, whose origin may differ from the layer's):
 * scene axes and scale, centred on the layer, so brushes stay round on scaled or rotated
 * layers. Null when the layer is squashed flat.
 */
export function opSpace(obj: FabricObject, mask?: FabricObject): { toLayer: TMat2D; toOp(p: Pt): Pt } | null {
  const own = obj.calcTransformMatrix();
  const m = mask ? util.multiplyTransformMatrices(own, mask.calcOwnMatrix()) : own;
  if (Math.abs(m[0] * m[3] - m[1] * m[2]) < 1e-9) return null;
  const inverse = util.invertTransform([m[0], m[1], m[2], m[3], 0, 0]);
  return {
    toLayer: inverse.map((v) => round(v, 7)) as TMat2D,
    toOp: (p) => ({ x: p.x - m[4], y: p.y - m[5] }),
  };
}

/** The finished op to store: redundant points dropped (within `tolerance` op units), the rest rounded. */
export function thinStroke(op: StrokeOp, tolerance = 0.1): StrokeOp {
  const { points: p, widths } = op;
  const last = p.length / 2 - 1;
  const keep = new Set([0, last]);
  const stack = [[0, last]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = p[2 * a], ay = p[2 * a + 1];
    const dx = p[2 * b] - ax, dy = p[2 * b + 1] - ay;
    const len2 = dx * dx + dy * dy;
    let worst = tolerance, at = -1;
    for (let i = a + 1; i < b; i++) {
      const x = p[2 * i] - ax, y = p[2 * i + 1] - ay;
      const t = len2 ? Math.min(1, Math.max(0, (x * dx + y * dy) / len2)) : 0;
      let off = Math.hypot(x - t * dx, y - t * dy);
      if (widths) off = Math.max(off, (Math.abs(widths[i] - widths[a] - t * (widths[b] - widths[a])) * op.diameter) / 2);
      if (off > worst) { worst = off; at = i; }
    }
    if (at > 0) {
      keep.add(at);
      stack.push([a, at], [at, b]);
    }
  }
  const kept = [...keep].sort((a, b) => a - b);
  return {
    ...op,
    points: kept.flatMap((i) => [round(p[2 * i], 2), round(p[2 * i + 1], 2)]),
    ...(widths && { widths: kept.map((i) => round(widths[i], 2)) }),
  };
}
