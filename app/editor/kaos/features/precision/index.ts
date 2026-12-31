import type { EditorFeature } from "../../engine/feature";
import { PrecisionPanel } from "./PrecisionPanel";

export const precisionFeature: EditorFeature = {
  id: "precision",
  sections: [
    { id: "precision", title: "Penempatan", order: 40, appliesTo: (objects) => objects.length > 0, Component: PrecisionPanel },
  ],
};
