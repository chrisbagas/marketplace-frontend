"use client";

// Canvas and image tools adapted from zyadhajaji/threadforge (MIT).
// The upstream license is included at /licenses/threadforge.txt.
import { Canvas, FabricImage } from "fabric";
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Area, Side } from "./templates";

type Layer = { id: number; name: string };
type Artwork = Layer & { image: FabricImage };
type Adjustments = { angle: number; opacity: number; flipX: boolean; flipY: boolean };
type Selection = Adjustments & { id: number; widthPx: number };
type Stack = { area: Area; items: Artwork[]; focus: FabricImage | null };
type Editor = {
  canvas: Canvas;
  stacks: Partial<Record<Side, Stack>>;
  visible: Stack | null;
  lifetime: AbortController;
  nextId: number;
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function constrain(image: FabricImage, area: Area, keepCenter = false) {
  // Fabric caches corner coordinates. Pointer transforms have already changed the
  // object, but those cached coordinates may still describe the previous frame.
  image.setCoords();
  const box = image.getBoundingRect();
  const width = keepCenter ? 2 * Math.min(image.left - area.x, area.x + area.w - image.left) : area.w;
  const height = keepCenter ? 2 * Math.min(image.top - area.y, area.y + area.h - image.top) : area.h;
  const factor = Math.min(1, width / box.width, height / box.height);
  if (factor < 1) image.scale(image.scaleX * factor);
  const halfW = box.width * factor / 2;
  const halfH = box.height * factor / 2;
  image.set({
    left: clamp(image.left, area.x + halfW, area.x + area.w - halfW),
    top: clamp(image.top, area.y + halfH, area.y + area.h - halfH),
  });
  image.setCoords();
}

function remap(image: FabricImage, from: Area, to: Area) {
  const box = image.getBoundingRect();
  // Preserve the fraction of the maximum fitted scale and of the available
  // travel on each axis. Switching aspect ratios and back won't erode the size.
  const fit = (a: Area) => Math.min(a.w / box.width, a.h / box.height);
  const factor = fit(to) / fit(from);
  const fraction = (offset: number, travel: number) => travel > 1e-8 ? clamp(offset / travel, 0, 1) : 0.5;
  const u = fraction(box.left - from.x, from.w - box.width);
  const v = fraction(box.top - from.y, from.h - box.height);
  image.scale(image.scaleX * factor);
  image.set({
    left: to.x + to.w / 2 + (u - 0.5) * (to.w - box.width * factor),
    top: to.y + to.h / 2 + (v - 0.5) * (to.h - box.height * factor),
  });
  constrain(image, to);
}

function selectedLayer(editor: Editor | null) {
  const image = editor?.canvas.getActiveObject();
  return image && editor?.visible?.items.find(item => item.image === image);
}

function layerList(stack: Stack): Layer[] {
  return stack.items.map(({ id, name }) => ({ id, name }));
}

async function isArtworkFile(file: File) {
  // MIME and extension alone can both be wrong. Inspect just the signature;
  // the browser decoder validates the rest without reading the file twice.
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  return (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    || (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
      && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a)
    || (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46
      && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50);
}

export function useArtwork(host: RefObject<HTMLDivElement | null>, side: Side, area: Area) {
  const canvas = useRef<Canvas | null>(null);
  const editor = useRef<Editor | null>(null);
  const [layers, setLayers] = useState<Layer[]>([]);
  const [selected, setSelected] = useState<Selection | null>(null);
  const syncSelection = useCallback(() => {
    const layer = selectedLayer(editor.current);
    if (!layer) { setSelected(null); return; }
    const { angle, opacity, flipX, flipY } = layer.image;
    setSelected({ id: layer.id, angle, opacity, flipX, flipY, widthPx: layer.image.getScaledWidth() });
  }, []);

  useLayoutEffect(() => {
    if (!host.current) return;
    const el = document.createElement("canvas");
    host.current.appendChild(el);
    const c = new Canvas(el, {
      width: 640, height: 800, selection: false, selectionKey: null, preserveObjectStacking: true,
      uniformScaling: true, uniScaleKey: null, centeredScaling: true, centeredKey: null,
    });
    c.setDimensions({ width: "100%", height: "100%" }, { cssOnly: true });
    const state: Editor = { canvas: c, stacks: {}, visible: null, lifetime: new AbortController(), nextId: 1 };
    canvas.current = c;
    editor.current = state;
    const onTransform = (target: unknown, scaling = false) => {
      if (target instanceof FabricImage && state.visible) constrain(target, state.visible.area, scaling);
    };
    const off = [
      c.on("object:moving", ({ target }) => onTransform(target)),
      c.on("object:rotating", ({ target }) => onTransform(target)),
      c.on("object:scaling", ({ target }) => onTransform(target, true)),
      c.on("object:modified", syncSelection),
      c.on("selection:created", syncSelection),
      c.on("selection:updated", syncSelection),
      c.on("selection:cleared", syncSelection),
    ];
    return () => {
      editor.current = null;
      canvas.current = null;
      state.lifetime.abort();
      for (const unsubscribe of off) unsubscribe();
      // Canvas.dispose owns mounted objects (and the page-owned background).
      // The other sides were detached, so Fabric cannot release them for us.
      for (const stack of Object.values(state.stacks)) {
        if (stack !== state.visible) for (const item of stack.items) item.image.dispose();
      }
      void c.dispose();
      el.remove();
    };
  }, [host, syncSelection]);

  const { x, y, w, h } = area;
  useLayoutEffect(() => {
    const state = editor.current;
    if (!state) return;
    const c = state.canvas;
    const next = { x, y, w, h };
    const stack = state.stacks[side] ??= { area: next, items: [], focus: null };
    const switching = stack !== state.visible;
    if (switching && state.visible) {
      const previous = state.visible;
      previous.focus = selectedLayer(state)?.image ?? null;
      c.discardActiveObject();
      for (const { image } of previous.items) c.remove(image);
    }
    const old = stack.area;
    if (x !== old.x || y !== old.y || w !== old.w || h !== old.h) {
      for (const { image } of stack.items) remap(image, old, next);
      stack.area = next;
    }
    state.visible = stack;
    if (switching) {
      for (const { image } of stack.items) c.add(image);
      if (stack.focus) c.setActiveObject(stack.focus);
      setLayers(layerList(stack));
    }
    syncSelection();
    c.requestRenderAll();
  }, [host, side, x, y, w, h, syncSelection]);

  const add = useCallback(async (file: File) => {
    const state = editor.current;
    const stack = state?.visible;
    if (!state || !stack) return;
    const { signal } = state.lifetime;
    const valid = await isArtworkFile(file);
    if (signal.aborted) return;
    if (!valid) throw new Error("Pilih gambar PNG, JPG, atau WebP.");
    const url = URL.createObjectURL(file);
    let image: FabricImage;
    try {
      image = await FabricImage.fromURL(url, { signal });
    } catch {
      if (signal.aborted) return;
      throw new Error("Gambar tidak dapat dibuka. Coba file lain.");
    } finally {
      URL.revokeObjectURL(url);
    }
    if (signal.aborted) { image.dispose(); return; }
    // Finish on the originating side, using its latest (possibly replaced) area.
    const a = stack.area;
    image.set({
      originX: "center", originY: "center", left: a.x + a.w / 2, top: a.y + a.h / 2,
      strokeWidth: 0, lockScalingFlip: true, transparentCorners: false,
      cornerColor: "#087660", cornerSize: 16, touchCornerSize: 34,
    });
    image.setControlsVisibility({ ml: false, mr: false, mt: false, mb: false });
    image.scale(0.72 * Math.min(a.w / image.width, a.h / image.height));
    stack.items.push({ id: state.nextId++, name: file.name, image });
    stack.focus = image;
    if (stack === state.visible) {
      state.canvas.add(image);
      state.canvas.setActiveObject(image);
      state.canvas.requestRenderAll();
      setLayers(layerList(stack));
    }
  }, []);

  const select = useCallback((id: number) => {
    const state = editor.current;
    const layer = state?.visible?.items.find(item => item.id === id);
    if (!state || !layer) return;
    state.canvas.setActiveObject(layer.image);
    state.canvas.requestRenderAll();
  }, []);

  const remove = useCallback(() => {
    const state = editor.current;
    const stack = state?.visible;
    const layer = selectedLayer(state);
    if (!state || !stack || !layer) return;
    state.canvas.discardActiveObject();
    state.canvas.remove(layer.image);
    stack.items.splice(stack.items.indexOf(layer), 1);
    stack.focus = null;
    layer.image.dispose();
    setLayers(layerList(stack));
    state.canvas.requestRenderAll();
  }, []);

  const center = useCallback(() => {
    const state = editor.current;
    const a = state?.visible?.area;
    const layer = selectedLayer(state);
    if (!state || !a || !layer) return;
    layer.image.set({ left: a.x + a.w / 2, top: a.y + a.h / 2 });
    layer.image.setCoords();
    state.canvas.requestRenderAll();
  }, []);

  const update = useCallback((patch: Partial<Adjustments>) => {
    const state = editor.current;
    const a = state?.visible?.area;
    const layer = selectedLayer(state);
    if (!state || !a || !layer) return;
    const { image } = layer;
    if (patch.opacity !== undefined && Number.isFinite(patch.opacity)) image.set("opacity", clamp(patch.opacity, 0, 1));
    if (patch.flipX !== undefined) image.set("flipX", patch.flipX);
    if (patch.flipY !== undefined) image.set("flipY", patch.flipY);
    if (patch.angle !== undefined && Number.isFinite(patch.angle)) image.set("angle", clamp(patch.angle, 0, 360));
    constrain(image, a);
    syncSelection();
    state.canvas.requestRenderAll();
  }, [syncSelection]);

  return { canvas, layers, selected, add, select, remove, center, update };
}
