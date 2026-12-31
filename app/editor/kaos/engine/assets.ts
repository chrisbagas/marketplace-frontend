import { FabricImage, classRegistry, util, type FabricObject, type ImageProps } from "fabric";
import type { AssetStore } from "./types";

type Element = HTMLImageElement | HTMLCanvasElement;
type Entry = { url: string; name?: string; type: string; blob?: Blob; element: Element; objectUrl: boolean };

// Decoded elements by asset id. Module-level so KKImage.fromObject (called by Fabric's
// class registry, without an editor reference) can enliven images without reloading them.
const elements = new Map<string, Element>();

let counter = 0;
export const newId = (prefix: string) =>
  `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export class Assets implements AssetStore {
  private entries = new Map<string, Entry>();

  async put(blob: Blob, name?: string) {
    const id = newId("a");
    await this.load(id, blob, name);
    return { id, url: this.entries.get(id)!.url };
  }

  /** Decodes `blob` under a known id (autosave restore). */
  async load(id: string, blob: Blob, name?: string) {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
    this.entries.set(id, { url, name, type: blob.type, blob, element: img, objectUrl: true });
    elements.set(id, img);
  }

  putCanvas(canvas: HTMLCanvasElement) {
    const id = newId("c");
    const url = canvas.toDataURL("image/png");
    this.entries.set(id, { url, type: "image/png", element: canvas, objectUrl: false });
    elements.set(id, canvas);
    return { id, url };
  }

  url(id: string) {
    return this.entries.get(id)?.url;
  }

  async blob(id: string) {
    const e = this.entries.get(id);
    if (!e) return undefined;
    e.blob ??= await (await fetch(e.url)).blob();
    return e.blob;
  }

  has(id: string) {
    return this.entries.has(id);
  }

  element(id: string) {
    return this.entries.get(id)?.element;
  }

  name(id: string) {
    return this.entries.get(id)?.name;
  }

  isVector(id: string) {
    return this.entries.get(id)?.type === "image/svg+xml";
  }

  ids() {
    return this.entries.keys();
  }

  dispose() {
    for (const [id, e] of this.entries) {
      if (e.objectUrl) URL.revokeObjectURL(e.url);
      elements.delete(id);
    }
    this.entries.clear();
  }
}

/**
 * Image layer class. Serializes asset-backed images without their pixels (`src: ""`, the
 * `kkAssetId` is enough) and enlivens them from the decoded-element cache, so history
 * snapshots stay small and undo is instant.
 */
export class KKImage extends FabricImage {
  static type = "Image";
  declare kkAssetId?: string;

  getSrc(filtered?: boolean) {
    if (!filtered && this.kkAssetId && elements.has(this.kkAssetId)) return "";
    return super.getSrc(filtered);
  }

  static async fromObject(input: object, options?: { signal?: AbortSignal }): Promise<FabricImage> {
    const serialized = input as Parameters<typeof FabricImage.fromObject>[0] & { kkAssetId?: string };
    const el = serialized.kkAssetId ? elements.get(serialized.kkAssetId) : undefined;
    if (!el) return super.fromObject(serialized, options);
    // Mirrors FabricImage.fromObject, minus loading `src`.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { filters: f, resizeFilter: rf, src: _src, crossOrigin: _cross, type: _type, ...object } = serialized;
    const [filters = [], [resizeFilter] = [], hydrated = {}] = await Promise.all([
      f && util.enlivenObjects<NonNullable<FabricImage["filters"]>[number]>(f, options),
      rf && util.enlivenObjects<NonNullable<FabricImage["filters"]>[number]>([rf], options),
      util.enlivenObjectEnlivables<Record<string, unknown>>(object, options),
    ]);
    // `hydrated` holds the enlivened clipPath/shadow; the serialized props are typed as plain JSON.
    const props = { ...object, filters, resizeFilter, ...hydrated } as Partial<ImageProps>;
    return new this(el, props);
  }
}
classRegistry.setClass(KKImage);

/** Plain JSON objects from serialization with asset-backed images stripped of their src. */
export function scrubAssets(json: Record<string, unknown>) {
  if (typeof json.kkAssetId === "string" && elements.has(json.kkAssetId) && json.src) json.src = "";
  const children = json.objects;
  if (Array.isArray(children)) for (const c of children) scrubAssets(c);
  if (json.clipPath && typeof json.clipPath === "object") scrubAssets(json.clipPath as Record<string, unknown>);
  return json;
}

/** True for PNG, JPEG, WebP or SVG content (checks the bytes, not the name or MIME). */
export async function imageKind(blob: Blob): Promise<"png" | "jpeg" | "webp" | "svg" | null> {
  const b = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  const head = await blob.slice(0, 1024).text();
  if (/<svg[\s>]/i.test(head)) return "svg";
  return null;
}

export const isImage = (o: FabricObject): o is FabricImage => o instanceof FabricImage;
