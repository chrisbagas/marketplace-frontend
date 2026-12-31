import { Group, StaticCanvas, type FabricObject } from "fabric";
import type { DesignEditor } from "../../engine/editor";
import type { Pt } from "../../engine/region";
import type { Area } from "../../engine/types";

const MAX_PIXELS = 2_500_000;
export const MAX_SCALE = 8;
/** Outline accuracy in scene px: under one print pixel at 300 DPI. */
const TOLERANCE = 0.05;
/** Contour level of a coverage field: values from here on are inside. */
const INSIDE = 128;

/** Finest sampling scale for `box` within the pixel budget. */
export const scaleFor = (box: Area) => Math.min(MAX_SCALE, Math.sqrt(MAX_PIXELS / (box.w * box.h)));

/** Islands and holes smaller than this (scene px²; under half a millimetre in print) are noise. */
const SPECK = 0.15;

/** Coverage (0–255) per pixel with a one-pixel empty border, so outlines always close. */
interface Field { data: Uint8Array; width: number; height: number }

function emptyField(w: number, h: number): Field {
  return { data: new Uint8Array((w + 2) * (h + 2)), width: w + 2, height: h + 2 };
}

/** Draws into a bitmap covering `box` at `scale` px per scene unit; `draw` works in scene coordinates. */
export function rasterize(box: Area, scale: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(box.w * scale));
  canvas.height = Math.max(1, Math.ceil(box.h * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale);
  draw(ctx);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function setCaching(obj: FabricObject, saved: Map<FabricObject, boolean>) {
  saved.set(obj, obj.objectCaching);
  obj.objectCaching = false;
  if (obj instanceof Group) for (const child of obj.getObjects()) setCaching(child, saved);
}

/**
 * Artwork pixels only: no shirt, no print-area clipping, no handles. With `content`, a layer's
 * own pixels: its opacity, blend mode, visibility and mask are left out.
 */
export function renderArtwork(editor: DesignEditor, objects: FabricObject[], box: Area, scale: number, content = false) {
  // Objects size their caches (masked layers) by the zoom of their canvas.
  const host = new StaticCanvas(undefined, { width: 1, height: 1, enableRetinaScaling: false, skipOffscreen: false, renderOnAddRemove: false });
  host.viewportTransform = [scale, 0, 0, scale, -box.x * scale, -box.y * scale];
  try {
    return rasterize(box, scale, (ctx) => {
      for (const obj of objects) {
        const { opacity, globalCompositeOperation, visible, clipPath } = obj;
        const caching = new Map<FabricObject, boolean>();
        setCaching(obj, caching);
        obj.set("canvas", host);
        if (content) Object.assign(obj, { opacity: 1, globalCompositeOperation: "source-over", visible: true, clipPath: undefined });
        obj.dirty = true;
        try {
          obj.render(ctx);
        } finally {
          Object.assign(obj, { opacity, globalCompositeOperation, visible, clipPath });
          for (const [o, on] of caching) o.objectCaching = on;
          obj.set("canvas", editor.canvas);
          obj.dirty = true;
        }
      }
    });
  } finally {
    void host.dispose();
  }
}

export function alphaField({ data, width: w, height: h }: ImageData): Field {
  const field = emptyField(w, h);
  for (let y = 0, i = 3; y < h; y++) {
    for (let x = 0, o = (y + 1) * field.width + 1; x < w; x++, i += 4) field.data[o++] = data[i];
  }
  return field;
}

/**
 * Magic wand: pixels whose colour differs at most `tolerance` per channel from the one at
 * (seedX, seedY). Anti-aliased edge pixels get their share of the selected colour as coverage,
 * so the outline runs through the real edge instead of along pixel steps.
 */
export function wandField(image: ImageData, seedX: number, seedY: number, tolerance: number, contiguous: boolean): Field {
  const { width: w, height: h, data } = image;
  const px = new Uint32Array(data.buffer);
  // Premultiply: a half-transparent red pixel is halfway between red and nothing.
  for (let i = 0, k = 0; i < px.length; i++, k += 4) {
    const a = data[k + 3];
    if (a === 255 || a === 0) continue;
    data[k] = data[k] * a / 255;
    data[k + 1] = data[k + 1] * a / 255;
    data[k + 2] = data[k + 2] * a / 255;
  }
  const difference = (a: number, b: number) => {
    a *= 4;
    b *= 4;
    return Math.max(
      Math.abs(data[a] - data[b]), Math.abs(data[a + 1] - data[b + 1]),
      Math.abs(data[a + 2] - data[b + 2]), Math.abs(data[a + 3] - data[b + 3]),
    );
  };

  const field = emptyField(w, h);
  const { data: out, width: W } = field;
  const OTHER = 0, SIMILAR = 1, SELECTED = 2, BORDER = 3;
  const kind = new Uint8Array(out.length).fill(BORDER);
  const seed = seedY * w + seedX;
  const found = contiguous ? SIMILAR : SELECTED;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0, k = (y + 1) * W + 1; x < w; x++, i++, k++) {
      kind[k] = x && px[i] === px[i - 1] ? kind[k - 1] : difference(i, seed) <= tolerance ? found : OTHER;
    }
  }
  if (contiguous) {
    const stack = [(seedY + 1) * W + seedX + 1];
    while (stack.length) {
      const at = stack.pop()!;
      if (kind[at] !== SIMILAR) continue;
      let from = at, to = at;
      while (kind[from - 1] === SIMILAR) from--;
      while (kind[to + 1] === SIMILAR) to++;
      for (let k = from; k <= to; k++) {
        kind[k] = SELECTED;
        if (kind[k - W] === SIMILAR && (k === from || kind[k - W - 1] !== SIMILAR)) stack.push(k - W);
        if (kind[k + W] === SIMILAR && (k === from || kind[k + W - 1] !== SIMILAR)) stack.push(k + W);
      }
    }
  }

  // Neighbour offsets in the bordered grid and in the bitmap.
  const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dy * W + dx, dy * w + dx])).filter(([k]) => k !== 0);
  const share = (k: number, i: number, inside: number) => {
    let far = i, most = difference(i, inside);
    for (const [dk, di] of around) {
      if (kind[k + dk] === BORDER) continue;
      const d = difference(i + di, inside);
      if (d > most) { most = d; far = i + di; }
    }
    return Math.max(1, Math.round(254 * Math.min(1, difference(i, far) / most)));
  };
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0, k = (y + 1) * W + 1; x < w; x++, i++, k++) {
      if (kind[k] !== SELECTED) continue;
      out[k] = 255;
      for (const [dk, di] of [[-1, -1], [1, 1], [-W, -w], [W, w]] as const) {
        const n = k + dk;
        if (kind[n] < SELECTED && !out[n]) out[n] = share(n, i + di, i);
      }
    }
  }
  return field;
}

/** Traces the field's half-coverage outlines into simplified scene-coordinate rings. */
export function traceField({ data, width: W }: Field, box: Area, scale: number): Pt[][] {
  const rings: Pt[][] = [];
  const seen = new Uint8Array(data.length);
  const tolerance = Math.min(0.35, Math.max(0.15, TOLERANCE * scale));
  for (let start = W; start < data.length - W; start++) {
    if (data[start] >= INSIDE || data[start + 1] < INSIDE || seen[start]) continue;
    // Walk between an outside and an inside pixel, keeping the inside on the right.
    const flat: number[] = [];
    let out = start, inn = start + 1, area = 0;
    do {
      const d = inn - out;
      if (d === 1) seen[out] = 1;
      const t = (INSIDE - 0.5 - data[out]) / (data[inn] - data[out]);
      const col = out % W;
      const x = col + (d === 1 ? t : d === -1 ? -t : 0);
      const y = (out - col) / W + (d === W ? t : d === -W ? -t : 0);
      const n = flat.length;
      if (n) area += flat[n - 2] * y - x * flat[n - 1];
      flat.push(x, y);
      const ahead = d === 1 ? -W : d === W ? 1 : d === -1 ? W : -1;
      if (data[inn + ahead] < INSIDE) out = inn + ahead;
      else if (data[out + ahead] >= INSIDE) inn = out + ahead;
      else { out += ahead; inn += ahead; }
    } while (out !== start || inn !== start + 1);
    area += flat[flat.length - 2] * flat[1] - flat[0] * flat[flat.length - 1];
    if (Math.abs(area) / 2 < Math.max(2, SPECK * scale * scale)) continue;
    const ring = sharpenCorners(simplifyRing(flat, tolerance));
    if (ring.length < 3) continue;
    // Pixel centres sit at .5, and the grid has a one-pixel border.
    for (const p of ring) {
      p.x = round(box.x + (p.x - 0.5) / scale);
      p.y = round(box.y + (p.y - 0.5) / scale);
    }
    rings.push(ring);
  }
  return rings;
}

/**
 * Tracing cuts corners off by about a pixel. A tiny edge between two long ones is such a cut:
 * extend the long edges to where they meet, so combining selections again and again keeps them sharp.
 */
function sharpenCorners(ring: Pt[]): Pt[] {
  const n = ring.length;
  if (n < 4) return ring;
  const length = (i: number) => Math.hypot(ring[(i + 1) % n].x - ring[i].x, ring[(i + 1) % n].y - ring[i].y);
  const out: Pt[] = [];
  const cut = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const b = ring[i], c = ring[(i + 1) % n];
    if (cut[i] || cut[(i + 1) % n] || length(i) > 1.5 || length((i + n - 1) % n) < 4 || length((i + 1) % n) < 4) continue;
    const a = ring[(i + n - 1) % n], d = ring[(i + 2) % n];
    const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - d.x, vy = c.y - d.y;
    const det = uy * vx - ux * vy;
    if (Math.abs(det) < 1e-6) continue;
    const t = ((c.y - b.y) * vx - (c.x - b.x) * vy) / det;
    const x = b.x + t * ux, y = b.y + t * uy;
    if (t < 0 || Math.hypot(x - b.x, y - b.y) > 1.5) continue;
    ring[i] = { x, y };
    cut[(i + 1) % n] = 1;
  }
  for (let i = 0; i < n; i++) if (!cut[i]) out.push(ring[i]);
  return out;
}

export const round = (v: number) => Math.round(v * 100) / 100;

/** Douglas–Peucker between the points `from` and `to` of a flat x,y list; marks the kept ones. */
function mark(flat: number[], from: number, to: number, tolerance: number, keep: Uint8Array) {
  const n = flat.length / 2;
  const stack = [from, to];
  while (stack.length) {
    const b = stack.pop()!, a = stack.pop()!;
    const ax = flat[2 * a], ay = flat[2 * a + 1];
    const dx = flat[2 * (b % n)] - ax, dy = flat[2 * (b % n) + 1] - ay;
    const length = dx * dx + dy * dy;
    let far = -1, most = tolerance * tolerance;
    for (let i = a + 1; i < b; i++) {
      const px = flat[2 * i] - ax, py = flat[2 * i + 1] - ay;
      const t = length ? Math.min(1, Math.max(0, (px * dx + py * dy) / length)) : 0;
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      if (d > most) { most = d; far = i; }
    }
    if (far < 0) continue;
    keep[far] = 1;
    stack.push(a, far, far, b);
  }
}

function farthest(flat: number[], from: number) {
  let far = from, most = -1;
  for (let i = 0; i < flat.length / 2; i++) {
    const d = (flat[2 * i] - flat[2 * from]) ** 2 + (flat[2 * i + 1] - flat[2 * from + 1]) ** 2;
    if (d > most) { most = d; far = i; }
  }
  return far;
}

export function simplifyRing(flat: number[], tolerance: number): Pt[] {
  const n = flat.length / 2;
  const keep = new Uint8Array(n);
  // Two far-apart points are real corners, whatever point the outline started at.
  const p = farthest(flat, 0), q = farthest(flat, p);
  const a = Math.min(p, q), b = Math.max(p, q);
  // Rotate so the first anchor is point 0: both halves are then plain ranges.
  const list = a ? [...flat.slice(2 * a), ...flat.slice(0, 2 * a)] : flat;
  keep[0] = keep[b - a] = 1;
  mark(list, 0, b - a, tolerance, keep);
  mark(list, b - a, n, tolerance, keep);
  const ring: Pt[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) ring.push({ x: list[2 * i], y: list[2 * i + 1] });
  return ring;
}
