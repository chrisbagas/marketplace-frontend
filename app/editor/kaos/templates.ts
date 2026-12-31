import type { Area, Side } from "./engine/types";

export type { Area, Side };
export type Template = { src: string; area: Area; printCm: { w: number; h: number } };

// Coordinates follow the 640 × 800 crops. Sides are the wearer's.
export const stockTemplates: Record<Side, Template> = {
  front: { src: "/models/oversized/front-hitam.webp", area: { x: 198, y: 188, w: 252, h: 336 }, printCm: { w: 30, h: 40 } },
  back: { src: "/models/oversized/back-hitam.webp", area: { x: 184, y: 158, w: 272, h: 362 }, printCm: { w: 30, h: 40 } },
  left: { src: "/models/oversized/left-hitam.webp", area: { x: 293, y: 220, w: 72, h: 117 }, printCm: { w: 8, h: 13 } },
  right: { src: "/models/oversized/right-hitam.webp", area: { x: 285, y: 220, w: 72, h: 117 }, printCm: { w: 8, h: 13 } },
};

export const SIDES: { id: Side; label: string }[] = [
  { id: "front", label: "Depan" }, { id: "back", label: "Belakang" },
  { id: "left", label: "Lengan kiri" }, { id: "right", label: "Lengan kanan" },
];

export const sideLabel = (side: Side) => SIDES.find((s) => s.id === side)!.label;
