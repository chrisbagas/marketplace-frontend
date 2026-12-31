// Paint model shared by the color picker and Fabric objects, plus the color math the kit needs.
// Gradient angles follow CSS `linear-gradient`: 0° = bottom → top, 90° = left → right (clockwise),
// so UI previews (`paintToCss`) and canvas output (`toFabricFill`) look identical.
import { Gradient } from "fabric";

export type GradientStop = { offset: number; color: string };
export type GradientPaint = { type: "linear" | "radial"; angle: number; stops: GradientStop[] };
/** string = CSS color (`#rrggbb` or `rgba()`); `null` (where accepted) = no paint. */
export type Paint = string | GradientPaint;

/** r/g/b 0–255, a 0–1 */
export type RGBA = { r: number; g: number; b: number; a: number };
/** h 0–360, s/v 0–1, a 0–1 */
export type HSVA = { h: number; s: number; v: number; a: number };

type Size = { width: number; height: number };

export function isGradient(p: unknown): p is GradientPaint {
  return typeof p === "object" && p !== null && "stops" in p && Array.isArray((p as GradientPaint).stops);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

let parseCtx: CanvasRenderingContext2D | null | undefined;

/** Parses #rgb(a), #rrggbb(aa), rgb()/rgba(), `transparent`, and (in the browser) any CSS color. */
export function parseColor(input: string): RGBA | null {
  const s = input.trim().toLowerCase();
  if (!s) return null;
  if (s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (s[0] === "#") {
    const h = s.slice(1);
    if (!/^[0-9a-f]+$/.test(h)) return null;
    if (h.length === 3 || h.length === 4) {
      const [r, g, b, a] = [...h].map((c) => parseInt(c + c, 16));
      return { r, g, b, a: h.length === 4 ? round2(a / 255) : 1 };
    }
    if (h.length === 6 || h.length === 8) {
      const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
      return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? round2(n(6) / 255) : 1 };
    }
    return null;
  }
  const m = /^rgba?\(([^)]*)\)$/.exec(s);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const ch = (p: string) => (p.endsWith("%") ? (parseFloat(p) / 100) * 255 : parseFloat(p));
    const [r, g, b] = parts.slice(0, 3).map(ch);
    const a = parts[3] === undefined ? 1 : parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    if ([r, g, b, a].some(Number.isNaN)) return null;
    return { r: clamp(Math.round(r), 0, 255), g: clamp(Math.round(g), 0, 255), b: clamp(Math.round(b), 0, 255), a: clamp(a, 0, 1) };
  }
  // Named colors, hsl(), etc.: let the browser normalize, then parse its #hex / rgba() output.
  if (typeof document === "undefined") return null;
  if (parseCtx === undefined) parseCtx = document.createElement("canvas").getContext("2d");
  if (!parseCtx) return null;
  parseCtx.fillStyle = "#010203";
  parseCtx.fillStyle = s;
  const out = String(parseCtx.fillStyle);
  if (out === "#010203" && s !== "#010203") return null;
  return out[0] === "#" || out.startsWith("rgb") ? parseColor(out) : null;
}

const hex2 = (n: number) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, "0");

export function toHex({ r, g, b }: RGBA): string {
  return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
}

/** `#rrggbb` when opaque, `rgba(r, g, b, a)` otherwise. */
export function formatColor(c: RGBA): string {
  const a = round2(clamp(c.a, 0, 1));
  return a >= 1 ? toHex(c) : `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${a})`;
}

/** Canonical form of any CSS color (falls back to the input when unparseable). */
export function normalizeColor(input: string): string {
  const c = parseColor(input);
  return c ? formatColor(c) : input;
}

export function hsvToRgb({ h, s, v, a }: HSVA): RGBA {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return { r: Math.round(f(5) * 255), g: Math.round(f(3) * 255), b: Math.round(f(1) * 255), a };
}

export function rgbToHsv({ r, g, b, a }: RGBA): HSVA {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  let h = 0;
  if (d) {
    if (max === R) h = ((G - B) / d) % 6;
    else if (max === G) h = (B - R) / d + 2;
    else h = (R - G) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max, a };
}

/** Relative luminance 0–1 (sRGB), handy to choose readable text/borders over a color. */
export function luminance({ r, g, b }: RGBA): number {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function sortStops(stops: GradientStop[]): GradientStop[] {
  return [...stops].sort((a, b) => a.offset - b.offset);
}

/** CSS value for previews (`background`). `null` → `transparent`. */
export function paintToCss(paint: Paint | null): string {
  if (paint === null) return "transparent";
  if (!isGradient(paint)) return paint;
  const stops = sortStops(paint.stops)
    .map((s) => `${s.color} ${round2(s.offset * 100)}%`)
    .join(", ");
  return paint.type === "radial"
    ? `radial-gradient(circle farthest-corner at 50% 50%, ${stops})`
    : `linear-gradient(${round2(paint.angle)}deg, ${stops})`;
}

/** Linear gradient endpoints in a w×h box, matching CSS gradient-line length. */
function linearCoords(angle: number, { width: w, height: h }: Size) {
  const rad = (angle * Math.PI) / 180;
  const dx = Math.sin(rad), dy = -Math.cos(rad);
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  const cx = w / 2, cy = h / 2;
  return { x1: cx - dx * half, y1: cy - dy * half, x2: cx + dx * half, y2: cy + dy * half };
}

/**
 * Paint → value for a Fabric `fill`/`stroke`. Gradients use pixel coords relative to the
 * object's top-left (`size` = the object's own width/height, unscaled).
 */
export function toFabricFill(paint: Paint | null, size: Size): string | Gradient<"linear" | "radial"> | null {
  if (paint === null) return null;
  if (!isGradient(paint)) return paint;
  const colorStops = sortStops(paint.stops).map((s) => {
    const c = parseColor(s.color) ?? { r: 0, g: 0, b: 0, a: 1 };
    return { offset: clamp(s.offset, 0, 1), color: toHex(c), opacity: round2(c.a) };
  });
  if (paint.type === "radial") {
    const cx = size.width / 2, cy = size.height / 2;
    const r2 = Math.hypot(size.width, size.height) / 2;
    return new Gradient<"radial">({
      type: "radial",
      gradientUnits: "pixels",
      coords: { x1: cx, y1: cy, r1: 0, x2: cx, y2: cy, r2 },
      colorStops,
    });
  }
  return new Gradient<"linear">({
    type: "linear",
    gradientUnits: "pixels",
    coords: linearCoords(paint.angle, size),
    colorStops,
  });
}

type FabricGradientLike = {
  type: string;
  coords?: Record<string, number>;
  colorStops?: { offset: number; color: string; opacity?: number }[];
  gradientUnits?: string;
};

/** Fabric `fill`/`stroke` value → Paint. Patterns and empty fills → `null`. */
export function fromFabricFill(fill: unknown, size: Size): Paint | null {
  if (fill === null || fill === undefined || fill === "") return null;
  if (typeof fill === "string") {
    const c = parseColor(fill);
    if (!c) return fill;
    return c.a === 0 ? null : formatColor(c);
  }
  if (typeof fill !== "object") return null;
  const g = fill as FabricGradientLike;
  if ((g.type !== "linear" && g.type !== "radial") || !Array.isArray(g.colorStops)) return null;
  const stops = sortStops(
    g.colorStops.map((s) => {
      const c = parseColor(s.color) ?? { r: 0, g: 0, b: 0, a: 1 };
      return { offset: clamp(s.offset, 0, 1), color: formatColor({ ...c, a: c.a * (s.opacity ?? 1) }) };
    }),
  );
  if (g.type === "radial") return { type: "radial", angle: 0, stops };
  const k = g.coords ?? {};
  const sx = g.gradientUnits === "percentage" ? size.width : 1;
  const sy = g.gradientUnits === "percentage" ? size.height : 1;
  const dx = ((k.x2 ?? 0) - (k.x1 ?? 0)) * sx;
  const dy = ((k.y2 ?? 0) - (k.y1 ?? 0)) * sy;
  let angle = dx || dy ? (Math.atan2(dx, -dy) * 180) / Math.PI : 90;
  if (angle < 0) angle += 360;
  return { type: "linear", angle: Math.round(angle * 10) / 10, stops };
}
