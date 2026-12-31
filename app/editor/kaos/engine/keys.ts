import type { Shortcut, ToolDef } from "./feature";
import type { DesignEditor } from "./editor";
import { recentTool, toolSlots, trackRecentTools } from "./toolSlots";

// Punctuation and digits by physical key, so "mod+shift+]" works although Shift turns "]" into "}".
const CODE_KEYS: Record<string, string> = {
  BracketLeft: "[", BracketRight: "]", Equal: "=", Minus: "-", Slash: "/", Backslash: "\\",
  Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Backquote: "`",
  Digit0: "0", Digit1: "1", Digit2: "2", Digit3: "3", Digit4: "4", Digit5: "5", Digit6: "6", Digit7: "7", Digit8: "8", Digit9: "9",
  NumpadAdd: "=", NumpadSubtract: "-", Numpad0: "0",
};

const canonical = (mod: boolean, shift: boolean, alt: boolean, key: string) =>
  `${mod ? "mod+" : ""}${alt ? "alt+" : ""}${shift ? "shift+" : ""}${key}`;

/** "mod+shift+]" → canonical form (modifiers in a fixed order). */
export function normalizeKeys(keys: string) {
  const parts = keys.toLowerCase().split("+");
  // "mod++" splits into ["mod", "", ""]: the key itself is "+".
  const key = parts.at(-1) === "" ? "+" : parts.at(-1)!;
  const mods = new Set(parts.slice(0, -1));
  return canonical(mods.has("mod") || mods.has("ctrl") || mods.has("meta"), mods.has("shift"), mods.has("alt"), key);
}

const HISTORY_KEYS = new Set(["mod+z", "mod+y", "mod+shift+z"]);
/** Our own value fields have nothing to undo themselves until something is typed. */
const isIdleField = (target: EventTarget | null) =>
  target instanceof HTMLElement && "commits" in target.dataset && !("draft" in target.dataset);

/** Canonical candidates for a keyboard event: by physical key, and by produced character. */
function eventCombos(e: KeyboardEvent) {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 && /[a-z]/i.test(e.key) ? e.key.toLowerCase() : CODE_KEYS[e.code] ?? e.key.toLowerCase();
  const combos = [canonical(mod, e.shiftKey, e.altKey, key)];
  // Symbols typed with Shift ("?", "+") match without the shift modifier too.
  if (e.key.length === 1 && e.key.toLowerCase() !== key) combos.push(canonical(mod, false, e.altKey, e.key.toLowerCase()));
  return combos;
}

export function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag !== "INPUT") return false;
  const type = (target as HTMLInputElement).type;
  return !["button", "checkbox", "radio", "range", "color", "file", "submit", "reset"].includes(type);
}

/**
 * Global keyboard handling: feature shortcuts, single-key tool shortcuts and space-drag
 * panning. Returns a cleanup.
 */
export function installKeys(editor: DesignEditor, shortcuts: Shortcut[], tools: ToolDef[]) {
  const table = shortcuts.map((s) => ({ s, combo: normalizeKeys(s.keys) }));
  const slots = toolSlots(tools);
  const untrack = trackRecentTools(editor);
  let endPan: (() => void) | null = null;
  /** Focus was moved with Tab, so Space presses the focused button. `:focus-visible` cannot tell: any key turns it on. */
  let tabbed = false;

  const onPointer = () => { tabbed = false; };
  const onDown = (e: KeyboardEvent) => {
    if (e.key === "Tab") tabbed = true;
    if (e.defaultPrevented || e.isComposing) return;
    const isTyping = isTypingTarget(e.target) || editor.isEditingText();
    if (e.code === "Space" && !isTyping && !e.ctrlKey && !e.metaKey) {
      if (tabbed && e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      if (!endPan && !e.repeat) endPan = editor.startPanning(true);
      return;
    }
    const combos = eventCombos(e);
    for (const { s, combo } of table) {
      if (!combos.includes(combo)) continue;
      if (isTyping && !s.whileTyping && !(HISTORY_KEYS.has(combo) && isIdleField(e.target))) continue;
      if (s.run(editor, e) === false) continue;
      e.preventDefault();
      return;
    }
    // Shift+letter works like the letter alone: Photoshop cycles a group's tools with either.
    if (isTyping || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const key = e.key.toLowerCase();
    const slot = slots.find((s) => s.some((t) => t.shortcut?.toLowerCase() === key));
    if (!slot) return;
    e.preventDefault();
    const current = slot.findIndex((t) => t.id === editor.tool);
    editor.setTool((current < 0 ? recentTool(editor, slot) : slot[(current + 1) % slot.length]).id);
  };
  const stopPan = () => {
    endPan?.();
    endPan = null;
  };
  const onUp = (e: KeyboardEvent) => {
    if (e.code === "Space") stopPan();
  };
  window.addEventListener("keydown", onDown);
  window.addEventListener("keyup", onUp);
  window.addEventListener("blur", stopPan);
  window.addEventListener("pointerdown", onPointer, true);
  return () => {
    stopPan();
    untrack();
    window.removeEventListener("keydown", onDown);
    window.removeEventListener("keyup", onUp);
    window.removeEventListener("blur", stopPan);
    window.removeEventListener("pointerdown", onPointer, true);
  };
}
