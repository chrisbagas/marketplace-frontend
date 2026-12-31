import type { DesignEditor } from "../../engine/editor";
import type { Pt } from "../../engine/region";

const SVG = "http://www.w3.org/2000/svg";
const DASH = 4;

/** A selection being drawn. */
export interface Draft {
  /** Closed outline, or an open trail when `open`. */
  line: Pt[];
  open?: boolean;
  /** Corners of a polygon in progress; the first one closes it. */
  dots?: Pt[];
  /** The pointer is on the first dot. */
  closing?: boolean;
}

const pathData = (points: Pt[], open?: boolean) =>
  points.length ? `M${points.map((p) => `${p.x} ${p.y}`).join("L")}${open ? "" : "Z"}` : "";

/**
 * Draws the pixel selection above the canvas. It is a separate SVG, so the animation repaints
 * neither the artwork nor other overlays; panning and zooming only change one transform.
 */
class SelectionView {
  private readonly svg = document.createElementNS(SVG, "svg");
  private readonly world = document.createElementNS(SVG, "g");
  private readonly region: SVGPathElement[];
  private readonly draft: SVGPathElement[];
  private readonly dots: SVGPathElement[];
  private readonly first: SVGPathElement[];
  private readonly reduced = matchMedia("(prefers-reduced-motion: reduce)");
  private animations: Animation[] = [];
  private drawing = false;
  private replacing = false;
  private readonly cleanups: (() => void)[];

  constructor(private readonly editor: DesignEditor) {
    const { canvas } = editor;
    this.svg.setAttribute("aria-hidden", "true");
    this.svg.dataset.ants = "";
    this.svg.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;will-change:transform";
    this.svg.append(this.world);
    // White under a black dash: visible on every shirt colour.
    this.region = [this.path("#fff", 1.5), this.path("#000", 1.5, DASH)];
    this.draft = [this.path("#fff", 1.5), this.path("#000", 1.5, DASH)];
    this.dots = [this.path("#000", 8), this.path("#fff", 5.5)];
    this.first = [this.path("#000", 13), this.path("#fff", 10.5), this.path("#0e7a52", 6)];
    canvas.wrapperEl.append(this.svg);
    const motion = () => this.refresh();
    this.reduced.addEventListener("change", motion);
    this.cleanups = [
      editor.on("region", () => this.showRegion()),
      canvas.on("after:render", () => this.sync()),
      () => this.reduced.removeEventListener("change", motion),
    ];
    this.showRegion();
    this.sync();
  }

  dispose() {
    for (const c of this.cleanups) c();
    this.animations.forEach((a) => a.cancel());
    this.svg.remove();
  }

  /** Shows (or with null, ends) a selection in progress; `replacing` hides the current one meanwhile. */
  setDraft(draft: Draft | null, replacing = false) {
    this.drawing = !!draft;
    this.replacing = replacing;
    const d = draft ? pathData(draft.line, draft.open) : "";
    for (const p of this.draft) p.setAttribute("d", d);
    // Zero-length segments with round caps: dots that keep their size at every zoom.
    const dots = (draft?.dots ?? []).map(({ x, y }) => `M${x} ${y}h0`);
    for (const p of this.dots) p.setAttribute("d", dots.slice(1).join(""));
    for (const p of this.first) p.setAttribute("d", dots[0] ?? "");
    this.first[2].setAttribute("stroke-width", draft?.closing ? "10.5" : "6");
    this.refresh();
  }

  /** Previews moving the selection. */
  setOffset(x: number, y: number) {
    for (const p of this.region) p.setAttribute("transform", `translate(${x} ${y})`);
  }

  private path(stroke: string, width: number, dash?: number) {
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("fill", "none");
    p.setAttribute("stroke", stroke);
    p.setAttribute("stroke-width", String(width));
    p.setAttribute("stroke-linecap", dash ? "butt" : "round");
    p.setAttribute("stroke-linejoin", "round");
    p.setAttribute("vector-effect", "non-scaling-stroke");
    if (dash) p.setAttribute("stroke-dasharray", `${dash} ${dash}`);
    this.world.append(p);
    return p;
  }

  private showRegion() {
    const d = this.editor.region?.paths.map((ring) => pathData(ring)).join("") ?? "";
    for (const p of this.region) p.setAttribute("d", d);
    this.setOffset(0, 0);
    this.refresh();
  }

  private refresh() {
    const showRegion = !!this.editor.region && !(this.drawing && this.replacing);
    for (const p of this.region) p.style.display = showRegion ? "" : "none";
    const animate = (showRegion || this.drawing) && !this.reduced.matches;
    if (animate && !this.animations.length) {
      this.animations = [this.region[1], this.draft[1]].map((p) => p.animate(
        [{ strokeDashoffset: "0" }, { strokeDashoffset: String(-2 * DASH) }],
        // One repaint per pixel of travel is enough for the marching effect.
        { duration: 700, iterations: Infinity, easing: `steps(${2 * DASH})` },
      ));
    } else if (!animate) {
      this.animations.forEach((a) => a.cancel());
      this.animations = [];
    }
  }

  private sync() {
    const { viewportTransform, preview } = this.editor.canvas;
    const transform = `matrix(${viewportTransform.join(" ")})`;
    if (this.world.getAttribute("transform") !== transform) this.world.setAttribute("transform", transform);
    const display = preview ? "none" : "";
    if (this.svg.style.display !== display) this.svg.style.display = display;
  }
}

const views = new WeakMap<DesignEditor, SelectionView>();

export const selectionView = (editor: DesignEditor) => views.get(editor)!;

export function installAnts(editor: DesignEditor) {
  const view = new SelectionView(editor);
  views.set(editor, view);
  return () => view.dispose();
}
