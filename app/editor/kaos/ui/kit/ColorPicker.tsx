"use client";

// Color picker for fills/strokes: HSV square + hue/alpha, hex/RGB input, eyedropper, swatches,
// recent colors (localStorage) and an optional gradient editor. `onChange(v, final)` fires live
// (`final=false`) while dragging / holding a key and once with `final=true` on release or commit.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { SWATCHES } from "../../assets/swatches";
import {
  IconButton,
  NumberField,
  Popover,
  Segmented,
  Slider,
  controlBoxClass,
  cx,
  fieldLabelClass,
  focusRingClass,
  leaveField,
  useDragKeys,
  usePointerDrag,
  type PointerDragHandlers,
} from "./controls";
import { ArrowLeftRight, Pipette, Trash2 } from "./icons";
import {
  formatColor,
  hsvToRgb,
  isGradient,
  luminance,
  normalizeColor,
  paintToCss,
  parseColor,
  rgbToHsv,
  sortStops,
  toHex,
  type GradientPaint,
  type GradientStop,
  type HSVA,
  type Paint,
  type RGBA,
} from "./paint";

export type { GradientPaint, GradientStop, Paint } from "./paint";

/** Transparency checkerboard for paint previews. */
export const CHECKERBOARD: CSSProperties = {
  backgroundColor: "#ffffff",
  backgroundImage: "conic-gradient(#d4d4d4 25%, transparent 0 50%, #d4d4d4 0 75%, transparent 0)",
  backgroundSize: "8px 8px",
};

/** Small preview of a paint over a checkerboard; `null` shows a red "none" slash. */
export function PaintChip({ paint, className }: { paint: Paint | null; className?: string }) {
  return (
    <span
      aria-hidden
      className={cx("relative inline-block shrink-0 overflow-hidden rounded ring-1 ring-inset ring-black/15", className)}
      style={CHECKERBOARD}
    >
      {paint === null ? (
        <span className="absolute inset-0 bg-white">
          <span className="absolute left-1/2 top-1/2 h-[140%] w-0.5 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-coral-500" />
        </span>
      ) : (
        <span className="absolute inset-0" style={{ background: paintToCss(paint) }} />
      )}
    </span>
  );
}

/* ---------------------------------- recent colors store ---------------------------------- */

const RECENT_KEY = "kk-editor-recent-colors";
const RECENT_MAX = 14;
const NO_COLORS: string[] = [];
let recentCache: string[] | null = null;
const recentListeners = new Set<() => void>();

function readRecent(): string[] {
  if (recentCache) return recentCache;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    recentCache = Array.isArray(parsed) ? parsed.filter((c): c is string => typeof c === "string").slice(0, RECENT_MAX) : [];
  } catch {
    // Corrupt JSON or storage blocked (private mode): start empty.
    recentCache = [];
  }
  return recentCache;
}

/** Pushes a color to the shared "Terakhir dipakai" list (deduped, newest first). */
export function addRecentColor(color: string): void {
  const c = normalizeColor(color);
  if (readRecent()[0] === c) return;
  recentCache = [c, ...readRecent().filter((x) => x !== c)].slice(0, RECENT_MAX);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recentCache));
  } catch {
    // Storage full/blocked: keep the in-memory list for this session.
  }
  recentListeners.forEach((f) => f());
}

function subscribeRecent(fn: () => void) {
  recentListeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== RECENT_KEY) return;
    recentCache = null;
    fn();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    recentListeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

/* ---------------------------------------- helpers ---------------------------------------- */

const BLACK: RGBA = { r: 0, g: 0, b: 0, a: 1 };

function toHsv(color: string, keepHue?: number): HSVA {
  const hsv = rgbToHsv(parseColor(color) ?? BLACK);
  // Grays and black carry no hue; keep the one the user had so the hue slider doesn't jump.
  if (keepHue !== undefined && (hsv.s === 0 || hsv.v === 0)) hsv.h = keepHue;
  return hsv;
}

/** Color of a gradient at offset t (used when adding a stop). */
function colorAt(stops: GradientStop[], t: number): string {
  const s = sortStops(stops);
  if (t <= s[0].offset) return s[0].color;
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i], b = s[i + 1];
    if (t > b.offset) continue;
    const k = (t - a.offset) / (b.offset - a.offset || 1);
    const ca = parseColor(a.color) ?? BLACK, cb = parseColor(b.color) ?? BLACK;
    return formatColor({
      r: ca.r + (cb.r - ca.r) * k,
      g: ca.g + (cb.g - ca.g) * k,
      b: ca.b + (cb.b - ca.b) * k,
      a: ca.a + (cb.a - ca.a) * k,
    });
  }
  return s[s.length - 1].color;
}

function describePaint(p: Paint | null): string {
  if (p === null) return "Tidak ada";
  if (isGradient(p)) return p.type === "radial" ? "Gradien radial" : "Gradien linear";
  const c = parseColor(p);
  if (!c) return p;
  const hex = toHex(c).slice(1).toUpperCase();
  return c.a < 1 ? `${hex} · ${Math.round(c.a * 100)}%` : hex;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const round3 = (v: number) => Math.round(v * 1000) / 1000;

declare global {
  interface Window {
    /** EyeDropper API (Chromium); absent elsewhere. */
    EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> };
  }
}

/* ----------------------------------------- picker ----------------------------------------- */

export interface ColorPickerProps {
  label: string;
  value: Paint | null;
  /** Method syntax on purpose: handlers typed `(v: Paint, final) => void` are accepted too. `null` only when `allowNone`. */
  onChange(v: Paint | null, final: boolean): void;
  allowGradient?: boolean;
  allowNone?: boolean;
  /** Colors already used in the design, shown as a swatch row. */
  documentColors?: string[];
  hideLabel?: boolean;
  className?: string;
}

/** Label + swatch trigger that opens the picker in a popover. */
export function ColorPicker(props: ColorPickerProps) {
  const { label, value, hideLabel, className } = props;
  const text = describePaint(value);
  return (
    <div className={cx("flex min-w-0 items-center justify-between gap-2", className)}>
      {!hideLabel && <span className={cx(fieldLabelClass, "truncate")}>{label}</span>}
      <Popover
        label={label}
        align="end"
        className="w-60"
        trigger={
          <button
            type="button"
            aria-label={`${label}: ${text}`}
            title={label}
            className={cx(controlBoxClass, focusRingClass, "flex min-w-0 max-w-full items-center gap-1.5 pl-1 pr-2")}
          >
            <PaintChip paint={value} className="size-5" />
            <span className="truncate tabular-nums">{text}</span>
          </button>
        }
      >
        <ColorPickerPanel {...props} />
      </Popover>
    </div>
  );
}

type Mode = "solid" | "gradient" | "none";

/** What "Tidak ada" turns into: cream, because black would not show on the stock shirts. */
const DEFAULT_SOLID = "#fff6e3";

/** The picker body, for inline use (e.g. inside a tool options popover). */
export function ColorPickerPanel({
  label,
  value,
  onChange,
  allowGradient,
  allowNone,
  documentColors,
  className,
}: ColorPickerProps) {
  const gradient = isGradient(value) ? value : null;
  const mode: Mode = value === null ? "none" : gradient ? "gradient" : "solid";
  const [activeStop, setActiveStop] = useState(0);
  const stopIndex = gradient ? Math.min(activeStop, gradient.stops.length - 1) : 0;
  const current = typeof value === "string" ? value : gradient ? gradient.stops[stopIndex].color : null;

  const [hsv, setHsv] = useState<HSVA>(() => toHsv(current ?? "#000000"));
  const emitted = useRef<string | null>(current);
  const latest = useRef<Paint | null>(value);
  const keyPending = useRef(false);
  const lastSolid = useRef(typeof value === "string" ? value : DEFAULT_SOLID);

  useLayoutEffect(() => {
    latest.current = value;
    if (typeof value === "string") lastSolid.current = value;
  });
  // Resync the HSV state when the color changes from outside (another object, undo, swatch…).
  useEffect(() => {
    if (current === null || current === emitted.current) return;
    emitted.current = current;
    setHsv((prev) => toHsv(current, prev.h));
  }, [current]);

  const recent = useSyncExternalStore(subscribeRecent, readRecent, () => NO_COLORS);
  const [canPick, setCanPick] = useState(false);
  useEffect(() => setCanPick(window.EyeDropper !== undefined), []);

  const emit = (p: Paint | null, final: boolean) => {
    latest.current = p;
    if (final) keyPending.current = false;
    onChange(p, final);
  };

  const setColor = (next: HSVA, final: boolean) => {
    setHsv(next);
    const str = formatColor(hsvToRgb(next));
    emitted.current = str;
    const g = isGradient(latest.current) ? latest.current : null;
    emit(g ? { ...g, stops: g.stops.map((s, i) => (i === stopIndex ? { ...s, color: str } : s)) } : str, final);
    if (final) addRecentColor(str);
  };
  const setColorString = (c: string, final: boolean) => {
    const rgb = parseColor(c);
    if (rgb) setColor(toHsv(formatColor(rgb), hsv.h), final);
  };

  const setMode = (m: Mode) => {
    if (m === mode) return;
    if (m === "none") return emit(null, true);
    if (m === "solid") return emit(gradient ? gradient.stops[stopIndex].color : lastSolid.current, true);
    const base = typeof value === "string" ? value : lastSolid.current;
    const end = luminance(parseColor(base) ?? BLACK) > 0.5 ? "#000000" : "#ffffff";
    setActiveStop(0);
    emit({ type: "linear", angle: 90, stops: [{ offset: 0, color: base }, { offset: 1, color: end }] }, true);
  };

  // SV square + hue + alpha drags
  const dragStart = useRef({ paint: value, hsv });
  const dragColor = (next: HSVA, phase: "start" | "move" | "end") => {
    if (phase === "start") dragStart.current = { paint: value, hsv };
    setColor(next, phase === "end");
  };
  const cancelDrag = () => {
    setHsv(dragStart.current.hsv);
    emitted.current = current;
    emit(dragStart.current.paint, false);
  };
  const svDrag = usePointerDrag<HTMLDivElement>((p, phase) => dragColor({ ...hsv, s: p.x, v: 1 - p.y }, phase), cancelDrag);
  const hueDrag = usePointerDrag<HTMLDivElement>((p, phase) => dragColor({ ...hsv, h: p.x * 360 }, phase), cancelDrag);
  const alphaDrag = usePointerDrag<HTMLDivElement>((p, phase) => dragColor({ ...hsv, a: Math.round(p.x * 100) / 100 }, phase), cancelDrag);
  const keyLive = (next: HSVA) => {
    keyPending.current = true;
    setColor(next, false);
  };

  const rgb = hsvToRgb(hsv);
  const opaque = toHex(rgb);
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const discardHex = useRef(false);
  const commitHex = () => {
    if (hexDraft === null) return;
    setHexDraft(null);
    const raw = hexDraft.trim();
    const parsed = parseColor(/^[0-9a-f]{3,8}$/i.test(raw) ? `#${raw}` : raw);
    if (!parsed) return;
    // 3/6-digit hex carries no alpha: keep the current one.
    const a = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw) ? hsv.a : parsed.a;
    setColor(toHsv(formatColor({ ...parsed, a }), hsv.h), true);
  };

  const pickFromScreen = async () => {
    const Ctor = window.EyeDropper;
    if (!Ctor) return;
    try {
      const { sRGBHex } = await new Ctor().open();
      setColorString(sRGBHex, true);
    } catch {
      // Picking was cancelled (Esc / click away).
    }
  };

  const modes: { value: Mode; label: string }[] = [{ value: "solid", label: "Solid" }];
  if (allowGradient || gradient) modes.push({ value: "gradient", label: "Gradien" });
  if (allowNone) modes.push({ value: "none", label: "Tidak ada" });

  const docColors = documentColors ? [...new Set(documentColors.map(normalizeColor))] : [];
  const swatchGroups = [
    ...(docColors.length ? [{ label: "Warna desain", colors: docColors }] : []),
    ...(recent.length ? [{ label: "Terakhir dipakai", colors: recent }] : []),
    ...SWATCHES,
  ];

  return (
    <div
      className={cx("space-y-2.5", className)}
      onKeyUp={() => {
        if (keyPending.current && latest.current !== null) {
          emit(latest.current, true);
          if (current) addRecentColor(current);
        }
      }}
    >
      {modes.length > 1 && (
        <Segmented label={`Jenis ${label.toLowerCase()}`} hideLabel value={mode} options={modes} onChange={setMode} />
      )}

      {gradient && (
        <GradientEditor
          gradient={gradient}
          active={stopIndex}
          setActive={setActiveStop}
          onChange={emit}
          onKeyLive={() => {
            keyPending.current = true;
          }}
        />
      )}

      {mode === "none" ? (
        <p className="rounded-md bg-neutral-50 px-2 py-3 text-center text-xs text-ink/50">Tanpa warna</p>
      ) : (
        <>
          <div
            role="slider"
            tabIndex={0}
            aria-label="Saturasi dan kecerahan"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(hsv.s * 100)}
            aria-valuetext={`Saturasi ${Math.round(hsv.s * 100)}%, kecerahan ${Math.round(hsv.v * 100)}%`}
            className={cx("relative h-32 cursor-crosshair touch-none rounded-md", focusRingClass)}
            style={{
              backgroundColor: `hsl(${hsv.h} 100% 50%)`,
              backgroundImage: "linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)",
            }}
            {...svDrag}
            onKeyDown={(e) => {
              const d = e.shiftKey ? 0.1 : 0.01;
              const k = e.key;
              if (k === "ArrowLeft" || k === "ArrowRight") keyLive({ ...hsv, s: clamp01(hsv.s + (k === "ArrowRight" ? d : -d)) });
              else if (k === "ArrowUp" || k === "ArrowDown") keyLive({ ...hsv, v: clamp01(hsv.v + (k === "ArrowUp" ? d : -d)) });
              else return;
              e.preventDefault();
            }}
          >
            <span
              className="pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)]"
              style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: opaque }}
            />
          </div>

          <div className="flex items-center gap-2">
            {canPick && (
              <IconButton label="Ambil warna dari layar" icon={Pipette} onClick={pickFromScreen} className="border border-neutral-200" />
            )}
            <div className="min-w-0 flex-1 space-y-2">
              <ChannelSlider
                label="Rona"
                value={Math.round(hsv.h)}
                max={360}
                unit="°"
                pos={hsv.h / 360}
                thumb={`hsl(${hsv.h} 100% 50%)`}
                track={{ background: "linear-gradient(90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}
                drag={hueDrag}
                onKey={(dir, big) => keyLive({ ...hsv, h: Math.min(360, Math.max(0, hsv.h + dir * (big ? 15 : 1))) })}
              />
              <ChannelSlider
                label="Transparansi"
                value={Math.round(hsv.a * 100)}
                max={100}
                unit="%"
                pos={hsv.a}
                thumb={formatColor(rgb)}
                track={{ ...CHECKERBOARD, backgroundSize: "6px 6px" }}
                overlay={`linear-gradient(90deg, transparent, ${opaque})`}
                drag={alphaDrag}
                onKey={(dir, big) => keyLive({ ...hsv, a: clamp01(Math.round((hsv.a + dir * (big ? 0.1 : 0.01)) * 100) / 100) })}
              />
            </div>
          </div>

          <div className="flex gap-1.5">
            <div className={cx(controlBoxClass, "flex min-w-0 flex-1 items-center")}>
              <span aria-hidden className="pl-2 text-[11px] text-ink/45">
                #
              </span>
              <input
                type="text"
                aria-label="Kode warna hex"
                spellCheck={false}
                maxLength={32}
                value={hexDraft ?? opaque.slice(1).toUpperCase()}
                onFocus={(e) => e.currentTarget.select()}
                data-commits=""
                data-draft={hexDraft === null ? undefined : ""}
                onChange={(e) => setHexDraft(e.currentTarget.value)}
                onBlur={() => {
                  if (discardHex.current) setHexDraft(null);
                  else commitHex();
                  discardHex.current = false;
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") leaveField(e.currentTarget);
                  else if (e.key === "Escape" && hexDraft !== null) {
                    e.stopPropagation();
                    discardHex.current = true;
                    leaveField(e.currentTarget);
                  }
                }}
                className="h-full w-full min-w-0 bg-transparent pl-1 pr-2 font-mono text-xs uppercase outline-none"
              />
            </div>
            <NumberField
              label="Transparansi"
              hideLabel
              value={Math.round(hsv.a * 100)}
              min={0}
              max={100}
              unit="%"
              onChange={(v, final) => setColor({ ...hsv, a: v / 100 }, final)}
              className="w-16"
            />
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(["r", "g", "b"] as const).map((k) => (
              <NumberField
                key={k}
                label={k.toUpperCase()}
                value={rgb[k]}
                min={0}
                max={255}
                onChange={(v, final) => setColor(toHsv(formatColor({ ...rgb, [k]: v }), hsv.h), final)}
              />
            ))}
          </div>

          <div className="max-h-48 space-y-2 overflow-y-auto pr-0.5">
            {swatchGroups.map((group) => (
              <div key={group.label}>
                <div className={cx(fieldLabelClass, "mb-1")}>{group.label}</div>
                <div className="grid grid-cols-9 gap-1">
                  {group.colors.map((c) => {
                    const on = current !== null && normalizeColor(c) === normalizeColor(current);
                    return (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Warna ${c}`}
                        aria-pressed={on}
                        title={c}
                        onClick={() => setColorString(c, true)}
                        className={cx(
                          "aspect-square rounded transition-transform hover:scale-110",
                          focusRingClass,
                          on && "ring-2 ring-jade-600 ring-offset-1",
                        )}
                      >
                        <PaintChip paint={c} className="size-full" />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ChannelSlider({
  label,
  value,
  max,
  unit,
  pos,
  thumb,
  track,
  overlay,
  drag,
  onKey,
}: {
  label: string;
  value: number;
  max: number;
  unit: string;
  pos: number;
  thumb: string;
  track: CSSProperties;
  overlay?: string;
  drag: PointerDragHandlers<HTMLDivElement>;
  onKey: (dir: 1 | -1, big: boolean) => void;
}) {
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={`${value}${unit}`}
      className={cx("relative h-3 cursor-pointer touch-none rounded-full", focusRingClass)}
      style={track}
      {...drag}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowUp") onKey(1, e.shiftKey);
        else if (e.key === "ArrowLeft" || e.key === "ArrowDown") onKey(-1, e.shiftKey);
        else return;
        e.preventDefault();
      }}
    >
      {overlay && <span className="absolute inset-0 rounded-full" style={{ background: overlay }} />}
      <span className="absolute inset-0 rounded-full ring-1 ring-inset ring-black/10" />
      <span
        className="pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)]"
        style={{ left: `${pos * 100}%`, backgroundColor: thumb }}
      />
    </div>
  );
}

/* ------------------------------------- gradient editor ------------------------------------ */

function GradientEditor({
  gradient,
  active,
  setActive,
  onChange,
  onKeyLive,
}: {
  gradient: GradientPaint;
  active: number;
  setActive: (i: number) => void;
  onChange: (g: GradientPaint, final: boolean) => void;
  onKeyLive: () => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const handleRefs = useRef<(HTMLDivElement | null)[]>([]);
  const drag = useRef<{ id: number; moved: boolean } | null>(null);
  const dragKeys = useDragKeys();
  const { stops } = gradient;

  const offsetAt = (clientX: number) => {
    const r = barRef.current!.getBoundingClientRect();
    return round3(clamp01((clientX - r.left) / (r.width || 1)));
  };
  const moveStop = (i: number, offset: number, final: boolean) =>
    onChange({ ...gradient, stops: stops.map((s, j) => (j === i ? { ...s, offset } : s)) }, final);
  const removeStop = (i: number) => {
    if (stops.length <= 2) return;
    setActive(Math.max(0, i - 1));
    onChange({ ...gradient, stops: stops.filter((_, j) => j !== i) }, true);
    requestAnimationFrame(() => handleRefs.current[Math.max(0, i - 1)]?.focus());
  };

  return (
    <div className="space-y-2">
      <div className="px-1.5">
        <div
          ref={barRef}
          className="relative h-5 cursor-copy rounded"
          style={CHECKERBOARD}
          title="Klik untuk menambah titik warna"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            const offset = offsetAt(e.clientX);
            setActive(stops.length);
            onChange({ ...gradient, stops: [...stops, { offset, color: colorAt(stops, offset) }] }, true);
          }}
        >
          <span
            className="absolute inset-0 rounded ring-1 ring-inset ring-black/10"
            style={{ background: paintToCss({ type: "linear", angle: 90, stops }) }}
          />
        </div>
        <div className="relative h-4">
          {stops.map((s, i) => (
            <div
              key={i}
              ref={(el) => {
                handleRefs.current[i] = el;
              }}
              role="slider"
              tabIndex={0}
              aria-label={`Titik warna ${i + 1}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(s.offset * 100)}
              aria-valuetext={`${Math.round(s.offset * 100)}%, ${s.color}`}
              className={cx(
                "absolute top-0.5 size-3.5 -translate-x-1/2 cursor-ew-resize touch-none rounded-[3px] border-2 shadow-sm outline-none",
                i === active ? "z-10 border-jade-600 ring-2 ring-jade-600/30" : "border-white ring-1 ring-black/30",
                "focus-visible:ring-2 focus-visible:ring-jade-600/60",
              )}
              style={{ left: `${s.offset * 100}%`, ...CHECKERBOARD, backgroundSize: "4px 4px" }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                e.currentTarget.focus();
                setActive(i);
                drag.current = { id: e.pointerId, moved: false };
                dragKeys.hold(() => {
                  drag.current = null;
                  onChange(gradient, false);
                });
              }}
              onPointerMove={(e) => {
                if (drag.current?.id !== e.pointerId) return;
                drag.current.moved = true;
                moveStop(i, offsetAt(e.clientX), false);
              }}
              onPointerUp={(e) => {
                if (drag.current?.id !== e.pointerId) return;
                const moved = drag.current.moved;
                drag.current = null;
                dragKeys.release();
                if (moved) moveStop(i, offsetAt(e.clientX), true);
              }}
              onPointerCancel={() => {
                drag.current = null;
                dragKeys.release();
              }}
              onFocus={() => setActive(i)}
              onKeyDown={(e) => {
                const d = e.shiftKey ? 0.1 : 0.01;
                if (e.key === "Delete" || e.key === "Backspace") {
                  e.preventDefault();
                  removeStop(i);
                  return;
                }
                let next: number;
                if (e.key === "ArrowRight" || e.key === "ArrowUp") next = s.offset + d;
                else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = s.offset - d;
                else if (e.key === "Home") next = 0;
                else if (e.key === "End") next = 1;
                else return;
                e.preventDefault();
                onKeyLive();
                moveStop(i, round3(clamp01(next)), false);
              }}
            >
              <span className="absolute inset-0" style={{ backgroundColor: s.color }} />
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-end gap-1">
        <Segmented
          label="Tipe gradien"
          hideLabel
          className="flex-1"
          value={gradient.type}
          options={[
            { value: "linear", label: "Linear" },
            { value: "radial", label: "Radial" },
          ]}
          onChange={(type) => onChange({ ...gradient, type }, true)}
        />
        <IconButton
          label="Balik arah gradien"
          icon={ArrowLeftRight}
          onClick={() =>
            onChange({ ...gradient, stops: stops.map((s) => ({ ...s, offset: round3(1 - s.offset) })) }, true)
          }
        />
        <IconButton
          label="Hapus titik warna"
          shortcut="Delete"
          icon={Trash2}
          disabled={stops.length <= 2}
          onClick={() => removeStop(active)}
        />
      </div>
      {gradient.type === "linear" && (
        <Slider
          label="Sudut"
          value={Math.round(gradient.angle)}
          min={0}
          max={360}
          unit="°"
          onChange={(angle, final) => onChange({ ...gradient, angle }, final)}
        />
      )}
    </div>
  );
}
