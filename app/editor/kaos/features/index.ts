import type { EditorFeature } from "../engine/feature";
import { coreFeature } from "./core";
import { drawFeature } from "./draw";
import { imageFeature } from "./image";
import { maskFeature } from "./mask";
import { precisionFeature } from "./precision";
import { selectFeature } from "./select";
import { textFeature } from "./text";

// Shortcuts are tried in this order: with a pixel selection, Delete and Ctrl+D act on it first.
export const FEATURES: EditorFeature[] = [selectFeature, coreFeature, textFeature, drawFeature, maskFeature, imageFeature, precisionFeature];
