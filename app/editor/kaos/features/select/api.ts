import type { FabricObject } from "fabric";
import type { DesignEditor } from "../../engine/editor";
import { regionBounds, traceRegion, type Pt, type Region } from "../../engine/region";
import { SCENE, type Area } from "../../engine/types";
import { MAX_SCALE, alphaField, rasterize, renderArtwork, round, scaleFor, simplifyRing, traceField, wandField } from "./raster";

export type RegionOp = "replace" | "add" | "subtract" | "intersect";

export const SCENE_BOX: Area = { x: 0, y: 0, w: SCENE.w, h: SCENE.h };

export const rectRing = ({ x, y, w, h }: Area): Pt[] => [
  { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h },
];

/** The overlap of two boxes; its size is negative or zero when there is none. */
function overlap(a: Area, b: Area): Area {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
}

const filled = (box: Area) => box.w > 0 && box.h > 0;

function union(a: Area, b: Area): Area {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** Cuts a ring at the box edges (Sutherland–Hodgman), keeping its exact vectors. */
function clipRing(ring: Pt[], { x, y, w, h }: Area) {
  const edges: [axis: "x" | "y", limit: number, sign: 1 | -1][] = [["x", x, 1], ["x", x + w, -1], ["y", y, 1], ["y", y + h, -1]];
  for (const [axis, limit, sign] of edges) {
    if (ring.every((p) => (p[axis] - limit) * sign >= 0)) continue;
    const other = axis === "x" ? "y" : "x";
    const out: Pt[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const da = (a[axis] - limit) * sign, db = (b[axis] - limit) * sign;
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) {
        out.push({ [axis]: limit, [other]: a[other] + (b[other] - a[other]) * da / (da - db) } as Pt);
      }
    }
    ring = out;
  }
  return ring;
}

function clipRegion(region: Region, bounds: Area): Region | null {
  const paths = region.paths
    .map((ring) => clipRing(ring, bounds).map((p) => ({ x: round(p.x), y: round(p.y) })))
    .filter((ring) => ring.length > 2);
  const next = { paths, feather: region.feather };
  return paths.length && filled(regionBounds(next)) ? next : null;
}

/**
 * Combines two selections within `bounds`. A replace, and shapes that do not touch, keep their
 * exact vectors; overlapping shapes are drawn at several times the scene's resolution and traced.
 */
export function combineRegions(a: Region | null, b: Region, op: RegionOp, bounds: Area): Region | null {
  const next = clipRegion(b, bounds);
  if (op === "replace") return next;
  if (!a) return op === "add" ? next : null;
  if (!next) return op === "intersect" ? null : a;
  const boxA = regionBounds(a), boxB = regionBounds(next);
  const shared = overlap(boxA, boxB);
  const feather = Math.max(a.feather, next.feather);
  if (!filled(shared)) {
    if (op === "intersect") return null;
    return op === "add" ? { paths: [...a.paths, ...next.paths], feather } : a;
  }
  const box = op === "add" ? union(boxA, boxB) : op === "subtract" ? boxA : shared;
  const scale = scaleFor(box);
  const image = rasterize(box, scale, (ctx) => {
    ctx.beginPath();
    traceRegion(ctx, a);
    ctx.fill("evenodd");
    ctx.globalCompositeOperation = op === "add" ? "source-over" : op === "subtract" ? "destination-out" : "destination-in";
    ctx.beginPath();
    traceRegion(ctx, next);
    ctx.fill("evenodd");
  });
  const paths = traceField(alphaField(image), box, scale);
  return paths.length ? { paths, feather: op === "subtract" ? a.feather : feather } : null;
}

const isScene = (ring: Pt[]) => ring.length === 4 && ring.every((p, i) => {
  const c = rectRing(SCENE_BOX)[i];
  return p.x === c.x && p.y === c.y;
});

export function invertRegion(editor: DesignEditor) {
  const region = editor.region;
  if (!region) return;
  const { feather } = region;
  const all = rectRing(SCENE_BOX);
  const rest = region.paths.filter((ring) => !isScene(ring));
  const box = regionBounds({ paths: rest, feather });
  const inside = !rest.length || (box.x > 0 && box.y > 0 && box.x + box.w < SCENE.w && box.y + box.h < SCENE.h);
  // Even-odd rings invert by adding (or dropping) the outer frame, unless edges coincide.
  if (inside) editor.setRegion({ paths: rest.length < region.paths.length ? rest : [all, ...rest], feather });
  else editor.setRegion(combineRegions({ paths: [all], feather }, region, "subtract", SCENE_BOX));
}

/** Scene box of the objects' artwork, with room for anti-aliased edges. */
function artworkBox(objects: FabricObject[]) {
  return overlap(objects.map((o) => {
    const { left, top, width, height } = o.getBoundingRect();
    return { x: left - 2, y: top - 2, w: width + 4, h: height + 4 };
  }).reduce(union), SCENE_BOX);
}

/** Selects a layer and its opaque pixels (Ctrl+click on its thumbnail), whatever its opacity or mask. */
export function selectionFromLayer(editor: DesignEditor, obj: FabricObject) {
  const box = artworkBox([obj]);
  let paths: Pt[][] = [];
  if (filled(box)) {
    const scale = scaleFor(box);
    paths = traceField(alphaField(renderArtwork(editor, [obj], box, scale, true)), box, scale);
  }
  if (!paths.length) {
    editor.flash("Lapisan ini tidak punya piksel yang bisa diseleksi.");
    return;
  }
  editor.select([editor.idOf(obj)]);
  editor.setRegion({ paths, feather: 0 });
}

/**
 * The artwork pixels similar in colour to the one at `p`; empty areas can be picked too. `content`
 * leaves out the layers' own opacity and masks.
 */
export function wandRegion(
  editor: DesignEditor, objects: FabricObject[], p: Pt, opts: { tolerance: number; contiguous: boolean; content?: boolean },
): Region | null {
  if (!objects.length || p.x < 0 || p.y < 0 || p.x >= SCENE.w || p.y >= SCENE.h) return null;
  // Only an empty area reaches beyond the artwork; otherwise sample the artwork alone, finer.
  const probe = renderArtwork(editor, objects, { x: p.x, y: p.y, w: 0.1, h: 0.1 }, MAX_SCALE, opts.content);
  const box = probe.data[3] > opts.tolerance ? artworkBox(objects) : SCENE_BOX;
  const scale = scaleFor(box);
  const image = renderArtwork(editor, objects, box, scale, opts.content);
  const x = Math.min(image.width - 1, Math.max(0, Math.floor((p.x - box.x) * scale)));
  const y = Math.min(image.height - 1, Math.max(0, Math.floor((p.y - box.y) * scale)));
  const paths = traceField(wandField(image, x, y, opts.tolerance, opts.contiguous), box, scale);
  return paths.length ? { paths, feather: 0 } : null;
}

/** Whether a wand click at `p` found the empty space around the artwork, not a hole enclosed by it. */
export function isBackdrop(editor: DesignEditor, objects: FabricObject[], p: Pt, region: Region) {
  const { x, y, w, h } = regionBounds(region);
  if (x > 0.5 && y > 0.5 && x + w < SCENE.w - 0.5 && y + h < SCENE.h - 0.5) return false;
  return renderArtwork(editor, objects, { x: p.x, y: p.y, w: 0.1, h: 0.1 }, MAX_SCALE).data[3] === 0;
}

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

function crossesItself(ring: Pt[]) {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (!i && j === n - 1) continue;
      const c = ring[j], d = ring[(j + 1) % n];
      if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return true;
    }
  }
  return false;
}

/**
 * Rings of a hand-drawn outline. Where the outline crosses itself (an overshoot when closing the
 * loop), the overlap stays selected instead of turning into an even-odd hole.
 */
export function outlineRings(ring: Pt[]): Pt[][] {
  if (!crossesItself(ring)) return [ring];
  const box = overlap(regionBounds({ paths: [ring], feather: 0 }), SCENE_BOX);
  if (!filled(box)) return [];
  const scale = scaleFor(box);
  const image = rasterize(box, scale, (ctx) => {
    ctx.beginPath();
    traceRegion(ctx, { paths: [ring], feather: 0 });
    ctx.fill("nonzero");
  });
  return traceField(alphaField(image), box, scale);
}

/** Turns a freehand trail into a smooth ring; `px` is one screen pixel in scene units. */
export function smoothRing(trail: Pt[], px: number): Pt[] {
  let points = trail;
  // Pointer positions are whole screen pixels: average the steps away before simplifying.
  for (let pass = 0; pass < 3; pass++) {
    points = points.map((p, i) => {
      const a = points[i - 1], b = points[i + 1];
      return a && b ? { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 } : p;
    });
  }
  return simplifyRing(points.flatMap((p) => [p.x, p.y]), 0.15 * px);
}

export function regionContains(region: Region, { x, y }: Pt) {
  let inside = false;
  for (const ring of region.paths) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
  }
  return inside;
}
