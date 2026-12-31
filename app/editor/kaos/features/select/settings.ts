import { useSyncExternalStore } from "react";
import type { RegionOp } from "./api";

interface SelectSettings {
  op: RegionOp;
  /** Scene px. */
  feather: number;
  tolerance: number;
  contiguous: boolean;
  allLayers: boolean;
}

/** Tool options, shared by the selection tools like in Photoshop. */
let settings: SelectSettings = { op: "replace", feather: 0, tolerance: 32, contiguous: true, allLayers: false };
const listeners = new Set<() => void>();

export const getSettings = () => settings;

export function setSettings(patch: Partial<SelectSettings>) {
  settings = { ...settings, ...patch };
  for (const fn of listeners) fn();
}

export function onSettings(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export const useSettings = () => useSyncExternalStore(onSettings, getSettings, getSettings);
