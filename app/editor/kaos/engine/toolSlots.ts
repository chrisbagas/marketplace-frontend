import type { DesignEditor } from "./editor";
import type { ToolDef } from "./feature";

const recent = new WeakMap<DesignEditor, Map<string, string>>();
const slotKey = (tool: ToolDef) => tool.group ?? tool.id;

/** Remembers the last used tool of each group. Returns a cleanup. */
export function trackRecentTools(editor: DesignEditor) {
  const used = new Map<string, string>();
  recent.set(editor, used);
  return editor.on("tool", () => {
    const tool = editor.tools.find((t) => t.id === editor.tool);
    if (tool) used.set(slotKey(tool), tool.id);
  });
}

/** Tools per rail slot, in rail order: grouped tools share one slot. */
export function toolSlots(tools: ToolDef[]) {
  return [...Map.groupBy(tools, slotKey).values()];
}

/** The tool a slot shows and selects: the last used one, or the first. */
export function recentTool(editor: DesignEditor, slot: ToolDef[]) {
  const id = recent.get(editor)?.get(slotKey(slot[0]));
  return slot.find((t) => t.id === id) ?? slot[0];
}
