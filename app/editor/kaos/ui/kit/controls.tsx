"use client";

// Compact pro-tool controls for the editor chrome (light theme: white panels, neutral-200 borders,
// jade for active/primary states, 28 px controls). Every control has an accessible name and
// accepts `className`. Value controls call `onChange(v, final)`: `final=false` while dragging or
// holding a key, `final=true` once on release/commit — apply live on false, commit history on true.

import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type ComponentType,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight } from "./icons";

export type IconComponent = ComponentType<{ className?: string }>;

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

const clamp = (v: number, min = -Infinity, max = Infinity) => Math.min(max, Math.max(min, v));

function stepDecimals(step: number): number {
  const s = String(step);
  const i = s.indexOf(".");
  return i < 0 ? 0 : s.length - i - 1;
}

/** Snaps to the step grid and strips float noise (0.1 + 0.2 → 0.3). */
function snap(v: number, step: number, min?: number): number {
  const base = min !== undefined && Number.isFinite(min) ? min : 0;
  return Number((Math.round((v - base) / step) * step + base).toFixed(stepDecimals(step)));
}

function formatNumber(v: number, step: number): string {
  return String(Number(v.toFixed(Math.max(stepDecimals(step), 0))));
}

/** Arrow / Page / Home / End key → new value, or undefined when the key is not a step key. */
function keyStep(e: ReactKeyboardEvent, value: number, step: number, min?: number, max?: number): number | undefined {
  const big = step * 10;
  switch (e.key) {
    case "ArrowRight":
    case "ArrowUp":
      return value + (e.shiftKey ? big : step);
    case "ArrowLeft":
    case "ArrowDown":
      return value - (e.shiftKey ? big : step);
    case "PageUp":
      return value + big;
    case "PageDown":
      return value - big;
    case "Home":
      return min;
    case "End":
      return max;
  }
  return undefined;
}

export const fieldLabelClass = "text-[11px] font-medium leading-4 text-ink/60";
export const controlBoxClass =
  "h-7 rounded-md border border-neutral-200 bg-white text-xs text-ink outline-none transition-colors hover:border-neutral-300 focus-within:border-jade-600 focus-within:ring-2 focus-within:ring-jade-600/15";
export const focusRingClass = "outline-none focus-visible:ring-2 focus-visible:ring-jade-600/40";

export interface PointerDragHandlers<E extends HTMLElement> {
  onPointerDown(e: ReactPointerEvent<E>): void;
  onPointerMove(e: ReactPointerEvent<E>): void;
  onPointerUp(e: ReactPointerEvent<E>): void;
  onPointerCancel(e: ReactPointerEvent<E>): void;
}

/**
 * Owns the keyboard while a control is dragged: Esc and Ctrl+Z call `cancel`, and no other key
 * reaches the editor (Delete would remove the layer being edited).
 */
export function useDragKeys() {
  const stop = useRef<() => void>(undefined);
  const release = useCallback(() => {
    stop.current?.();
    stop.current = undefined;
  }, []);
  useEffect(() => release, [release]);
  const hold = useCallback((cancel: () => void) => {
    release();
    const onKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      if (e.key !== "Escape" && !((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z")) return;
      e.preventDefault();
      release();
      cancel();
    };
    window.addEventListener("keydown", onKey, true);
    stop.current = () => window.removeEventListener("keydown", onKey, true);
  }, [release]);
  return { hold, release };
}

/** Takes the focus out of a field: to the popover around it, whose keys keep working, or to the page. */
export function leaveField(field: HTMLElement) {
  const panel = field.closest<HTMLElement>("[role=dialog]");
  if (panel) panel.focus({ preventScroll: true });
  else field.blur();
}

/**
 * Pointer drag helper for custom sliders/areas: captures the pointer and reports the position
 * normalized to the element box (0–1). The element receives focus on press. `onCancel` (Esc)
 * restores the value from before the press.
 */
export function usePointerDrag<E extends HTMLElement = HTMLElement>(
  cb: (pos: { x: number; y: number; shiftKey: boolean }, phase: "start" | "move" | "end") => void,
  onCancel: () => void,
): PointerDragHandlers<E> {
  const cbRef = useRef(cb);
  const cancelRef = useRef(onCancel);
  useLayoutEffect(() => {
    cbRef.current = cb;
    cancelRef.current = onCancel;
  });
  const pointer = useRef<number | null>(null);
  const keys = useDragKeys();
  const read = (e: ReactPointerEvent<E>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: clamp((e.clientX - r.left) / (r.width || 1), 0, 1),
      y: clamp((e.clientY - r.top) / (r.height || 1), 0, 1),
      shiftKey: e.shiftKey,
    };
  };
  const end = (e: ReactPointerEvent<E>) => {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    keys.release();
    cbRef.current(read(e), "end");
  };
  return {
    onPointerDown(e: ReactPointerEvent<E>) {
      if (e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.focus();
      pointer.current = e.pointerId;
      keys.hold(() => {
        pointer.current = null;
        cancelRef.current();
      });
      cbRef.current(read(e), "start");
    },
    onPointerMove(e: ReactPointerEvent<E>) {
      if (pointer.current === e.pointerId) cbRef.current(read(e), "move");
    },
    onPointerUp: end,
    onPointerCancel: end,
  };
}

/**
 * Keyboard stepping with live/final semantics: each repeat emits `final=false`, releasing the key
 * emits the last value once with `final=true`.
 */
export function useKeyCommit(onChange: (v: number, final: boolean) => void) {
  const pending = useRef<number | null>(null);
  return {
    step(e: ReactKeyboardEvent, next: number | undefined) {
      if (next === undefined) return false;
      e.preventDefault();
      pending.current = next;
      onChange(next, false);
      return true;
    },
    release() {
      if (pending.current === null) return;
      const v = pending.current;
      pending.current = null;
      onChange(v, true);
    },
  };
}

/* ------------------------------------------------------------------------------------------ */

export function Section({
  title,
  children,
  actions,
  defaultOpen = true,
  className,
}: {
  title: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  return (
    <section className={cx("border-b border-neutral-200 last:border-b-0", className)}>
      <div className="flex h-9 items-center gap-1 pl-1.5 pr-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((o) => !o)}
          className={cx(
            "flex h-7 min-w-0 flex-1 items-center gap-1 rounded-md px-1 text-left text-xs font-semibold text-ink hover:bg-neutral-100",
            focusRingClass,
          )}
        >
          <ChevronRight className={cx("size-3.5 shrink-0 text-ink/40 transition-transform", open && "rotate-90")} />
          <span className="truncate">{title}</span>
        </button>
        {actions && <div className="flex shrink-0 items-center gap-0.5">{actions}</div>}
      </div>
      {open && (
        <div id={bodyId} className="space-y-3 px-3 pb-3 pt-0.5">
          {children}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ */

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
  disabled,
  className,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number, final: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  const labelId = useId();
  const last = useRef(value);
  const emit = (v: number, final: boolean) => {
    const next = clamp(snap(v, step, min), min, max);
    if (next === last.current && !final) return;
    last.current = next;
    onChange(next, final);
  };
  useEffect(() => {
    last.current = value;
  }, [value]);
  const start = useRef(value);
  const drag = usePointerDrag<HTMLDivElement>((p, phase) => {
    if (disabled) return;
    if (phase === "start") start.current = value;
    emit(min + p.x * (max - min), phase === "end");
  }, () => {
    last.current = start.current;
    onChange(start.current, false);
  });
  const keys = useKeyCommit(onChange);
  const span = max - min || 1;
  const pct = ((clamp(value, min, max) - min) / span) * 100;
  // Bipolar ranges (e.g. -100…100) fill from zero.
  const zero = min < 0 && max > 0 ? ((0 - min) / span) * 100 : 0;
  const fillStart = Math.min(zero, pct);
  const fillEnd = Math.max(zero, pct);

  return (
    <div className={cx("space-y-1", disabled && "pointer-events-none opacity-50", className)}>
      <div className="flex items-center justify-between gap-2">
        <span id={labelId} className={fieldLabelClass}>
          {label}
        </span>
        <NumberField
          label={label}
          hideLabel
          value={value}
          min={min}
          max={max}
          step={step}
          unit={unit}
          onChange={onChange}
          disabled={disabled}
          className="w-[4.5rem]"
        />
      </div>
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-labelledby={labelId}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${formatNumber(value, step)}${unit ?? ""}`}
        aria-disabled={disabled || undefined}
        className={cx("group relative flex h-4 cursor-pointer touch-none items-center rounded-full", focusRingClass)}
        {...drag}
        onKeyDown={(e) => {
          const next = keyStep(e, value, step, min, max);
          keys.step(e, next === undefined ? undefined : clamp(snap(next, step, min), min, max));
        }}
        onKeyUp={keys.release}
        onBlur={keys.release}
      >
        <div className="absolute inset-x-0 h-1 rounded-full bg-neutral-200" />
        <div
          className="absolute h-1 rounded-full bg-jade-600"
          style={{ left: `${fillStart}%`, width: `${fillEnd - fillStart}%` }}
        />
        <div
          className="absolute size-3 -translate-x-1/2 rounded-full border-2 border-jade-600 bg-white shadow-sm transition-transform group-hover:scale-110 group-active:scale-110"
          style={{ left: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */

/**
 * Numeric input. Type + Enter/blur commits (final), Esc reverts, ↑/↓ step (Shift ×10, Alt ×0.1),
 * drag the label horizontally to scrub. `data-draft` marks a typed value that is not applied yet:
 * without one, Ctrl+Z belongs to the editor (see `isTypingTarget`).
 */
export function NumberField({
  label,
  value,
  step = 1,
  min,
  max,
  unit,
  onChange,
  hideLabel,
  icon: Icon,
  disabled,
  className,
}: {
  label: string;
  value: number;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  onChange: (v: number, final: boolean) => void;
  /** Visually hide the scrub label (keeps `aria-label`). */
  hideLabel?: boolean;
  /** Short prefix icon used instead of the text label (e.g. rotation). */
  icon?: IconComponent;
  disabled?: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fmt = (v: number) => formatNumber(v, step);
  const fix = (v: number) => clamp(snap(v, step), min, max);
  const keys = useKeyCommit(onChange);
  const discard = useRef(false);

  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    const parsed = parseFloat(draft.replace(",", "."));
    if (Number.isFinite(parsed) && fix(parsed) !== value) onChange(fix(parsed), true);
  };

  const scrub = useRef<{ x: number; v: number; moved: boolean; id: number } | null>(null);
  const scrubKeys = useDragKeys();
  const onScrubDown = (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    scrub.current = { x: e.clientX, v: value, moved: false, id: e.pointerId };
    scrubKeys.hold(() => {
      const s = scrub.current;
      scrub.current = null;
      if (s?.moved) onChange(s.v, false);
    });
  };
  const onScrubMove = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const s = scrub.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    if (!s.moved && Math.abs(dx) < 3) return;
    s.moved = true;
    const next = fix(s.v + Math.round(dx / 2) * step * (e.shiftKey ? 10 : 1));
    if (next !== value) onChange(next, false);
  };
  const onScrubUp = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const s = scrub.current;
    if (!s || s.id !== e.pointerId) return;
    scrub.current = null;
    scrubKeys.release();
    if (s.moved) {
      const dx = e.clientX - s.x;
      onChange(fix(s.v + Math.round(dx / 2) * step * (e.shiftKey ? 10 : 1)), true);
    } else inputRef.current?.select();
  };

  return (
    <div
      className={cx(controlBoxClass, "flex min-w-0 items-center", disabled && "opacity-50", className)}
      title={hideLabel ? undefined : label}
    >
      {!hideLabel && (
        <span
          aria-hidden
          className="flex h-full shrink-0 cursor-ew-resize touch-none select-none items-center pl-2 pr-1 text-[11px] font-medium text-ink/45"
          onPointerDown={onScrubDown}
          onPointerMove={onScrubMove}
          onPointerUp={onScrubUp}
          onPointerCancel={onScrubUp}
        >
          {Icon ? <Icon className="size-3.5" /> : label}
        </span>
      )}
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        aria-label={label}
        disabled={disabled}
        value={draft ?? fmt(value)}
        data-commits=""
        data-draft={draft === null ? undefined : ""}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => {
          if (discard.current) setDraft(null);
          else commit();
          discard.current = false;
          keys.release();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            leaveField(e.currentTarget);
            return;
          }
          if (e.key === "Escape") {
            // Without a draft, a surrounding popover closes with the same key press.
            if (draft !== null) {
              e.preventDefault();
              e.stopPropagation();
            }
            discard.current = true;
            leaveField(e.currentTarget);
            return;
          }
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          const base = draft !== null && Number.isFinite(parseFloat(draft)) ? parseFloat(draft) : value;
          setDraft(null);
          const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
          const delta = (e.key === "ArrowUp" ? 1 : -1) * step * mult;
          keys.step(e, clamp(Number((base + delta).toFixed(stepDecimals(step * mult))), min, max));
        }}
        onKeyUp={keys.release}
        className={cx(
          "h-full w-full min-w-0 bg-transparent text-right tabular-nums outline-none",
          unit ? "pl-1 pr-0.5" : "px-2",
          hideLabel && !unit && "text-left",
        )}
      />
      {unit && <span className="shrink-0 select-none pr-2 text-[11px] text-ink/45">{unit}</span>}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */

function FieldLabel({ id, children, hidden }: { id: string; children: ReactNode; hidden?: boolean }) {
  return (
    <span id={id} className={cx(fieldLabelClass, "mb-1 block", hidden && "sr-only")}>
      {children}
    </span>
  );
}

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  hideLabel,
  disabled,
  className,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  hideLabel?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cx("min-w-0", className)}>
      <FieldLabel id={`${id}-l`} hidden={hideLabel}>
        {label}
      </FieldLabel>
      <div className={cx(controlBoxClass, "relative", disabled && "opacity-50")}>
        <select
          aria-labelledby={`${id}-l`}
          value={value}
          disabled={disabled}
          onChange={(e) => {
            onChange(e.currentTarget.value as T);
            // A focused select swallows the editor's shortcuts, and letters would pick another option.
            e.currentTarget.blur();
          }}
          onKeyDown={(e) => { if (e.key === "Escape") e.currentTarget.blur(); }}
          className="h-full w-full cursor-pointer appearance-none truncate rounded-md bg-transparent pl-2 pr-7 text-xs outline-none"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-ink/45" />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */

/** Radio group of buttons. Options with an `icon` render icon-only (label becomes the tooltip). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  hideLabel,
  disabled,
  className,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: IconComponent }[];
  onChange: (v: T) => void;
  hideLabel?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = options.findIndex((o) => o.value === value);
  const move = (i: number) => {
    const n = options.length;
    const next = ((i % n) + n) % n;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div className={cx("min-w-0", className)}>
      <FieldLabel id={`${id}-l`} hidden={hideLabel}>
        {label}
      </FieldLabel>
      <div
        role="radiogroup"
        aria-labelledby={`${id}-l`}
        aria-disabled={disabled || undefined}
        className={cx("flex h-7 gap-0.5 rounded-md bg-neutral-100 p-0.5", disabled && "pointer-events-none opacity-50")}
      >
        {options.map((o, i) => {
          const on = i === current;
          const Icon = o.icon;
          return (
            <button
              key={o.value}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={Icon ? o.label : undefined}
              title={Icon ? o.label : undefined}
              tabIndex={on || (current < 0 && i === 0) ? 0 : -1}
              onClick={() => onChange(o.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                  e.preventDefault();
                  move(i + 1);
                } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                  e.preventDefault();
                  move(i - 1);
                }
              }}
              className={cx(
                "flex min-w-0 flex-1 items-center justify-center gap-1 truncate rounded-[5px] px-2 text-xs font-medium transition-colors",
                focusRingClass,
                on ? "bg-white text-jade-700 shadow-sm ring-1 ring-neutral-200" : "text-ink/60 hover:text-ink",
              )}
            >
              {Icon ? <Icon className="size-3.5 shrink-0" /> : o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */

export function Toggle({
  label,
  checked,
  onChange,
  disabled,
  className,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "group flex h-7 w-full items-center justify-between gap-2 rounded-md text-left text-xs text-ink disabled:opacity-50",
        focusRingClass,
        className,
      )}
    >
      <span className="truncate">{label}</span>
      <span
        aria-hidden
        className={cx(
          "relative inline-flex h-4 w-7 shrink-0 rounded-full transition-colors",
          checked ? "bg-jade-600" : "bg-neutral-300 group-hover:bg-neutral-400",
        )}
      >
        <span
          className={cx(
            "absolute top-0.5 size-3 rounded-full bg-white shadow-sm transition-transform",
            checked ? "translate-x-3.5" : "translate-x-0.5",
          )}
        />
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------------------------------ */

export function IconButton({
  label,
  icon: Icon,
  onClick,
  active,
  disabled,
  shortcut,
  size = "md",
  className,
  children,
  ...rest
}: Omit<ComponentPropsWithRef<"button">, "onClick" | "children"> & {
  label: string;
  icon: IconComponent;
  onClick?: (e: ReactMouseEvent<HTMLButtonElement>) => void;
  /** Pressed/selected state (tool rail, toggles). Sets `aria-pressed`. */
  active?: boolean;
  disabled?: boolean;
  shortcut?: string;
  /** sm = 24 px, md = 28 px, lg = 32 px */
  size?: "sm" | "md" | "lg";
  /** Optional trailing text (e.g. "100%"); the button grows to fit. */
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "inline-flex shrink-0 items-center justify-center gap-1 rounded-md transition-colors disabled:pointer-events-none disabled:opacity-35",
        focusRingClass,
        size === "sm" ? "h-6 min-w-6 text-[11px]" : size === "lg" ? "h-8 min-w-8 text-xs" : "h-7 min-w-7 text-xs",
        children ? "px-1.5" : undefined,
        active ? "bg-jade-50 text-jade-700 ring-1 ring-jade-600/25" : "text-ink/70 hover:bg-neutral-100 hover:text-ink",
        className,
      )}
      {...rest}
    >
      <Icon className={size === "sm" ? "size-3.5" : "size-4"} />
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------------------------------ */

type TriggerProps = {
  onClick?: (e: ReactMouseEvent<HTMLElement>) => void;
  "aria-expanded"?: boolean;
  "aria-haspopup"?: "dialog";
};

/**
 * Floating panel anchored to `trigger` (an element whose onClick toggles it; portaled to body,
 * flips above when there is no room below). Closes on outside press and Esc (focus returns to the
 * trigger). `children` may be a function receiving `close`.
 */
export function Popover({
  trigger,
  children,
  align = "start",
  label,
  open: openProp,
  onOpenChange,
  className,
}: {
  trigger: ReactElement;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: "start" | "center" | "end";
  /** Accessible name of the dialog. */
  label?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const anchorRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties>({ position: "fixed", left: -9999, top: -9999 });

  const controlled = openProp !== undefined;
  const onOpenChangeRef = useRef(onOpenChange);
  useLayoutEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  });
  const setOpen = useCallback(
    (v: boolean) => {
      if (!controlled) setOpenState(v);
      onOpenChangeRef.current?.(v);
    },
    [controlled],
  );
  const close = useCallback(() => setOpen(false), [setOpen]);

  const place = useCallback(() => {
    const a = anchorRef.current?.getBoundingClientRect();
    const p = panelRef.current;
    if (!a || !p) return;
    const pw = p.offsetWidth, ph = p.offsetHeight, gap = 6, m = 8;
    const vw = window.innerWidth, vh = window.innerHeight;
    let left = align === "start" ? a.left : align === "end" ? a.right - pw : a.left + a.width / 2 - pw / 2;
    left = clamp(left, m, Math.max(m, vw - pw - m));
    let top = a.bottom + gap;
    if (top + ph > vh - m && a.top - gap - ph >= m) top = a.top - gap - ph;
    top = clamp(top, m, Math.max(m, vh - ph - m));
    setPos({ position: "fixed", left, top, maxHeight: vh - 2 * m });
  }, [align]);

  useLayoutEffect(() => {
    if (open) panelRef.current?.focus({ preventScroll: true });
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const ro = new ResizeObserver(place);
    if (panelRef.current) ro.observe(panelRef.current);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || anchorRef.current?.contains(t)) return;
      // Closing unmounts the fields: apply what was typed first.
      if (panelRef.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      close();
      if (t instanceof HTMLCanvasElement) {
        // This press only closes the panel; preventDefault also suppresses its mouse events.
        e.preventDefault();
        e.stopPropagation();
      }
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [open, place, close]);

  const focusTrigger = () => anchorRef.current?.querySelector<HTMLElement>("button, [tabindex], input, a")?.focus();

  const triggerProps = isValidElement<TriggerProps>(trigger) ? trigger.props : undefined;
  const triggerEl = isValidElement<TriggerProps>(trigger) ? (
    cloneElement(trigger, {
      "aria-expanded": open,
      "aria-haspopup": "dialog",
      onClick: (e: ReactMouseEvent<HTMLElement>) => {
        triggerProps?.onClick?.(e);
        if (!e.defaultPrevented) setOpen(!open);
      },
    })
  ) : (
    <button type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
      {trigger}
    </button>
  );

  return (
    <>
      <span ref={anchorRef} className="inline-flex min-w-0">
        {triggerEl}
      </span>
      {open &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={label}
            tabIndex={-1}
            style={pos}
            onKeyDown={(e) => {
              // Keep editor shortcuts (Delete, arrows, Esc) from firing inside the panel, except undo and redo.
              if (!((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key))) e.stopPropagation();
              if (e.key === "Escape") {
                e.preventDefault();
                close();
                focusTrigger();
              }
            }}
            className={cx(
              "z-50 overflow-auto rounded-lg border border-neutral-200 bg-white p-2 text-ink shadow-xl shadow-black/10 outline-none",
              className,
            )}
          >
            {typeof children === "function" ? children(close) : children}
          </div>,
          document.body,
        )}
    </>
  );
}
