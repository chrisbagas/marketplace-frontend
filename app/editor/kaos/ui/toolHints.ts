import type { ToolDef } from "../engine/feature";

/** One-line descriptions for tools that do not bring their own `hint`. */
const HINTS: Record<string, string> = {
  select: "Pilih, pindahkan, dan ubah ukuran lapisan",
  "marquee-rect": "Seret untuk menyeleksi area kotak",
  "marquee-ellipse": "Seret untuk menyeleksi area bulat",
  lasso: "Gambar garis bebas mengelilingi area yang diseleksi",
  "lasso-poly": "Klik titik demi titik untuk menyeleksi area bersudut",
  wand: "Klik untuk menyeleksi area dengan warna serupa",
  brush: "Lukis di lapisan, atau di maskernya",
  eraser: "Hapus sebagian lapisan dengan menggosok",
  bucket: "Isi seleksi atau area dengan warna",
  eyedropper: "Ambil warna dari kanvas",
  text: "Klik kaos untuk menulis, seret untuk membuat kotak teks",
  hand: "Geser tampilan kanvas",
};

export const toolHint = (tool: ToolDef) => tool.hint ?? HINTS[tool.id] ?? "";

/** Tooltip: "Kuas (B)" and the description on the next line. */
export function toolTitle(tool: ToolDef) {
  const hint = toolHint(tool);
  return `${tool.label}${tool.shortcut ? ` (${tool.shortcut})` : ""}${hint && `\n${hint}`}`;
}
