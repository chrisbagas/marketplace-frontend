import { util, type FabricImage, type FabricObject } from "fabric";
import { ExportCanvas } from "./canvas";
import type { Area, Shading } from "./types";
import { renderUncached } from "./uncached";

/** Draws enlivened layers (and an optional background) into a fresh canvas of `width × height`. */
export async function renderLayers(opts: {
  json: object[]; area: Area; width: number; height: number;
  /** Scene → output transform: uniform scale + translation. */
  scale: number; tx: number; ty: number;
  background?: FabricImage | null;
  /** Solid fill under everything (areas the background photo does not cover). */
  fill?: string;
  /** Mockups only: folds and texture of the background photo over the artwork. */
  shading?: Shading;
}): Promise<HTMLCanvasElement> {
  await document.fonts?.ready;
  const objects = await util.enlivenObjects<FabricObject>(opts.json);
  objects.forEach(renderUncached);
  // A 1 × 1 canvas: toCanvasElement renders into its own correctly sized element.
  const c = new ExportCanvas(undefined, {
    width: 1, height: 1, enableRetinaScaling: false, renderOnAddRemove: false, skipOffscreen: false,
  });
  c.area = opts.area;
  if (opts.shading) c.renderer.cloth.settings = opts.shading;
  if (opts.background) c.backgroundImage = opts.background;
  if (opts.fill) c.backgroundColor = opts.fill;
  c.add(...objects);
  c.viewportTransform = [opts.scale, 0, 0, opts.scale, opts.tx, opts.ty];
  const out = c.toCanvasElement(1, { width: opts.width, height: opts.height });
  c.backgroundImage = undefined; // owned by the caller
  void c.dispose();
  return out;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = "image/png") {
  const { promise, resolve, reject } = Promise.withResolvers<Blob>();
  canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Gagal membuat gambar."))), type);
  return promise;
}

// CRC-32 for the PNG chunk written below.
let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Inserts a pHYs chunk so print software reads the intended DPI from the PNG. */
export async function withPngDpi(png: Blob, dpi: number): Promise<Blob> {
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  view.setUint32(8, ppm);
  view.setUint32(12, ppm);
  chunk[16] = 1; // unit: metre
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  // Signature (8) + IHDR chunk (4 + 4 + 13 + 4 = 25): pHYs must come before IDAT.
  const head = 33;
  return new Blob([png.slice(0, head), chunk, png.slice(head)], { type: "image/png" });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
