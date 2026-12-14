export type Side = "front" | "back" | "left" | "right";
export type Area = { x: number; y: number; w: number; h: number };
export type Template = { src: string; area: Area };

const WIDTH = 640;
const HEIGHT = 800;
// Coordinates follow the 640 × 800 crops. Sides are the wearer's.
export const stockTemplates: Record<Side, Template> = {
  front: { src: "/models/oversized/front-hitam.webp", area: { x: 198, y: 188, w: 252, h: 336 } },
  back: { src: "/models/oversized/back-hitam.webp", area: { x: 184, y: 158, w: 272, h: 362 } },
  left: { src: "/models/oversized/left-hitam.webp", area: { x: 293, y: 220, w: 72, h: 117 } },
  right: { src: "/models/oversized/right-hitam.webp", area: { x: 285, y: 220, w: 72, h: 117 } },
};

/** Center the entire decoded image on the canvas without cropping or stretching. */
export function fitCustom(width: number, height: number): Area {
  const scale = Math.min(WIDTH / width, HEIGHT / height);
  const w = width * scale;
  const h = height * scale;
  return { x: (WIDTH - w) / 2, y: (HEIGHT - h) / 2, w, h };
}
