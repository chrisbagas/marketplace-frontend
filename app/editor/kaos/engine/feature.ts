import type { ComponentType } from "react";
import type { FabricObject } from "fabric";
import type { DesignEditor } from "./editor";
import type { LayerInfo, Side } from "./types";

export interface ToolContext { editor: DesignEditor; setCursor(css: string): void }

export interface ToolDef {
  id: string; label: string; icon: ComponentType<{ className?: string }>;
  /** One plain-language line about what the tool does (tooltip, options bar, shortcut sheet). */
  hint?: string;
  /** Single key without modifiers, e.g. "T". */
  shortcut?: string;
  /** Position in the tool rail. */
  order: number;
  /**
   * Tools sharing a group occupy one slot in the rail with a flyout, like Photoshop. Pressing a
   * shortcut shared by several tools of a group cycles through them.
   */
  group?: string;
  /** Hides the selected layer's transform handles while the tool is active. */
  hideHandles?: boolean;
  /** Return a cleanup; only one tool is active at a time. */
  activate(ctx: ToolContext): void | (() => void);
  /** Shown in the tool options bar above the canvas. */
  Options?: ComponentType<{ editor: DesignEditor }>;
}

/** Right "Properti" panel section, shown for matching selections. */
export interface PanelSection {
  id: string; title: string; order: number;
  /** `[]` = nothing selected (document). */
  appliesTo(objects: FabricObject[], editor: DesignEditor): boolean;
  Component: ComponentType<{ editor: DesignEditor; objects: FabricObject[] }>;
}

/** Left flyout tab (Unggah, Teks, Elemen, Bentuk, Latar…). */
export interface LibraryPanel {
  id: string; label: string; icon: ComponentType<{ className?: string }>; order: number;
  Component: ComponentType<{ editor: DesignEditor; close(): void }>;
}

export interface Shortcut {
  /** "mod+d", "shift+arrowleft", "delete", "?" (mod = Ctrl/⌘). */
  keys: string;
  label: string;
  /** Return false = not handled (the event keeps its default behaviour). */
  run(editor: DesignEditor, e: KeyboardEvent): boolean | void;
  /** Default false: ignored while editing text or typing in inputs. */
  whileTyping?: boolean;
}

/** Layer context-menu entry. */
export interface LayerAction {
  id: string; label: string; order: number;
  appliesTo(obj: FabricObject): boolean;
  run(editor: DesignEditor, obj: FabricObject): void;
}

export interface EditorFeature {
  id: string;
  tools?: ToolDef[]; sections?: PanelSection[]; libraries?: LibraryPanel[];
  shortcuts?: Shortcut[]; layerActions?: LayerAction[]; customProperties?: string[];
  /** Inline control in each layer row, after the layer thumbnail (e.g. the mask thumbnail). */
  LayerBadge?: ComponentType<{ editor: DesignEditor; layer: LayerInfo }>;
  /** Buttons in the layers panel's bottom bar (add mask, new layer…). */
  LayerFooter?: ComponentType<{ editor: DesignEditor }>;
  /** Event hooks (snapping, mask sync…); return a cleanup. */
  install?(editor: DesignEditor): void | (() => void);
  /**
   * Awaited before an export renders a side (mockup, sheet, print file — current or offscreen
   * side), before its layers are enlivened. `json` = that side's serialized layers. Use it to
   * load fonts or other resources the layers need.
   */
  beforeExport?(editor: DesignEditor, json: Record<string, unknown>[], side: Side): void | Promise<void>;
}
