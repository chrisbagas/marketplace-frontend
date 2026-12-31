/** Pixel selections ("seleksi", Photoshop's marching ants), as opposed to selected layers. */
export type Pt = { x: number; y: number };

/**
 * An area bounded by closed rings, filled even-odd (inner rings are holes). Resolution
 * independent, so masks and fills made from it stay sharp in 300 DPI print files.
 */
export interface Region {
  paths: Pt[][];
  /** Edge softness in scene px; 0 = hard edge. */
  feather: number;
}

/** Appends the region's rings to the current path; fill or clip with "evenodd". */
export function traceRegion(ctx: Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "closePath">, region: Region) {
  for (const ring of region.paths) {
    if (ring.length < 3) continue;
    ctx.moveTo(ring[0].x, ring[0].y);
    for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i].x, ring[i].y);
    ctx.closePath();
  }
}

export function regionBounds(region: Region) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const ring of region.paths) {
    for (const { x, y } of ring) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Maps every ring point, e.g. from the scene into a layer's coordinates. */
export function mapRegion(region: Region, fn: (p: Pt) => Pt, featherScale = 1): Region {
  return { paths: region.paths.map((ring) => ring.map(fn)), feather: region.feather * featherScale };
}
