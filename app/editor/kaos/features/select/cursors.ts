import type { RegionOp } from "./api";

const CROSS = "M11 3v6M11 13v6M3 11h6M13 11h6";
const SIGNS: Record<RegionOp, string> = {
  replace: "",
  add: "M20 24h8M24 20v8",
  subtract: "M20 24h8",
  intersect: "M21 21l6 6M27 21l-6 6",
};

function cursor(shapes: string, x: number, y: number, fallback: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" fill="none">${shapes}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${x} ${y}, ${fallback}`;
}

const outlined = (d: string) =>
  `<path d="${d}" stroke="#fff" stroke-width="3.5" stroke-linecap="square"/><path d="${d}" stroke="#000" stroke-width="1.5"/>`;

/** Crosshair with Photoshop's + / − / × mark for the way the next selection combines. */
export const opCursor = Object.fromEntries(
  Object.entries(SIGNS).map(([op, sign]) => [op, cursor(outlined(CROSS + sign), 11, 11, "crosshair")]),
) as Record<RegionOp, string>;

/** Arrow with a dashed box: dragging moves the selection. */
export const moveCursor = cursor(
  '<path d="M4 3v15l4-4 3 6 2.5-1.2-3-6H16z" fill="#fff" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/>'
  + '<path d="M17 19h11v9H17z" fill="#fff" stroke="#000" stroke-width="1.2" stroke-dasharray="2 2"/>',
  4, 3, "move",
);

/** The polygon will close here. */
export const closeCursor = cursor(
  `${outlined(CROSS)}<circle cx="24" cy="24" r="4" stroke="#fff" stroke-width="3.5"/><circle cx="24" cy="24" r="4" stroke="#000" stroke-width="1.5"/>`,
  11, 11, "crosshair",
);
