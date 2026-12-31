import {
  ActiveSelection, FabricImage, FabricObject, Group, Point, util, type TMat2D, type TPointerEvent, type TPointerEventInfo,
} from "fabric";
import { SIDES, sideLabel, stockTemplates } from "../templates";
import { Assets, KKImage, imageKind, newId, scrubAssets } from "./assets";
import { PrintCanvas, printPosition } from "./canvas";
import { canvasToBlob, renderLayers, withPngDpi } from "./export";
import type { EditorFeature, ToolDef } from "./feature";
import { installKeys, isTypingTarget } from "./keys";
import type { Region } from "./region";
import { DEFAULT_SHADING } from "./shading";
import { clearDesign, loadDesign, saveDesign, type SavedAsset, type SavedBackground, type SavedDesign } from "./storage";
import {
  SCENE, type Area, type BackgroundPlacement, type BlendMode, type EditorState, type LayerInfo, type LayerKind, type Shading,
  type Side,
} from "./types";

/** Layer metadata stored as custom Fabric properties (see the contract's layer model). */
export type LayerMeta = {
  kkId?: string; kkName?: string; kkKind?: LayerKind; kkLocked?: boolean; kkAssetId?: string;
  kkMask?: unknown; kkClip?: boolean; kkAdjust?: unknown; kkFont?: string; kkCurve?: number;
};
export const meta = (o: FabricObject) => o as FabricObject & LayerMeta;

export type EditorEvent = "commit" | "side" | "tool" | "selection" | "change" | "message" | "region";
export type EditorMessage = { text: string; tone: "info" | "error"; id: number };

const CORE_PROPS = ["kkId", "kkName", "kkKind", "kkLocked", "kkAssetId", "kkMask", "kkClip", "kkAdjust", "kkFont", "kkCurve"];
const HISTORY_LIMIT = 100;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 16;
const SAVE_DELAY = 800;
const NUDGE_COMMIT_DELAY = 400;
const PASTE_OFFSET = 10;
const THUMB_SIZE = 96;
const JADE = "#0e7a52";
const CLIP_MARK = "karyakita-editor-layers";
/** Props that move or reshape a layer; refused on locked layers. */
const GEOMETRY = ["left", "top", "angle", "scaleX", "scaleY", "skewX", "skewY", "flipX", "flipY", "width", "height"];
/** Workspace colour (Tailwind neutral-100) behind own-photo mockups. */
const WORKSPACE_FILL = "#f5f5f5";

const DEFAULT_NAMES: Record<LayerKind, string> = {
  image: "Gambar", text: "Teks", shape: "Bentuk", element: "Elemen", drawing: "Lukisan", group: "Grup",
};

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** One undo step of a side. */
interface Snapshot {
  /** Serialized layers, bottom first, and their ids in the same order. */
  layers: string[];
  ids: string[];
  /** What was selected while this was the current state. */
  selection: string[];
  background: SavedBackground | null;
}

function sameBackground(a: SavedBackground | null, b: SavedBackground | null) {
  if (!a || !b) return a === b;
  const p = a.placement, q = b.placement;
  return a.assetId === b.assetId && p.x === q.x && p.y === q.y && p.scale === q.scale;
}

/** The layers a step from `from` to `to` brings back or changes; empty when it only removes or reorders. */
function changedLayers(from: Snapshot, to: Snapshot) {
  const known = new Set(from.layers);
  return to.ids.filter((_, i) => !known.has(to.layers[i]));
}

class History {
  private stack: Snapshot[];
  private index = 0;
  constructor(snapshot: Snapshot) { this.stack = [snapshot]; }
  get current() { return this.stack[this.index]; }
  get canUndo() { return this.index > 0; }
  get canRedo() { return this.index < this.stack.length - 1; }
  /** False when `snapshot` equals the current state (nothing to record). */
  push(snapshot: Snapshot) {
    const { layers, background } = this.current;
    if (layers.length === snapshot.layers.length && layers.every((l, i) => l === snapshot.layers[i])
      && sameBackground(background, snapshot.background)) return false;
    this.stack.length = this.index + 1;
    this.stack.push(snapshot);
    if (this.stack.length > HISTORY_LIMIT) this.stack.shift();
    this.index = this.stack.length - 1;
    return true;
  }
  undo() { return this.canUndo ? this.stack[--this.index] : undefined; }
  redo() { return this.canRedo ? this.stack[++this.index] : undefined; }
}

interface SideDoc {
  /** Live layer objects; detached from the canvas while another side is shown. */
  objects: FabricObject[];
  selection: string[];
  history: History;
  background: SavedBackground | null;
}

const emptyDoc = (): SideDoc => ({
  objects: [], selection: [], background: null,
  history: new History({ layers: [], ids: [], selection: [], background: null }),
});

function kindOf(o: FabricObject): LayerKind {
  if (o instanceof FabricImage) return "image";
  if (o.isType("IText", "Textbox", "Text", "FabricText", "i-text", "textbox", "text")) return "text";
  if (o.isType("Path", "path")) return "drawing";
  if (o instanceof Group) return "group";
  return "shape";
}

const blendOf = (op: string | undefined): BlendMode => (!op || op === "source-over" ? "normal" : (op as BlendMode));

function clientPoint(e: TPointerEvent) {
  const t = "touches" in e ? (e.touches[0] ?? e.changedTouches[0]) : e;
  return { x: t.clientX, y: t.clientY };
}

function sameInfo(a: LayerInfo, b: LayerInfo) {
  return a.id === b.id && a.name === b.name && a.kind === b.kind && a.visible === b.visible && a.locked === b.locked
    && a.opacity === b.opacity && a.blend === b.blend && a.hasMask === b.hasMask && a.clipped === b.clipped
    && a.thumbnail === b.thumbnail && a.dpi === b.dpi;
}

export class DesignEditor {
  readonly canvas: PrintCanvas;
  readonly assets = new Assets();
  readonly features: EditorFeature[];
  readonly tools: ToolDef[];

  private docs: Record<Side, SideDoc> = { front: emptyDoc(), back: emptyDoc(), left: emptyDoc(), right: emptyDoc() };
  private _side: Side = "front";
  private _tool = "";
  private toolCleanup: (() => void) | undefined;
  private listeners = new Set<() => void>();
  private events = new Map<EditorEvent, Set<() => void>>();
  private state: EditorState | null = null;
  private infoCache = new Map<string, LayerInfo>();
  private revision = 0;
  private ready = false;
  private disposed = false;
  private saveStatus: EditorState["saveStatus"] = "saved";
  private restoringDepth = 0;
  private batchDepth = 0;
  private batchPending = false;
  private queue: Promise<unknown> = Promise.resolve();
  private notifyQueued = false;
  private commitQueued = false;
  private nudgeTimer: number | undefined;
  private saveTimer: number | undefined;
  private saving: Promise<void> = Promise.resolve();
  private persisted = new Set<string>();
  private thumbs = new Map<string, { json: string; url?: string }>();
  private thumbJobs = new Set<FabricObject>();
  private thumbTimer: number | undefined;
  private clipboard: Record<string, unknown>[] = [];
  private pasteCount = 0;
  private cleanups: (() => void)[] = [];
  private stockImages = new Map<string, Promise<HTMLImageElement>>();
  private _message: EditorMessage | null = null;
  private _region: Region | null = null;
  private maskTargetId: string | undefined;
  private _panel: string | null = null;
  /** The view shows the whole shirt, so it follows the size of the canvas. */
  private fitted = true;

  constructor(el: HTMLCanvasElement, features: EditorFeature[]) {
    this.features = features;
    this.tools = features.flatMap((f) => f.tools ?? []).sort((a, b) => a.order - b.order);
    FabricObject.customProperties = [...new Set([...CORE_PROPS, ...features.flatMap((f) => f.customProperties ?? [])])];
    this.canvas = new PrintCanvas(el, {
      width: SCENE.w, height: SCENE.h, preserveObjectStacking: true, stopContextMenu: true,
      uniformScaling: true, enableRetinaScaling: true, controlsAboveOverlay: true, targetFindTolerance: 4,
      selectionColor: "rgba(14,122,82,0.08)", selectionBorderColor: JADE, selectionLineWidth: 1,
    });
    this.canvas.area = stockTemplates.front.area;
    this.canvas.renderer.cloth.settings = DEFAULT_SHADING;
    this.bindCanvas();
  }

  /** Restores the autosave, installs features and keyboard handling. Call once after construction. */
  async init() {
    try {
      const saved = await loadDesign();
      if (saved && !this.disposed) await this.restoreSaved(saved.doc, saved.assets);
    } catch (err) {
      console.error("Autosave restore failed", err);
      this.flash("Desain tersimpan tidak dapat dibuka.", "error");
    }
    if (this.disposed) return;
    this.mountSide();
    await this.applyBackground();
    if (this.disposed) return;
    for (const f of this.features) {
      const cleanup = f.install?.(this);
      if (cleanup) this.cleanups.push(cleanup);
    }
    this.cleanups.push(installKeys(this, this.features.flatMap((f) => f.shortcuts ?? []), this.tools));
    this.listenClipboard();
    this.listenFocus();
    this.cleanups.push(this.installTouchGestures());
    const flush = () => {
      this.flushNudge();
      if (this.saveTimer) void this.save();
    };
    const onVisibility = () => { if (document.visibilityState === "hidden") flush(); };
    // On a reload, "pagehide" comes too late for the write to finish.
    window.addEventListener("beforeunload", flush);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    this.cleanups.push(() => {
      window.removeEventListener("beforeunload", flush);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    });
    if (this.tools[0]) this.setTool(this.tools.find((t) => t.id === "select")?.id ?? this.tools[0].id);
    this.ready = true;
    this.notify();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.toolCleanup?.();
    for (const c of this.cleanups.splice(0)) c();
    clearTimeout(this.nudgeTimer);
    clearTimeout(this.thumbTimer);
    const pending = this.saveTimer ? this.save() : this.saving;
    void pending.finally(() => this.assets.dispose());
    this.listeners.clear();
    this.events.clear();
    void this.canvas.dispose();
  }

  // ---------------------------------------------------------------- state & events

  getState = (): EditorState => {
    if (this.state) return this.state;
    const doc = this.doc;
    const objs = this.canvas.getObjects();
    const layers: LayerInfo[] = [];
    const next = new Map<string, LayerInfo>();
    for (let i = objs.length - 1; i >= 0; i--) {
      const info = this.layerInfo(objs[i]);
      const prev = this.infoCache.get(info.id);
      const kept = prev && sameInfo(prev, info) ? prev : info;
      next.set(info.id, kept);
      layers.push(kept);
    }
    this.infoCache = next;
    // Keep slice identities while their content is unchanged, so panels that select them
    // don't re-render on every live edit.
    const prev = this.lastState;
    const sameArray = <T,>(a: T[], b: T[]) => a.length === b.length && a.every((x, i) => x === b[i]);
    const selectedIds = this.selected().map((o) => this.idOf(o));
    const background = { custom: !!doc.background, name: doc.background?.name };
    this.state = {
      ready: this.ready, side: this._side,
      layers: prev && sameArray(prev.layers, layers) ? prev.layers : layers,
      selectedIds: prev && sameArray(prev.selectedIds, selectedIds) ? prev.selectedIds : selectedIds,
      tool: this._tool, zoom: this.canvas.getZoom(),
      canUndo: doc.history.canUndo, canRedo: doc.history.canRedo,
      background: prev && prev.background.custom === background.custom && prev.background.name === background.name
        ? prev.background : background,
      hasRegion: !!this._region, paintTarget: this.paintTarget,
      shading: this.shading, previewMode: this.previewMode, panel: this._panel,
      saveStatus: this.saveStatus, revision: this.revision,
    };
    this.lastState = this.state;
    return this.state;
  };
  /** Last built state, kept across invalidations for identity reuse. */
  private lastState: EditorState | null = null;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  on(event: EditorEvent, fn: () => void) {
    let set = this.events.get(event);
    if (!set) this.events.set(event, (set = new Set()));
    set.add(fn);
    return () => { set.delete(fn); };
  }

  private emit(event: EditorEvent) {
    for (const fn of this.events.get(event) ?? []) fn();
  }

  private notify() {
    this.revision++;
    this.state = null;
    if (this.notifyQueued) return;
    this.notifyQueued = true;
    queueMicrotask(() => {
      this.notifyQueued = false;
      for (const fn of this.listeners) fn();
      this.emit("change");
    });
  }

  /** Short status message for the UI (toast). */
  flash(text: string, tone: EditorMessage["tone"] = "info") {
    this._message = { text, tone, id: (this._message?.id ?? 0) + 1 };
    this.emit("message");
  }
  get message() { return this._message; }

  /** The pixel selection (marching ants) in scene coordinates; null = nothing selected. */
  get region() { return this._region; }
  setRegion(region: Region | null) {
    const next = region?.paths.some((ring) => ring.length > 2) ? region : null;
    if (next === this._region) return;
    this._region = next;
    this.emit("region");
    this.canvas.renderOverlays();
    this.notify();
  }

  /** What the brush and eraser change: the selected layer, or its mask (as in Photoshop). */
  get paintTarget(): "layer" | "mask" {
    const [obj, more] = this.selected();
    return obj && !more && this.maskTargetId === this.idOf(obj) && !!obj.clipPath ? "mask" : "layer";
  }
  setPaintTarget(target: "layer" | "mask") {
    this.maskTargetId = target === "mask" && this.selected().length === 1 ? this.idOf(this.selected()[0]) : undefined;
    this.canvas.requestRenderAll();
    this.notify();
  }

  /** True while the Hand tool or Space-drag owns the pointer. */
  get panning() { return this.canvas.panning; }

  /** True while undo/redo, side switches or restores add/remove objects (not user edits). */
  get restoring() { return this.restoringDepth > 0; }

  // ---------------------------------------------------------------- document

  get side() { return this._side; }
  get area(): Area { return stockTemplates[this._side].area; }
  get printCm() { return stockTemplates[this._side].printCm; }
  get pxPerCm() { return this.area.w / this.printCm.w; }
  private get doc() { return this.docs[this._side]; }

  setSide(side: Side) {
    return this.enqueue(async () => {
      if (side === this._side || this.disposed) return;
      this.exitTextEditing();
      this.commit();
      const c = this.canvas;
      const doc = this.doc;
      doc.selection = this.selected().map((o) => this.idOf(o));
      this.restoringDepth++;
      try {
        c.discardActiveObject();
        doc.objects = c.getObjects();
        c.remove(...doc.objects);
        this.setRegion(null);
        this._side = side;
        this.mountSide();
      } finally {
        this.restoringDepth--;
      }
      this.emit("side");
      this.scheduleSave();
      await this.applyBackground();
    });
  }

  /** Puts the current side's objects on the canvas and restores its selection. */
  private mountSide() {
    const c = this.canvas;
    const doc = this.doc;
    c.area = this.area;
    this.restoringDepth++;
    try {
      if (doc.objects.length) c.add(...doc.objects);
      this.selectObjects(doc.selection.map((id) => this.find(id)).filter((o): o is FabricObject => !!o?.visible));
    } finally {
      this.restoringDepth--;
    }
    this.queueThumbs(c.getObjects());
    c.requestRenderAll();
  }

  // ---------------------------------------------------------------- layers

  objects() { return this.canvas.getObjects(); }
  find(id: string) { return this.canvas.getObjects().find((o) => meta(o).kkId === id); }
  idOf(obj: FabricObject) { return meta(obj).kkId ?? ""; }
  isLocked(obj: FabricObject) { return !!meta(obj).kkLocked; }
  /** Where the layer's box lies relative to the print area; only what is inside gets printed. */
  outsidePrint(obj: FabricObject) { return printPosition(obj, this.area); }

  /** True (and a toast) when `objs` contains a locked layer, which `action` may not touch. */
  private refuseLocked(objs: FabricObject[], action: string) {
    if (!objs.some((o) => this.isLocked(o))) return false;
    this.flash(`Lapisan terkunci tidak bisa ${action}. Buka kuncinya dulu.`, "error");
    return true;
  }

  /**
   * Adds a layer above the selection, or above everything with `top`. `commit: false` leaves the
   * history step to the caller (e.g. text, once typing is finished).
   */
  add(obj: FabricObject, opts: { name: string; kind: LayerKind; select?: boolean; center?: boolean; top?: boolean; commit?: boolean }) {
    const m = meta(obj);
    const id = newId("l");
    Object.assign(m, { kkId: id, kkName: opts.name, kkKind: opts.kind, kkLocked: false });
    if (opts.center) {
      const a = this.area;
      const r = obj.getBoundingRect();
      const room = Math.min(a.w - r.width, a.h - r.height) / 2;
      const taken = this.canvas.getObjects().map((o) => o.getCenterPoint());
      const at = new Point(a.x + a.w / 2, a.y + a.h / 2);
      // Step aside while another layer sits exactly there, so new layers do not hide each other.
      for (let d = PASTE_OFFSET; d <= room && taken.some((p) => p.distanceFrom(at) < 1); d += PASTE_OFFSET) {
        at.setXY(at.x + PASTE_OFFSET, at.y + PASTE_OFFSET);
      }
      obj.setPositionByOrigin(at, "center", "center");
    }
    this.prepare(obj);
    const c = this.canvas;
    c.insertAt(opts.top ? c.getObjects().length : this.insertIndex(), obj);
    obj.setCoords();
    if (opts.select !== false) this.selectObjects([obj]);
    c.requestRenderAll();
    if (opts.commit !== false) this.commit();
    else this.notify();
    return id;
  }

  /** Locked layers are skipped (with a toast). */
  remove(ids?: string[]) {
    const all = this.resolve(ids);
    this.refuseLocked(all, "dihapus");
    const objs = all.filter((o) => !this.isLocked(o));
    if (!objs.length) return;
    const c = this.canvas;
    const active = this.selected();
    if (objs.some((o) => active.includes(o))) c.discardActiveObject();
    c.remove(...objs);
    c.requestRenderAll();
    this.commit();
  }

  /** "Pohon" → "Pohon salinan" → "Pohon salinan 2", also when a copy is copied. */
  copyName(name = "Lapisan") {
    const base = `${name.replace(/ salinan( \d+)?$/, "")} salinan`;
    const taken = this.objects().map((o) => meta(o).kkName);
    let copy = base;
    for (let n = 2; taken.includes(copy); n++) copy = `${base} ${n}`;
    return copy;
  }

  /** New ids are returned at once; the copies are inserted (and selected) once cloned. */
  duplicate(ids?: string[]): string[] {
    const objs = this.resolve(ids);
    if (!objs.length) return [];
    const json = objs.map((o) => scrubAssets(this.canvas.serialize(o)));
    const newIds = objs.map(() => newId("l"));
    const above = objs.at(-1)!;
    void this.enqueue(async () => {
      const clones = await this.enliven(json);
      clones.forEach((clone, i) => {
        this.freshIds(clone);
        Object.assign(meta(clone), { kkId: newIds[i], kkName: this.copyName(meta(objs[i]).kkName) });
        clone.set({ left: clone.left + PASTE_OFFSET, top: clone.top + PASTE_OFFSET });
        this.prepare(clone);
      });
      const c = this.canvas;
      const at = c.getObjects().indexOf(above);
      c.insertAt(at < 0 ? c.getObjects().length : at + 1, ...clones);
      this.selectObjects(clones);
      this.commit();
    });
    return newIds;
  }

  reorder(id: string, indexFromTop: number) {
    const obj = this.find(id);
    if (!obj) return;
    const n = this.canvas.getObjects().length;
    this.canvas.moveObjectTo(obj, clamp(n - 1 - indexFromTop, 0, n - 1));
    this.afterStackChange();
  }

  bringForward(ids?: string[]) {
    for (const o of this.resolve(ids).reverse()) this.canvas.bringObjectForward(o);
    this.afterStackChange();
  }
  sendBackward(ids?: string[]) {
    for (const o of this.resolve(ids)) this.canvas.sendObjectBackwards(o);
    this.afterStackChange();
  }
  bringToFront(ids?: string[]) {
    for (const o of this.resolve(ids)) this.canvas.bringObjectToFront(o);
    this.afterStackChange();
  }
  sendToBack(ids?: string[]) {
    for (const o of this.resolve(ids).reverse()) this.canvas.sendObjectToBack(o);
    this.afterStackChange();
  }
  private afterStackChange() {
    this.canvas.requestRenderAll();
    this.commit();
  }

  setVisible(id: string, v: boolean) {
    const obj = this.find(id);
    if (!obj || obj.visible === v) return;
    obj.visible = v;
    if (!v && this.selected().includes(obj)) this.selectObjects(this.selected().filter((o) => o !== obj));
    this.canvas.requestRenderAll();
    this.commit();
  }

  setLocked(id: string, v: boolean) {
    const obj = this.find(id);
    if (!obj) return;
    meta(obj).kkLocked = v;
    this.applyLock(obj);
    const active = this.canvas.getActiveObject();
    if (active instanceof ActiveSelection) this.styleSelection(active);
    this.canvas.requestRenderAll();
    this.commit();
  }

  rename(id: string, name: string) {
    const obj = this.find(id);
    const clean = name.trim();
    if (!obj || !clean || meta(obj).kkName === clean) return;
    meta(obj).kkName = clean;
    this.commit();
  }

  group(ids?: string[]) {
    const objs = this.resolve(ids);
    if (objs.length < 2 || this.refuseLocked(objs, "dikelompokkan")) return undefined;
    const c = this.canvas;
    const at = c.getObjects().indexOf(objs.at(-1)!) - (objs.length - 1);
    c.discardActiveObject();
    c.remove(...objs);
    const g = new Group(objs);
    const id = newId("l");
    Object.assign(meta(g), { kkId: id, kkName: DEFAULT_NAMES.group, kkKind: "group", kkLocked: false });
    this.prepare(g);
    c.insertAt(at, g);
    this.selectObjects([g]);
    c.requestRenderAll();
    this.commit();
    return id;
  }

  ungroup(id?: string) {
    const sel = this.selected();
    const g = id ? this.find(id) : sel.length === 1 ? sel[0] : undefined;
    if (!(g instanceof Group) || g instanceof ActiveSelection || this.refuseLocked([g], "dipisahkan")) return [];
    const c = this.canvas;
    const at = c.getObjects().indexOf(g);
    c.discardActiveObject();
    c.remove(g);
    const { opacity, clipPath } = g;
    const children = g.removeAll();
    const taken = new Set(c.getObjects().map((o) => this.idOf(o)));
    for (const child of children) {
      const m = meta(child);
      if (!m.kkId || taken.has(m.kkId)) m.kkId = newId("l");
      taken.add(m.kkId);
      m.kkKind ??= kindOf(child);
      m.kkName ??= DEFAULT_NAMES[m.kkKind];
      m.kkLocked ??= false;
      child.opacity *= opacity;
      this.prepare(child);
    }
    c.insertAt(at, ...children);
    this.selectObjects(children.filter((o) => o.visible));
    c.requestRenderAll();
    this.commit();
    if (clipPath) this.flash("Masker grup ikut dilepas. Ctrl+Z untuk membatalkan.");
    return children.map((o) => this.idOf(o));
  }

  select(ids: string[]) {
    this.selectObjects(ids.map((id) => this.find(id)).filter((o): o is FabricObject => !!o?.visible));
  }

  selected(): FabricObject[] {
    const a = this.canvas.getActiveObject();
    if (!a) return [];
    return a instanceof ActiveSelection ? a.getObjects() : [a];
  }

  /** Geometry of locked layers (or a selection containing one) is never changed: those props are dropped. */
  update(target: FabricObject | string, props: Record<string, unknown>, opts?: { commit?: boolean }) {
    const obj = typeof target === "string" ? this.find(target) : target;
    if (!obj) return;
    const layers = obj instanceof ActiveSelection ? obj.getObjects() : [obj];
    if (GEOMETRY.some((k) => k in props) && layers.some((o) => this.isLocked(o))) {
      props = Object.fromEntries(Object.entries(props).filter(([k]) => !GEOMETRY.includes(k)));
      this.refuseLocked(layers, "dipindah atau diubah ukurannya");
      if (!Object.keys(props).length) return;
    }
    obj.set(props);
    obj.setCoords();
    if ("kkLocked" in props) this.applyLock(obj);
    this.canvas.requestRenderAll();
    this.notify();
    if (opts?.commit) this.commit();
  }

  touch() {
    this.canvas.requestRenderAll();
    this.notify();
  }

  // ---------------------------------------------------------------- history

  commit(label?: string) {
    void label;
    if (this.disposed || this.restoring) return;
    if (this.batchDepth) {
      this.batchPending = true;
      return;
    }
    clearTimeout(this.nudgeTimer);
    this.nudgeTimer = undefined;
    const objs = this.canvas.getObjects();
    const parts = this.serializeLayers(objs);
    const snapshot = {
      layers: parts, ids: objs.map((o) => this.idOf(o)), selection: this.selected().map((o) => this.idOf(o)),
      background: this.doc.background,
    };
    if (!this.doc.history.push(snapshot)) return;
    this.queueThumbs(objs, parts);
    this.scheduleSave();
    this.emit("commit");
    this.notify();
  }

  undo() { return this.travel("undo"); }
  redo() { return this.travel("redo"); }

  private travel(direction: "undo" | "redo") {
    return this.enqueue(async () => {
      this.exitTextEditing();
      this.flushNudge();
      const { history } = this.doc;
      const from = history.current;
      const to = history[direction]();
      if (!to) return;
      const changed = changedLayers(from, to);
      const kept = this.selected().map((o) => this.idOf(o)).filter((id) => to.ids.includes(id));
      await this.loadSnapshot(to, changed.length ? changed : kept.length ? kept : to.selection);
    });
  }

  /** Drops the uncommitted changes of a cancelled gesture and selects `selection`. */
  revert(selection: string[]) {
    return this.enqueue(() => this.loadSnapshot(this.doc.history.current, selection));
  }

  async batch<T>(fn: () => T | Promise<T>, label?: string): Promise<T> {
    this.batchDepth++;
    try {
      return await fn();
    } finally {
      this.batchDepth--;
      if (!this.batchDepth && this.batchPending) {
        this.batchPending = false;
        this.commit(label);
      }
    }
  }

  private serializeLayers(objs = this.canvas.getObjects()) {
    return objs.map((o) => JSON.stringify(scrubAssets(this.canvas.serialize(o))));
  }

  private async loadSnapshot({ layers, background }: Snapshot, selection: string[]) {
    const objs = await this.enliven(layers.map((l) => JSON.parse(l) as Record<string, unknown>));
    if (this.disposed) return;
    const c = this.canvas;
    const doc = this.doc;
    this.restoringDepth++;
    try {
      c.discardActiveObject();
      c.remove(...c.getObjects());
      objs.forEach((o) => this.prepare(o));
      if (objs.length) c.add(...objs);
      this.select(selection);
    } finally {
      this.restoringDepth--;
    }
    doc.selection = doc.history.current.selection = this.selected().map((o) => this.idOf(o));
    const photoChanged = doc.background !== background;
    doc.background = background;
    c.requestRenderAll();
    this.queueThumbs(objs);
    this.scheduleSave();
    this.emit("commit");
    if (photoChanged) await this.applyBackground();
  }

  // ---------------------------------------------------------------- tools & interaction

  get tool() { return this._tool; }

  setTool(id: string) {
    // Picking a tool, even the active one, means editing again: the preview hides cursors and handles.
    this.setPreviewMode(false);
    if (id === this._tool) return;
    const def = this.tools.find((t) => t.id === id);
    if (!def) return;
    this.toolCleanup?.();
    this.toolCleanup = undefined;
    const c = this.canvas;
    c.isDrawingMode = false;
    c.selection = true;
    c.skipTargetFind = false;
    c.defaultCursor = "default";
    c.setCursor("default");
    // Transform handles would be in the way of painting and selecting.
    c.showHandles = !def.hideHandles;
    c.requestRenderAll();
    this._tool = id;
    this.toolCleanup = def.activate({
      editor: this,
      setCursor: (css) => {
        c.defaultCursor = css;
        c.setCursor(css);
      },
    }) ?? undefined;
    this.emit("tool");
    this.notify();
  }

  addOverlay(draw: (ctx: CanvasRenderingContext2D, editor: DesignEditor) => void) {
    const fn = (ctx: CanvasRenderingContext2D) => draw(ctx, this);
    this.canvas.overlays.add(fn);
    this.canvas.requestRenderAll();
    return () => {
      this.canvas.overlays.delete(fn);
      this.canvas.requestRenderAll();
    };
  }

  /**
   * Drag-to-pan mode (Hand tool, or `temporary` while Space is held). Returns a cleanup
   * that restores the canvas interaction state.
   */
  startPanning(temporary = false) {
    const c = this.canvas;
    const saved = { isDrawingMode: c.isDrawingMode, selection: c.selection, skipTargetFind: c.skipTargetFind, defaultCursor: c.defaultCursor };
    c.isDrawingMode = false;
    c.selection = false;
    c.skipTargetFind = true;
    c.defaultCursor = "grab";
    c.setCursor("grab");
    c.panning = true;
    let last: { x: number; y: number } | null = null;
    const offs = [
      c.on("mouse:down", ({ e }) => {
        last = clientPoint(e);
        c.setCursor("grabbing");
      }),
      c.on("mouse:move", ({ e }) => {
        if (!last) return;
        const p = clientPoint(e);
        this.panBy(p.x - last.x, p.y - last.y);
        last = p;
      }),
      c.on("mouse:up", () => {
        last = null;
        c.setCursor("grab");
      }),
    ];
    return () => {
      offs.forEach((off) => off());
      c.panning = this._tool === "hand" && temporary;
      if (temporary) Object.assign(c, saved);
      c.setCursor(c.defaultCursor);
    };
  }

  isEditingText() {
    return (this.canvas.getActiveObject() as { isEditing?: boolean } | undefined)?.isEditing === true;
  }

  /** Moves the selection by scene pixels; consecutive nudges become one history step. */
  nudge(dx: number, dy: number) {
    const active = this.canvas.getActiveObject();
    if (!active || this.refuseLocked(this.selected(), "dipindah")) return;
    active.set({ left: active.left + dx, top: active.top + dy });
    active.setCoords();
    this.canvas.requestRenderAll();
    this.notify();
    clearTimeout(this.nudgeTimer);
    this.nudgeTimer = window.setTimeout(() => this.commit(), NUDGE_COMMIT_DELAY);
  }

  selectAll() {
    this.selectObjects(this.canvas.getObjects().filter((o) => o.visible && !meta(o).kkLocked));
  }

  // ---------------------------------------------------------------- clipboard

  copy() {
    const objs = this.selected();
    if (!objs.length) return false;
    this.clipboard = objs.map((o) => scrubAssets(this.canvas.serialize(o)));
    this.pasteCount = 0;
    return true;
  }

  cut() {
    if (this.refuseLocked(this.selected(), "dipotong") || !this.copy()) return false;
    this.remove();
    return true;
  }

  get hasClipboard() { return this.clipboard.length > 0; }

  paste() {
    if (!this.clipboard.length) return;
    const json = this.clipboard;
    const offset = PASTE_OFFSET * ++this.pasteCount;
    void this.enqueue(async () => {
      const objs = await this.enliven(json);
      for (const o of objs) {
        this.freshIds(o);
        o.set({ left: o.left + offset, top: o.top + offset });
        this.prepare(o);
      }
      this.canvas.insertAt(this.insertIndex(), ...objs);
      this.selectObjects(objs);
      this.commit();
    });
  }

  /**
   * Two-finger pinch zooms around the fingers' midpoint and pans with it. While two fingers
   * are down (and until all are lifted) Fabric does not see the moves, so nothing on the
   * canvas is dragged by the gesture.
   */
  private installTouchGestures() {
    const c = this.canvas;
    let gesture: { dist: number; mid: { x: number; y: number }; vpt: TMat2D } | null = null;
    let blocking = false;
    const measure = (e: TouchEvent) => {
      const r = c.upperCanvasEl.getBoundingClientRect();
      const [a, b] = [e.touches[0], e.touches[1]];
      return {
        mid: { x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top },
        dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      };
    };
    const start = (e: TouchEvent) => {
      if (e.touches.length < 2) return;
      e.preventDefault();
      e.stopPropagation();
      gesture = { ...measure(e), vpt: [...c.viewportTransform] as TMat2D };
      blocking = true;
    };
    const move = (e: TouchEvent) => {
      if (!blocking) return;
      e.preventDefault();
      e.stopPropagation();
      if (!gesture || e.touches.length < 2) return;
      const { mid, dist } = measure(e);
      const v = gesture.vpt;
      const z = clamp((v[0] * dist) / Math.max(gesture.dist, 1), MIN_ZOOM, MAX_ZOOM);
      // Keep the scene point under the starting midpoint under the current midpoint.
      const sx = (gesture.mid.x - v[4]) / v[0];
      const sy = (gesture.mid.y - v[5]) / v[3];
      this.fitted = false;
      c.setViewportTransform([z, 0, 0, z, mid.x - sx * z, mid.y - sy * z]);
      c.requestRenderAll();
      this.notify();
    };
    const end = (e: TouchEvent) => {
      if (e.touches.length < 2) gesture = null;
      if (e.touches.length === 0) blocking = false;
    };
    const wrapper = c.wrapperEl;
    const active = { capture: true, passive: false } as const;
    wrapper.addEventListener("touchstart", start, active);
    window.addEventListener("touchmove", move, active);
    window.addEventListener("touchend", end, true);
    window.addEventListener("touchcancel", end, true);
    return () => {
      wrapper.removeEventListener("touchstart", start, active);
      window.removeEventListener("touchmove", move, active);
      window.removeEventListener("touchend", end, true);
      window.removeEventListener("touchcancel", end, true);
    };
  }

  private listenFocus() {
    // Pressing on the canvas commits the value typed in a field before a deselect can remove that field.
    const surface = this.canvas.wrapperEl;
    const leaveField = () => { if (!this.isEditingText()) (document.activeElement as HTMLElement | null)?.blur(); };
    surface.addEventListener("pointerdown", leaveField, true);
    this.cleanups.push(() => surface.removeEventListener("pointerdown", leaveField, true));
  }

  private listenClipboard() {
    const blocked = (e: ClipboardEvent) => isTypingTarget(e.target) || this.isEditingText();
    const onCopy = (e: ClipboardEvent) => {
      if (blocked(e) || !(e.type === "cut" ? this.cut() : this.copy())) return;
      // Replace the OS clipboard so a later paste prefers these layers over an older image.
      e.clipboardData?.setData("text/plain", CLIP_MARK);
      e.preventDefault();
    };
    const onPaste = (e: ClipboardEvent) => {
      const typing = blocked(e);
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      // Office apps put a picture of copied text beside the text itself.
      if (typing && (!files.length || e.clipboardData?.types.includes("text/plain"))) return;
      if (files.length) {
        e.preventDefault();
        void this.addFiles(files);
      } else if (this.clipboard.length) {
        e.preventDefault();
        this.paste();
      }
    };
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("paste", onPaste);
    this.cleanups.push(() => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("paste", onPaste);
    });
  }

  // ---------------------------------------------------------------- content helpers

  async addImage(file: Blob, name?: string) {
    const kind = await imageKind(file);
    if (!kind) throw new Error("Format tidak didukung. Pilih PNG, JPG, WebP, atau SVG.");
    const fileName = name ?? (file instanceof File ? file.name : "") ?? "";
    // Blob URLs of SVGs only render with the right MIME type.
    const blob = kind === "svg" && file.type !== "image/svg+xml" ? new Blob([file], { type: "image/svg+xml" }) : file;
    const id = await this.storeImage(blob, fileName);
    if (this.disposed) return "";
    const el = this.assets.element(id)!;
    if (!el.width || !el.height) throw new Error("Gambar tidak memiliki ukuran. Coba file lain.");
    const img = new KKImage(el);
    img.kkAssetId = id;
    const a = this.area;
    const s = 0.72 * Math.min(a.w / img.width, a.h / img.height);
    img.set({ originX: "center", originY: "center", scaleX: s, scaleY: s });
    return this.add(img, { name: fileName.replace(/\.[a-z0-9]+$/i, "") || DEFAULT_NAMES.image, kind: "image", center: true });
  }

  private async storeImage(blob: Blob, name: string) {
    try {
      return (await this.assets.put(blob, name)).id;
    } catch {
      throw new Error("Gambar tidak dapat dibuka. Coba file lain.");
    }
  }

  /** Adds several image files as one history step; failures are reported via `flash`. */
  async addFiles(files: Blob[]) {
    this.exitTextEditing();
    const failed: string[] = [];
    await this.batch(async () => {
      for (const f of files) {
        try {
          await this.addImage(f);
        } catch (err) {
          failed.push(`${f instanceof File ? f.name : "Gambar"}: ${err instanceof Error ? err.message : "gagal"}`);
        }
      }
    });
    if (failed.length) this.flash(failed.join(" · "), "error");
  }

  async setBackground(side: Side, file: Blob | null) {
    let background: SavedBackground | null = null;
    if (file) {
      const kind = await imageKind(file);
      if (!kind || kind === "svg") throw new Error("Pilih foto PNG, JPG, atau WebP.");
      const name = file instanceof File ? file.name : "Foto";
      background = { assetId: await this.storeImage(file, name), name, placement: { x: 0, y: 0, scale: 1 } };
    }
    this.docs[side].background = background;
    this.commitBackground(side);
    if (side === this._side) await this.applyBackground();
  }

  /** The shirt photo is part of the side's undo steps, next to its layers. */
  private commitBackground(side: Side) {
    this.flushNudge();
    const { history, background } = this.docs[side];
    if (!history.push({ ...history.current, background })) return;
    this.scheduleSave();
    this.emit("commit");
  }

  getBackground(side: Side = this._side) {
    return this.docs[side].background;
  }

  /** Moves/scales the custom background photo of `side` (offset in scene px, scale × fitted size). */
  setBackgroundPlacement(side: Side, placement: BackgroundPlacement, final = true) {
    const bg = this.docs[side].background;
    if (!bg) return;
    this.docs[side].background = { ...bg, placement };
    this.canvas.renderer.cloth.hold = !final;
    const img = this.canvas.backgroundImage;
    if (side === this._side && img instanceof FabricImage) {
      this.placeBackground(img, placement);
      this.canvas.requestRenderAll();
    }
    this.notify();
    if (final) this.commitBackground(side);
  }

  /** How the shirt's folds and knit show through the artwork in mockups; never in print files. */
  get shading() { return this.canvas.renderer.cloth.settings; }
  /** Part of the design (saved), but like the background photo not an undo step. */
  setShading(patch: Partial<Shading>, final = true) {
    this.canvas.renderer.cloth.settings = { ...this.shading, ...patch };
    this.canvas.requestRenderAll();
    this.notify();
    if (final) this.scheduleSave();
  }

  effectiveDpi(id: string) {
    const obj = this.find(id);
    return obj ? this.dpiOf(obj) : undefined;
  }

  private dpiOf(obj: FabricObject): number | undefined {
    let min: number | undefined;
    const visit = (o: FabricObject) => {
      if (o instanceof FabricImage) {
        const assetId = meta(o).kkAssetId;
        if (assetId && this.assets.isVector(assetId)) return;
        const { scaleX, scaleY } = util.qrDecompose(o.calcTransformMatrix());
        const s = Math.max(Math.abs(scaleX), Math.abs(scaleY));
        if (s > 0) min = Math.min(min ?? Infinity, (2.54 * this.pxPerCm) / s);
      } else if (o instanceof Group) {
        o.getObjects().forEach(visit);
      }
    };
    visit(obj);
    return min === undefined ? undefined : Math.round(min);
  }

  // ---------------------------------------------------------------- view

  /** Hides every editing aid on the canvas to show the real result. Not saved. */
  get previewMode() { return this.canvas.preview; }
  setPreviewMode(on: boolean) {
    if (on === this.canvas.preview) return;
    this.canvas.preview = on;
    this.canvas.requestRenderAll();
    this.notify();
  }

  get panel() { return this._panel; }
  setPanel(id: string | null) {
    this._panel = id;
    this.notify();
  }

  get zoom() { return this.canvas.getZoom(); }

  /** `at` is a point in canvas-element (CSS px) coordinates; default: the viewport centre. */
  setZoom(z: number, at?: { x: number; y: number }) {
    const c = this.canvas;
    const p = at ?? { x: c.width / 2, y: c.height / 2 };
    this.fitted = false;
    c.zoomToPoint(new Point(p.x, p.y), clamp(z, MIN_ZOOM, MAX_ZOOM));
    c.requestRenderAll();
    this.notify();
  }

  zoomToFit() {
    this.fitted = true;
    const c = this.canvas;
    const pad = Math.min(c.width, c.height) < 500 ? 12 : 32;
    const z = clamp(Math.min((c.width - 2 * pad) / SCENE.w, (c.height - 2 * pad) / SCENE.h), MIN_ZOOM, MAX_ZOOM);
    c.setViewportTransform([z, 0, 0, z, (c.width - SCENE.w * z) / 2, (c.height - SCENE.h * z) / 2]);
    c.requestRenderAll();
    this.notify();
  }

  panBy(dx: number, dy: number) {
    this.fitted = false;
    this.canvas.relativePan(new Point(dx, dy));
    this.canvas.requestRenderAll();
    this.notify();
  }

  /** Resizes the canvas element to the viewport (CSS px); a zoomed or panned view keeps its centre. */
  resize(width: number, height: number) {
    if (width < 1 || height < 1) return;
    const dx = (width - this.canvas.width) / 2, dy = (height - this.canvas.height) / 2;
    this.canvas.setDimensions({ width, height });
    if (this.fitted) this.zoomToFit();
    else this.panBy(dx, dy);
  }

  // ---------------------------------------------------------------- export

  async exportMockup(side: Side = this._side, scale = 1) {
    return canvasToBlob(await this.renderMockup(side, scale));
  }

  async exportSheet() {
    const cell = { w: SCENE.w, h: SCENE.h };
    const pad = 40, gap = 32, header = 104, label = 44;
    const W = pad * 2 + cell.w * 2 + gap;
    const H = header + (cell.h + label) * 2 + gap + pad;
    const views = await Promise.all(SIDES.map(({ id }) => this.renderMockup(id, 1)));
    const out = document.createElement("canvas");
    out.width = W;
    out.height = H;
    const ctx = out.getContext("2d")!;
    const font = getComputedStyle(document.body).fontFamily || "sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#1c1814";
    ctx.font = `800 30px ${font}`;
    ctx.textBaseline = "alphabetic";
    ctx.fillText("KaryaKita · Lembar desain kaos", pad, 58);
    ctx.font = `500 16px ${font}`;
    ctx.fillStyle = "rgba(28,24,20,0.6)";
    const date = new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
    ctx.fillText(`${date} · Area cetak: depan & belakang 30 × 40 cm, lengan 8 × 13 cm`, pad, 86);
    SIDES.forEach(({ id, label: name }, i) => {
      const x = pad + (i % 2) * (cell.w + gap);
      const y = header + Math.floor(i / 2) * (cell.h + label + gap);
      ctx.drawImage(views[i], x, y);
      ctx.strokeStyle = "#e5e5e5";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, cell.w - 1, cell.h - 1);
      const count = (id === this._side ? this.canvas.getObjects() : this.docs[id].objects).filter((o) => o.visible).length;
      ctx.fillStyle = "#1c1814";
      ctx.font = `700 18px ${font}`;
      ctx.fillText(name, x, y + cell.h + 28);
      const nameW = ctx.measureText(name).width;
      ctx.font = `500 15px ${font}`;
      ctx.fillStyle = "rgba(28,24,20,0.55)";
      const { w, h } = stockTemplates[id].printCm;
      ctx.fillText(`  ·  ${count ? `${count} lapisan` : "kosong"} · ${w} × ${h} cm`, x + nameW, y + cell.h + 28);
    });
    return canvasToBlob(out);
  }

  async exportPrintFile(side: Side, dpi: 150 | 300 = 300) {
    const t = stockTemplates[side];
    const W = Math.round((t.printCm.w / 2.54) * dpi);
    const H = Math.round((t.printCm.h / 2.54) * dpi);
    const s = Math.min(W / t.area.w, H / t.area.h);
    const canvas = await renderLayers({
      json: await this.exportJSON(side), area: t.area, width: W, height: H, scale: s,
      tx: (W - t.area.w * s) / 2 - t.area.x * s, ty: (H - t.area.h * s) / 2 - t.area.y * s,
    });
    return withPngDpi(await canvasToBlob(canvas), dpi);
  }

  /** Number of visible layers on a side (for export menus). */
  layerCount(side: Side) {
    return (side === this._side ? this.canvas.getObjects() : this.docs[side].objects).filter((o) => o.visible).length;
  }

  private async renderMockup(side: Side, scale: number) {
    const json = await this.exportJSON(side);
    const background = await this.makeBackground(side);
    return renderLayers({
      json, area: stockTemplates[side].area,
      width: Math.round(SCENE.w * scale), height: Math.round(SCENE.h * scale), scale, tx: 0, ty: 0, background,
      // An own photo may not cover the whole frame; match the workspace instead of transparency.
      fill: this.docs[side].background ? WORKSPACE_FILL : undefined,
      shading: this.shading,
    });
  }

  /** The side's serialized layers, after every feature's `beforeExport` hook has run. */
  private async exportJSON(side: Side) {
    const objs = side === this._side ? this.canvas.getObjects() : this.docs[side].objects;
    const json = objs.map((o) => scrubAssets(this.canvas.serialize(o)));
    await Promise.all(this.features.map((f) => f.beforeExport?.(this, json, side)));
    return json;
  }

  async reset() {
    return this.enqueue(async () => {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
      clearTimeout(this.nudgeTimer);
      this.nudgeTimer = undefined;
      const c = this.canvas;
      this.restoringDepth++;
      try {
        c.discardActiveObject();
        c.remove(...c.getObjects());
      } finally {
        this.restoringDepth--;
      }
      this.docs = { front: emptyDoc(), back: emptyDoc(), left: emptyDoc(), right: emptyDoc() };
      this.canvas.renderer.cloth.settings = DEFAULT_SHADING;
      this.setRegion(null);
      this.thumbs.clear();
      try {
        await this.saving;
        await clearDesign();
        this.persisted.clear();
        this.saveStatus = "saved";
      } catch (err) {
        console.error(err);
        this.saveStatus = "error";
      }
      await this.applyBackground();
      this.emit("commit");
      this.notify();
    });
  }

  // ---------------------------------------------------------------- internals

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn);
    this.queue = run.catch((err) => console.error(err));
    return run;
  }

  private resolve(ids?: string[]) {
    const all = this.canvas.getObjects();
    const objs = ids ? ids.map((id) => this.find(id)).filter((o): o is FabricObject => !!o) : this.selected();
    return objs.sort((a, b) => all.indexOf(a) - all.indexOf(b));
  }

  private insertIndex() {
    const all = this.canvas.getObjects();
    const sel = this.selected();
    return sel.length ? Math.max(...sel.map((o) => all.indexOf(o))) + 1 : all.length;
  }

  private selectObjects(objs: FabricObject[]) {
    const c = this.canvas;
    if (!objs.length) {
      if (c.getActiveObject()) c.discardActiveObject();
    } else if (objs.length === 1) {
      c.setActiveObject(objs[0]);
    } else {
      const all = c.getObjects();
      const sorted = [...objs].sort((a, b) => all.indexOf(a) - all.indexOf(b));
      // Only an in-between state, not "nothing selected".
      this.restoringDepth++;
      c.discardActiveObject();
      this.restoringDepth--;
      const sel = new ActiveSelection(sorted, { canvas: c });
      this.styleSelection(sel);
      c.setActiveObject(sel);
    }
    c.requestRenderAll();
    this.notify();
  }

  private exitTextEditing() {
    const a = this.canvas.getActiveObject() as { isEditing?: boolean; exitEditing?: () => void } | undefined;
    if (!a?.isEditing) return;
    a.exitEditing?.();
    // Record the typed text now: undo and side switches replace the canvas right after this,
    // before the queued commit would run.
    this.commitQueued = false;
    this.commit();
  }

  private flushNudge() {
    if (this.nudgeTimer) this.commit();
  }

  private autoCommit() {
    if (this.restoring || this.commitQueued) return;
    this.commitQueued = true;
    // Let the event's other handlers (features) finish before taking the snapshot.
    queueMicrotask(() => {
      if (!this.commitQueued) return;
      this.commitQueued = false;
      this.commit();
    });
  }

  private bindCanvas() {
    const c = this.canvas;
    c.on("object:added", ({ target }) => {
      if (this.restoring || target.group) return;
      const m = meta(target);
      if (m.kkId) return;
      // Added directly to the canvas by a feature (e.g. a brush stroke): make it a layer.
      m.kkId = newId("l");
      m.kkKind ??= kindOf(target);
      m.kkName ??= DEFAULT_NAMES[m.kkKind];
      m.kkLocked ??= false;
      this.prepare(target);
    });
    c.on("object:modified", () => this.autoCommit());
    c.on("path:created", () => this.autoCommit());
    c.on("text:editing:exited", () => this.autoCommit());
    const live = () => this.notify();
    c.on("object:moving", live);
    c.on("object:scaling", live);
    c.on("object:rotating", live);
    c.on("object:skewing", live);
    c.on("object:resizing", live);
    const onSelection = () => {
      const active = c.getActiveObject();
      if (active instanceof ActiveSelection) this.styleSelection(active);
      if (!this.restoring) {
        const ids = this.doc.selection = this.selected().map((o) => this.idOf(o));
        const step = this.doc.history.current;
        // A new layer is selected before its own step exists.
        if (ids.every((id) => step.ids.includes(id))) step.selection = ids;
      }
      this.emit("selection");
      this.notify();
    };
    c.on("selection:created", onSelection);
    c.on("selection:updated", onSelection);
    c.on("selection:cleared", onSelection);
    // A press may start a drag, which must not end up in the nudge's step.
    c.on("mouse:down:before", () => this.flushNudge());
    // Typed text is saved while typing; its undo step follows when editing ends.
    c.on("text:changed", () => this.scheduleSave());
    c.on("mouse:wheel", (opt: TPointerEventInfo<WheelEvent>) => {
      const e = opt.e;
      e.preventDefault();
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey) {
        const p = c.getViewportPoint(e);
        this.setZoom(this.zoom * Math.pow(0.998, e.deltaY), p);
      } else {
        this.panBy(-e.deltaX, -e.deltaY);
      }
    });
  }

  /** Interaction styling and lock state for a top-level layer object. */
  private prepare(o: FabricObject) {
    o.set({
      transparentCorners: false, cornerColor: "#ffffff", cornerStrokeColor: JADE, borderColor: JADE,
      cornerSize: 9, touchCornerSize: 28, borderScaleFactor: 1.5, padding: 0,
    });
    // Images scale from the corners only, so they never get distorted by accident.
    if (o instanceof FabricImage) o.setControlsVisibility({ ml: false, mr: false, mt: false, mb: false });
    this.applyLock(o);
  }

  private applyLock(o: FabricObject) {
    const locked = !!meta(o).kkLocked;
    o.set({
      selectable: !locked, evented: !locked, hasControls: !locked,
      lockMovementX: locked, lockMovementY: locked, lockRotation: locked, lockScalingX: locked, lockScalingY: locked,
    });
  }

  private styleSelection(sel: ActiveSelection) {
    const locked = sel.getObjects().some((o) => meta(o).kkLocked);
    sel.set({
      transparentCorners: false, cornerColor: "#ffffff", cornerStrokeColor: JADE, borderColor: JADE,
      cornerSize: 9, touchCornerSize: 28, borderScaleFactor: 1.5, hasControls: !locked,
      lockMovementX: locked, lockMovementY: locked, lockRotation: locked, lockScalingX: locked, lockScalingY: locked,
    });
  }

  /** Gives an object (and its group children) new layer ids. */
  private freshIds(o: FabricObject) {
    meta(o).kkId = newId("l");
    if (o instanceof Group) o.getObjects().forEach((c) => this.freshIds(c));
  }

  private enliven(json: Record<string, unknown>[]) {
    return util.enlivenObjects<FabricObject>(json);
  }

  private layerInfo(o: FabricObject): LayerInfo {
    const m = meta(o);
    const id = m.kkId ?? "";
    const kind = m.kkKind ?? kindOf(o);
    return {
      id, name: m.kkName ?? DEFAULT_NAMES[kind], kind, visible: o.visible !== false, locked: !!m.kkLocked,
      opacity: o.opacity ?? 1, blend: blendOf(o.globalCompositeOperation), hasMask: !!m.kkMask, clipped: !!m.kkClip,
      thumbnail: this.thumbs.get(id)?.url, dpi: kind === "image" || kind === "group" ? this.dpiOf(o) : undefined,
    };
  }

  /** Re-renders thumbnails of objects whose serialized form changed. */
  private queueThumbs(objs: FabricObject[], parts?: string[]) {
    objs.forEach((o, i) => {
      const id = this.idOf(o);
      const json = parts?.[i] ?? JSON.stringify(scrubAssets(this.canvas.serialize(o)));
      const entry = this.thumbs.get(id);
      if (entry?.json === json && entry.url) return;
      this.thumbs.set(id, { json, url: entry?.url });
      this.thumbJobs.add(o);
    });
    if (this.thumbJobs.size && !this.thumbTimer) this.thumbTimer = window.setTimeout(() => this.renderThumbs(), 60);
  }

  private renderThumbs() {
    this.thumbTimer = undefined;
    for (const o of this.thumbJobs) {
      const entry = this.thumbs.get(this.idOf(o));
      if (!entry || !o.canvas) continue;
      // Like Photoshop: the layer's own pixels, whatever its mask, opacity or visibility.
      const { visible, opacity, clipPath } = o;
      o.visible = true;
      o.opacity = 1;
      if (clipPath) o.set({ clipPath: undefined, dirty: true });
      try {
        const r = o.getBoundingRect();
        const multiplier = Math.min(4, THUMB_SIZE / Math.max(r.width, r.height, 1));
        entry.url = o.toCanvasElement({ multiplier, enableRetinaScaling: false }).toDataURL("image/png");
      } catch (err) {
        console.error(err);
      } finally {
        o.visible = visible;
        o.opacity = opacity;
        if (clipPath) o.set({ clipPath, dirty: true });
      }
    }
    this.thumbJobs.clear();
    this.notify();
  }

  private async stockElement(src: string) {
    let p = this.stockImages.get(src);
    if (!p) {
      p = util.loadImage(src);
      this.stockImages.set(src, p);
      p.catch(() => this.stockImages.delete(src));
    }
    return p;
  }

  private placeBackground(img: FabricImage, placement: BackgroundPlacement) {
    const fit = Math.min(SCENE.w / img.width, SCENE.h / img.height) * placement.scale;
    img.set({
      originX: "center", originY: "center", scaleX: fit, scaleY: fit,
      left: SCENE.w / 2 + placement.x, top: SCENE.h / 2 + placement.y, selectable: false, evented: false,
    });
  }

  private async makeBackground(side: Side) {
    const bg = this.docs[side].background;
    const custom = bg && this.assets.element(bg.assetId);
    const el = custom || (await this.stockElement(stockTemplates[side].src));
    const img = new FabricImage(el);
    this.placeBackground(img, custom ? bg.placement : { x: 0, y: 0, scale: 1 });
    return img;
  }

  private async applyBackground() {
    const side = this._side;
    let img: FabricImage;
    try {
      img = await this.makeBackground(side);
    } catch {
      this.flash(`Latar ${sideLabel(side)} tidak dapat dimuat.`, "error");
      return;
    }
    if (side !== this._side || this.disposed) return;
    const c = this.canvas;
    c.backgroundImage = img;
    c.renderer.cloth.hold = false;
    c.outline = this.doc.background ? "custom" : "stock";
    c.requestRenderAll();
  }

  private async restoreSaved(doc: SavedDesign, assets: SavedAsset[]) {
    await Promise.all(assets.map(async (a) => {
      try {
        await this.assets.load(a.id, a.blob, a.name);
        this.persisted.add(a.id);
      } catch (err) {
        console.error("Asset restore failed", a.id, err);
      }
    }));
    for (const { id: side } of SIDES) {
      const objs = await this.enliven(JSON.parse(doc.sides[side] ?? "[]") as Record<string, unknown>[]);
      objs.forEach((o) => this.prepare(o));
      const d = this.docs[side];
      d.objects = objs;
      const bg = doc.backgrounds[side];
      d.background = bg && this.assets.has(bg.assetId) ? bg : null;
      d.history = new History({
        layers: this.serializeLayers(objs), ids: objs.map((o) => this.idOf(o)), selection: [], background: d.background,
      });
    }
    if (SIDES.some((s) => s.id === doc.side)) this._side = doc.side;
    this.canvas.renderer.cloth.settings = { ...DEFAULT_SHADING, ...doc.shading };
  }

  private scheduleSave() {
    if (this.disposed) return;
    this.saveStatus = "saving";
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.save(), SAVE_DELAY);
    this.notify();
  }

  private save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    const active = this.canvas.getActiveObject() as { isEditing?: boolean; text?: string } | undefined;
    const typing = !!active?.isEditing && !!active.text?.trim();
    const layersOf = (id: Side) => (typing && id === this._side ? this.serializeLayers() : this.docs[id].history.current.layers);
    const sides = Object.fromEntries(SIDES.map(({ id }) => [id, `[${layersOf(id).join(",")}]`])) as Record<Side, string>;
    const backgrounds: SavedDesign["backgrounds"] = {};
    for (const { id } of SIDES) {
      const bg = this.docs[id].background;
      if (bg) backgrounds[id] = bg;
    }
    const run = async () => {
      const text = Object.values(sides).join("") + JSON.stringify(backgrounds);
      const referenced = [...this.assets.ids()].filter((id) => text.includes(id));
      const added: SavedAsset[] = [];
      for (const id of referenced) {
        if (this.persisted.has(id)) continue;
        const blob = await this.assets.blob(id);
        if (blob) added.push({ id, blob, name: this.assets.name(id) });
      }
      const keep = new Set(referenced);
      const removed = [...this.persisted].filter((id) => !keep.has(id));
      await saveDesign({ v: 1, side: this._side, sides, backgrounds, shading: this.shading, savedAt: Date.now() }, added, removed);
      for (const a of added) this.persisted.add(a.id);
      for (const id of removed) this.persisted.delete(id);
    };
    this.saving = this.saving.then(run).then(
      () => { if (!this.saveTimer) this.saveStatus = "saved"; },
      (err) => {
        console.error("Autosave failed", err);
        this.saveStatus = "error";
      },
    ).finally(() => { if (!this.disposed) this.notify(); });
    return this.saving;
  }
}
