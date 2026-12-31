export type Side = "front" | "back" | "left" | "right";
export type Area = { x: number; y: number; w: number; h: number };
export type LayerKind = "image" | "text" | "shape" | "element" | "drawing" | "group";
export type BlendMode =
  | "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten" | "color-dodge" | "color-burn"
  | "hard-light" | "soft-light" | "difference" | "exclusion" | "hue" | "saturation" | "color" | "luminosity";

export interface LayerInfo {
  id: string; name: string; kind: LayerKind; visible: boolean; locked: boolean; opacity: number; blend: BlendMode;
  hasMask: boolean; clipped: boolean; thumbnail?: string; dpi?: number;
}

export interface EditorState {
  ready: boolean; side: Side;
  /** Panel order: top-most first. */
  layers: LayerInfo[];
  selectedIds: string[]; tool: string; zoom: number;
  canUndo: boolean; canRedo: boolean;
  background: { custom: boolean; name?: string };
  /** A pixel selection exists (see `editor.region`). */
  hasRegion: boolean;
  paintTarget: "layer" | "mask";
  shading: Shading;
  /** The canvas shows the end result without editing aids. */
  previewMode: boolean;
  /** Open panel beside the canvas: a library id, or on phones also one of the bottom tabs. */
  panel: string | null;
  saveStatus: "saved" | "saving" | "error";
  /** Bumps on every change, including live edits. */
  revision: number;
}

/** How the shirt shows through the artwork in mockups (never in print files); strengths 0–100. */
export interface Shading { on: boolean; folds: number; texture: number }

/** Placement of a custom background photo, relative to its fitted (contained) size. */
export interface BackgroundPlacement { x: number; y: number; scale: number }

export interface AssetStore {
  put(blob: Blob, name?: string): Promise<{ id: string; url: string }>;
  /** Takes ownership of `canvas`; do not draw on it afterwards. */
  putCanvas(canvas: HTMLCanvasElement): { id: string; url: string };
  url(id: string): string | undefined;
  blob(id: string): Promise<Blob | undefined>;
}

export const SCENE = { w: 640, h: 800 } as const;
