import { FabricImage, Group, util, type FabricObject } from "fabric";
import type { DesignEditor } from "../../engine/editor";
import type { Pt } from "../../engine/region";
import { toHex } from "../../ui/kit/paint";

let pixel: CanvasRenderingContext2D | undefined;

export const inPrintArea = ({ area }: DesignEditor, p: Pt) =>
  p.x >= area.x && p.y >= area.y && p.x <= area.x + area.w && p.y <= area.y + area.h;

/** The colour under `p`: the artwork's own, or the shirt photo's where nothing is printed. */
export function sampleColor(editor: DesignEditor, p: Pt): string | null {
  const { canvas } = editor;
  pixel ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
  const ctx = pixel;
  const scale = editor.zoom * canvas.getRetinaScaling();
  const read = (objects: FabricObject[]) => {
    ctx.resetTransform();
    ctx.clearRect(0, 0, 1, 1);
    ctx.setTransform(scale, 0, 0, scale, 0.5 - p.x * scale, 0.5 - p.y * scale);
    for (const o of objects) o.render(ctx);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return { r, g, b, a: a / 255 };
  };
  const artwork = inPrintArea(editor, p) ? editor.objects().filter((o) => o.visible) : [];
  const ink = read(artwork);
  if (ink.a > 0.95) return toHex({ ...ink, a: 1 });
  const photo = canvas.backgroundImage;
  // Translucent ink looks like its mix with the shirt.
  const seen = read(photo instanceof FabricImage ? [photo, ...artwork] : artwork);
  return seen.a > 0.5 ? toHex({ ...seen, a: 1 }) : null;
}

/** The top-most painted object at `p`, and the layer it belongs to. */
export function hitLayer(editor: DesignEditor, p: Pt): { layer: FabricObject; part: FabricObject } | null {
  const { x, y } = util.transformPoint(p, editor.canvas.viewportTransform);
  const top = (objects: FabricObject[]) => objects.findLast((o) => o.visible && !editor.canvas.isTargetTransparent(o, x, y));
  const layer = top(editor.objects());
  if (!layer) return null;
  let part = layer;
  while (part instanceof Group) {
    const child = top(part.getObjects());
    if (!child) break;
    part = child;
  }
  return { layer, part };
}
