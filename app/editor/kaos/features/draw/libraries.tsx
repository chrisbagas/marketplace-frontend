"use client";

import { useMemo, useState, type ComponentType } from "react";
import { Circle, Ellipse, Group, Line, Polygon, Rect, Triangle, loadSVGFromString, type FabricObject } from "fabric";
import { ELEMENTS, ELEMENT_CATEGORIES, elementSvg, type ElementDef } from "../../assets/elements";
import { meta, type DesignEditor } from "../../engine/editor";
import { Select, controlBoxClass, focusRingClass } from "../../ui/kit/controls";
import { Circle as CircleIcon, Hexagon, Minus, Pentagon, Search, Square, Star, Triangle as TriangleIcon } from "../../ui/kit/icons";

const DEFAULT_COLOR = "#0e7a52";
const SHAPE_STYLE = { fill: DEFAULT_COLOR, strokeWidth: 0, strokeUniform: true, strokeLineJoin: "round" } as const;

function polygon(sides: number, size: number, innerRatio = 1) {
  const vertices = innerRatio === 1 ? sides : sides * 2;
  return new Polygon(Array.from({ length: vertices }, (_, i) => {
    const angle = i * 2 * Math.PI / vertices - Math.PI / 2;
    const r = size / 2 * (i % 2 ? innerRatio : 1);
    return { x: r * Math.cos(angle), y: r * Math.sin(angle) };
  }), SHAPE_STYLE);
}

function OvalIcon({ className }: { className?: string }) {
  return <CircleIcon className={`${className} scale-y-75`} />;
}

const SHAPES: { id: string; label: string; Icon: ComponentType<{ className?: string }>; create: (size: number) => FabricObject }[] = [
  { id: "square", label: "Persegi", Icon: Square, create: (size) => new Rect({ ...SHAPE_STYLE, width: size, height: size }) },
  { id: "rounded", label: "Persegi sudut bulat", Icon: Square, create: (size) => new Rect({ ...SHAPE_STYLE, width: size, height: size, rx: size * 0.18, ry: size * 0.18 }) },
  { id: "circle", label: "Lingkaran", Icon: CircleIcon, create: (size) => new Circle({ ...SHAPE_STYLE, radius: size / 2 }) },
  { id: "oval", label: "Oval", Icon: OvalIcon, create: (size) => new Ellipse({ ...SHAPE_STYLE, rx: size / 2, ry: size / 3 }) },
  { id: "triangle", label: "Segitiga", Icon: TriangleIcon, create: (size) => new Triangle({ ...SHAPE_STYLE, width: size, height: size * Math.sqrt(3) / 2 }) },
  { id: "pentagon", label: "Segi lima", Icon: Pentagon, create: (size) => polygon(5, size) },
  { id: "hexagon", label: "Segi enam", Icon: Hexagon, create: (size) => polygon(6, size) },
  { id: "star", label: "Bintang", Icon: Star, create: (size) => polygon(5, size, 0.46) },
  { id: "line", label: "Garis", Icon: Minus, create: (size) => new Line([0, 0, size, 0], { ...SHAPE_STYLE, fill: null, stroke: DEFAULT_COLOR, strokeWidth: 4, strokeLineCap: "round" }) },
];

const tileClass = `flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-lg border border-neutral-200 px-1 py-2 text-center text-[11px] leading-tight text-ink/80 hover:border-jade-600/30 hover:bg-jade-50 disabled:cursor-wait ${focusRingClass}`;
const initialSize = ({ area }: DesignEditor) => Math.min(area.w, area.h) * 0.55;

export function ShapesLibrary({ editor, close }: { editor: DesignEditor; close: () => void }) {
  return (
    <div className="grid grid-cols-3 gap-2 p-3">
      {SHAPES.map(({ id, label, Icon, create }) => (
        <button key={id} type="button" className={tileClass} title={label} onClick={() => {
          editor.setTool("select");
          editor.add(create(initialSize(editor)), { name: label, kind: "shape", center: true });
          close();
        }}>
          <Icon className="size-6 text-jade-700" />
          {label}
        </button>
      ))}
    </div>
  );
}

const CATEGORIES = [{ value: "all", label: "Semua kategori" }, ...ELEMENT_CATEGORIES.map(({ id, label }) => ({ value: id, label }))];
const SEARCH_INDEX = ELEMENTS.map((element) => ({ element, text: [element.label, ...element.tags].join(" ").toLowerCase() }));

async function makeElement(def: ElementDef) {
  const { objects } = await loadSVGFromString(elementSvg(def, DEFAULT_COLOR), (_, object) => {
    object.set({ strokeWidth: 0, strokeLineJoin: "round", strokeUniform: true });
    // A path remains a fillable element if its parent is split into layers.
    Object.assign(meta(object), { kkKind: "element", kkName: def.label });
  });
  const parts = objects.filter((object): object is FabricObject => object !== null);
  if (!parts.length) throw new Error(`Empty element: ${def.id}`);
  // Only multipart SVGs need a group; keep each path's fill rule and stacking order.
  return parts.length === 1 ? parts[0] : new Group(parts, { strokeWidth: 0 });
}

export function ElementsLibrary({ editor, close }: { editor: DesignEditor; close: () => void }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [busy, setBusy] = useState(false);
  const elements = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return SEARCH_INDEX.filter(({ element, text }) => (
      (category === "all" || element.category === category) && terms.every((term) => text.includes(term))
    ));
  }, [category, query]);

  const insert = async (def: ElementDef) => {
    const side = editor.side;
    setBusy(true);
    try {
      const object = await makeElement(def);
      if (editor.canvas.disposed || side !== editor.side) return;
      const size = initialSize(editor);
      const scale = size / Math.max(object.width, object.height);
      object.scale(scale);
      editor.setTool("select");
      editor.add(object, { name: def.label, kind: "element", center: true });
      close();
    } catch {
      if (!editor.canvas.disposed) editor.flash("Elemen tidak dapat dimuat.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 p-3">
      <div className={`${controlBoxClass} flex items-center gap-1.5 px-2 focus-within:ring-2 focus-within:ring-jade-600/40`}>
        <Search aria-hidden className="size-3.5 shrink-0 text-ink/55" />
        <input type="search" value={query} aria-label="Cari elemen" placeholder="Cari elemen…" className="min-w-0 flex-1 bg-transparent outline-none" onChange={(event) => setQuery(event.currentTarget.value)} />
      </div>
      <Select label="Kategori elemen" hideLabel value={category} options={CATEGORIES} onChange={setCategory} />
      {elements.length ? (
        <div className="grid grid-cols-3 gap-2" aria-busy={busy}>
          {elements.map(({ element }) => (
            <button key={element.id} type="button" className={tileClass} title={element.label} disabled={busy} onClick={() => void insert(element)}>
              {/* The catalog is trusted, local vector artwork; the image keeps previews out of the interactive SVG tree. */}
              <img src={`data:image/svg+xml,${encodeURIComponent(elementSvg(element, DEFAULT_COLOR))}`} alt="" loading="lazy" decoding="async" width={36} height={36} />
              {element.label}
            </button>
          ))}
        </div>
      ) : (
        <p role="status" className="px-1 py-3 text-center text-xs text-ink/55">Tidak ada elemen yang cocok.</p>
      )}
    </div>
  );
}
