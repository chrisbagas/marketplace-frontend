import type { FabricImage } from "fabric";
import type { Area, Shading } from "./types";

/**
 * Makes artwork look printed on the garment: the folds of the shirt photo and a knit texture
 * are laid over the artwork. Mockup only, never part of a print file.
 */

export const DEFAULT_SHADING: Shading = { on: true, folds: 60, texture: 40 };

/** Fold maps in the photo's own pixel frame, so they follow the photo wherever it is placed. */
interface Relief {
  /** Black (shadow = multiply) and white (highlight = screen) with alpha, at full strength. */
  folds: HTMLCanvasElement;
  /** Opaque where the photo shows the garment. */
  garment: HTMLCanvasElement;
  /** Light garment: lightening layers are invisible on it. */
  light: boolean;
}

const MAX_MAP = 1000;
/** Radii in scene px: photo noise, fold smoothing, local average the folds are measured against. */
const FINE = 1;
const COARSE = 5;
const LOCAL = 58;
const SHADOW = 0.8;
const HIGHLIGHT = 0.11;

const reliefs = new WeakMap<object, { key: string; relief: Relief | null }>();

/** The (cached) relief of a placed garment photo; null when the photo misses the print area. */
function reliefOf(photo: FabricImage, area: Area): Relief | null {
  const el = photo.getElement();
  const [scale, , , , cx, cy] = photo.calcTransformMatrix();
  // The area in photo pixels: what the garment looks like there decides what counts as garment.
  const box = {
    x: (area.x - cx) / scale + photo.width / 2, y: (area.y - cy) / scale + photo.height / 2,
    w: area.w / scale, h: area.h / scale,
  };
  const key = [box.x, box.y, box.w, box.h].map(Math.round).join();
  const hit = reliefs.get(el);
  if (hit?.key === key) return hit.relief;
  const relief = buildRelief(el, photo.width, photo.height, box, scale);
  reliefs.set(el, { key, relief });
  return relief;
}

function buildRelief(el: CanvasImageSource, pw: number, ph: number, box: Area, scale: number): Relief | null {
  const k = Math.min(1, MAX_MAP / Math.max(pw, ph));
  const w = Math.max(1, Math.round(pw * k));
  const h = Math.max(1, Math.round(ph * k));
  const x0 = Math.max(0, Math.round(box.x * k)), x1 = Math.min(w, Math.round((box.x + box.w) * k));
  const y0 = Math.max(0, Math.round(box.y * k)), y1 = Math.min(h, Math.round((box.y + box.h) * k));
  if (x1 <= x0 || y1 <= y0) return null;

  const read = newCanvas(w, h).getContext("2d", { willReadFrequently: true })!;
  read.imageSmoothingQuality = "high";
  read.drawImage(el, 0, 0, w, h);
  const image = read.getImageData(0, 0, w, h);
  const px = image.data;
  const n = w * h;
  const luma = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) luma[i] = 0.2126 * px[p] + 0.7152 * px[p + 1] + 0.0722 * px[p + 2];

  const histogram = new Uint32Array(256);
  let count = 0;
  for (let y = y0; y < y1; y++) {
    for (let i = y * w + x0; i < y * w + x1; i++) {
      if (px[i * 4 + 3] < 128) continue;
      histogram[Math.round(luma[i])]++;
      count++;
    }
  }
  if (!count) return null;
  const percentile = (q: number) => {
    let seen = 0;
    for (let v = 0; v < 256; v++) if ((seen += histogram[v]) >= q * count) return v;
    return 255;
  };
  const lo = percentile(0.01), hi = percentile(0.99);
  const median = percentile(0.5);

  // Weight 1 on pixels as bright as the garment, fading to 0 for the backdrop, so a bright
  // wall behind a black shirt never leaks into the local average (no halo at the edges).
  const range = Math.max(24, hi - lo);
  const weight = new Float32Array(n);
  const value = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const l = luma[i];
    const inside = 2 * Math.min(1 + (l - lo) / range, 1 + (hi - l) / range);
    const v = px[i * 4 + 3] < 128 ? 0 : clamp01(inside);
    weight[i] = v;
    value[i] = v * Math.log(l + 6);
  }

  const unit = k / scale; // map px per scene px
  const smooth = (radius: number) => {
    const r = Math.max(1, Math.round(radius * unit));
    const sum = blur(value, w, h, r);
    const norm = blur(weight, w, h, r);
    for (let i = 0; i < n; i++) sum[i] = norm[i] > 1e-3 ? sum[i] / norm[i] : NaN;
    return { mean: sum, norm };
  };
  const fine = smooth(FINE).mean;
  const { mean: coarse, norm: near } = smooth(COARSE);
  const local = smooth(LOCAL).mean;

  // Height of each pixel against its surroundings, in log brightness.
  const typical = Math.log(median + 6);
  const relief = local;
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(coarse[i])) {
      relief[i] = 0;
      continue;
    }
    const detail = Number.isNaN(fine[i]) ? 0 : fine[i] - coarse[i];
    // Keep crisp ridges and seams, drop camera and compression noise (about one grey level).
    const noise = Math.exp(-coarse[i]);
    const crisp = Math.sign(detail) * Math.max(0, Math.abs(detail) - noise);
    relief[i] = coarse[i] + crisp - (0.65 * local[i] + 0.35 * typical);
  }
  let energy = 0;
  for (let y = y0; y < y1; y++) for (let i = y * w + x0; i < y * w + x1; i++) energy += Math.abs(relief[i]);
  // Normalized contrast: a black shirt's faint folds read as clearly as a white one's. The
  // floor keeps a truly flat photo flat instead of amplifying its noise.
  const gain = 1 / Math.max(0.025, energy / ((x1 - x0) * (y1 - y0)));

  const folds = newCanvas(w, h);
  const garment = newCanvas(w, h);
  const mask = new ImageData(w, h);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = relief[i] * gain;
    const cover = clamp01(near[i] * 2.5); // also bridges small prints on the garment
    const shadow = SHADOW / (1 + Math.exp(r + 1.6));
    const shine = HIGHLIGHT / (1 + Math.exp(2.9 - 2 * r));
    const alpha = 1 - (1 - shadow) * (1 - shine);
    px[p] = px[p + 1] = px[p + 2] = (255 * shine) / alpha;
    px[p + 3] = 255 * alpha * cover;
    mask.data[p + 3] = 255 * cover;
  }
  folds.getContext("2d")!.putImageData(image, 0, 0);
  garment.getContext("2d")!.putImageData(mask, 0, 0);
  return { folds, garment, light: median > 128 };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function newCanvas(width: number, height: number) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}

/** Two box passes, smooth enough here; cost does not depend on the radius. Zero outside the image. */
function blur(src: Float32Array, w: number, h: number, r: number) {
  let a = src;
  let b = new Float32Array(src.length);
  const norm = 1 / (2 * r + 1);
  const columns = new Float64Array(w);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      for (let x = 0; x < Math.min(r, w); x++) sum += a[row + x];
      for (let x = 0; x < w; x++) {
        if (x + r < w) sum += a[row + x + r];
        b[row + x] = sum * norm;
        if (x >= r) sum -= a[row + x - r];
      }
    }
    // The first pass must not write into the caller's array.
    const out = a === src ? new Float32Array(src.length) : a;
    columns.fill(0);
    for (let y = 0; y < Math.min(r, h); y++) for (let x = 0; x < w; x++) columns[x] += b[y * w + x];
    for (let y = 0; y < h; y++) {
      const row = y * w;
      const enter = y + r < h ? (y + r) * w : -1;
      const leave = y >= r ? (y - r) * w : -1;
      for (let x = 0; x < w; x++) {
        if (enter >= 0) columns[x] += b[enter + x];
        out[row + x] = columns[x] * norm;
        if (leave >= 0) columns[x] -= b[leave + x];
      }
    }
    a = out;
  }
  return a;
}

// ------------------------------------------------------------------ knit texture

/** The tile covers this many scene px; one stitch is 1 × 1 scene px (about 1.2 mm). */
const TILE = 64;
/** Tile pixels per scene px, prefiltered so the knit never shimmers or makes moiré when small. */
const LEVELS = [8, 4, 2, 1];
let knit: HTMLCanvasElement[] | undefined;

function knitTiles() {
  if (knit) return knit;
  const size = TILE * LEVELS[0];
  // Uneven yarn: horizontal streaks plus some grain, wrapping at the tile's edges.
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const noise = (cols: number, rows: number) => {
    const grid = Float32Array.from({ length: cols * rows }, random);
    return (u: number, v: number) => {
      const x = u * cols, y = v * rows;
      const xi = Math.floor(x), yi = Math.floor(y);
      const at = (i: number, j: number) => grid[(j % rows) * cols + (i % cols)];
      const fx = x - xi, fy = y - yi;
      return (at(xi, yi) * (1 - fx) + at(xi + 1, yi) * fx) * (1 - fy) + (at(xi, yi + 1) * (1 - fx) + at(xi + 1, yi + 1) * fx) * fy;
    };
  };
  const yarn = noise(10, TILE);
  const column = noise(TILE, 6);
  const grain = noise(TILE, TILE);
  const image = new ImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size, v = (y + 0.5) / size;
      const side = Math.abs(((u * TILE) % 1) - 0.5) * 2; // 0 = middle of the column, 1 = groove
      const loop = 0.5 + 0.5 * Math.cos(2 * Math.PI * (v * TILE + side - 0.5)); // slanted legs: "V"
      const stitch = 0.14 * loop + 0.14 * side ** 4 + 0.06 * (1 - side) ** 4;
      const uneven = 0.08 * yarn(u, v) + 0.05 * column(u, v) + 0.2 * grain(u, v);
      image.data[(y * size + x) * 4 + 3] = 255 * Math.max(0, stitch + uneven - 0.14);
    }
  }
  let tile = newCanvas(size, size);
  tile.getContext("2d")!.putImageData(image, 0, 0);
  knit = [tile];
  for (let i = 1; i < LEVELS.length; i++) {
    const half = newCanvas(tile.width / 2, tile.height / 2);
    half.getContext("2d")!.drawImage(tile, 0, 0, half.width, half.height);
    knit.push((tile = half));
  }
  return knit;
}

// ------------------------------------------------------------------ rendering

/** Blend modes that already take the folds from the shirt underneath them. */
const FROM_BACKDROP: Record<string, true | undefined> = {
  multiply: true, darken: true, "color-burn": true, overlay: true, "soft-light": true, hue: true, saturation: true, color: true,
};
/** Blend modes that leave a light garment unchanged. */
const LIGHTEN: Record<string, true | undefined> = { screen: true, lighten: true, "color-dodge": true };

/** The cloth effect of one canvas. */
export class Cloth {
  /** Off until asked for, so no export gets it by accident. */
  settings: Shading = { ...DEFAULT_SHADING, on: false };
  /** While the photo is being dragged: keep the measured folds, they move along with it. */
  hold = false;
  private relief: Relief | null = null;
  private layer: HTMLCanvasElement | null = null;
  private key: unknown[] = [];

  /** Measures the photo if needed; false when there is nothing to show. */
  prepare(photo: FabricImage, area: Area) {
    const { on, folds, texture } = this.settings;
    if (!on || (!folds && !texture)) return false;
    if (!this.hold || !this.relief) this.relief = reliefOf(photo, area);
    return !!this.relief;
  }

  /** False for layers whose blend mode shows the shirt's own folds (they would double up). */
  shades(blend: string) {
    return !FROM_BACKDROP[blend] && !(this.relief?.light && LIGHTEN[blend]);
  }

  /** Replaces `art` (the isolated artwork, with its transform set) by the folds and knit on it. */
  shade(art: CanvasRenderingContext2D, photo: FabricImage, area: Area) {
    const cloth = this.cloth(art, photo, area);
    art.save();
    art.resetTransform();
    art.globalCompositeOperation = "source-in";
    art.drawImage(cloth, 0, 0);
    art.restore();
  }

  /** Folds and knit over the whole area; redrawn only when the view, photo or settings change. */
  private cloth(target: CanvasRenderingContext2D, photo: FabricImage, area: Area) {
    const relief = this.relief!;
    const { width, height } = target.canvas;
    const view = target.getTransform();
    const place = photo.calcTransformMatrix();
    const { folds, texture } = this.settings;
    const key = [
      relief, width, height, folds, texture, view.a, view.d, view.e, view.f, ...place, area.x, area.y, area.w, area.h,
    ];
    if (this.layer && key.every((v, i) => v === this.key[i])) return this.layer;
    this.key = key;
    this.layer ??= document.createElement("canvas");
    const layer = this.layer;
    if (layer.width !== width || layer.height !== height) {
      layer.width = width;
      layer.height = height;
    }
    const ctx = layer.getContext("2d")!;
    ctx.save();
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(view);
    ctx.imageSmoothingQuality = "high";
    ctx.beginPath();
    ctx.rect(area.x, area.y, area.w, area.h);
    ctx.clip();
    const { width: pw, height: ph } = photo;
    if (texture) {
      const tiles = knitTiles();
      let level = LEVELS.findLastIndex((l) => l >= view.a * 1.4);
      if (level < 0) level = 0;
      const pattern = ctx.createPattern(tiles[level], "repeat")!;
      pattern.setTransform(new DOMMatrix().scale(1 / LEVELS[level]));
      ctx.fillStyle = pattern;
      ctx.globalAlpha = texture / 100;
      ctx.fillRect(area.x, area.y, area.w, area.h);
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "destination-in";
      ctx.transform(...place);
      ctx.drawImage(relief.garment, -pw / 2, -ph / 2, pw, ph);
      ctx.restore();
    }
    ctx.globalAlpha = folds / 100;
    ctx.transform(...place);
    ctx.drawImage(relief.folds, -pw / 2, -ph / 2, pw, ph);
    ctx.restore();
    return layer;
  }
}
