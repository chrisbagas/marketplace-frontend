import {
  FabricImage, Textbox, cache, classRegistry, type FabricText, type SerializedTextProps, type TOptions, type TPointerEventInfo,
} from "fabric";
import { DEFAULT_FONT_KEY, ensureFont, fontByKey, nearestWeight, type FontDef } from "../../assets/fonts";
import { meta, type DesignEditor } from "../../engine/editor";
import { insideArea, keepInArea } from "../core/placement";

const defaultFont = fontByKey(DEFAULT_FONT_KEY)!;
export const TEXT_COLOR = "#fff6e3";
const DARK_TEXT_COLOR = "#1c1814";
const MIN_BOX_WIDTH = 24;

export interface TextPreset {
  label: string;
  font: FontDef;
  size: number;
  weight: number;
}

export const TEXT_PRESETS: TextPreset[] = [
  { label: "Judul", font: defaultFont, size: 46, weight: 400 },
  { label: "Subjudul", font: fontByKey("montserrat")!, size: 32, weight: 600 },
  { label: "Teks isi", font: fontByKey("inter")!, size: 22, weight: 400 },
];

function numericWeight(weight: unknown) {
  return weight === "bold" ? 700 : (Number(weight) || 400);
}

function loadTextFace(font: FontDef, weight: number, italic: boolean, text: string) {
  // The catalog loads Latin by default; copy may also need a different Unicode subset.
  const descriptor = `${italic ? "italic" : "normal"} ${weight} 32px ${font.family}`;
  const subset = text && typeof document !== "undefined" && !document.fonts.check(descriptor, text)
    ? document.fonts.load(descriptor, text)
    : undefined;
  return Promise.all([ensureFont(font.key, weight, italic), subset]).then(() => {
    // Fabric can cache fallback glyph widths while the browser is still loading the face.
    cache.clearFontCache(font.family);
  });
}

function settingsFor(json: { kkFont?: unknown; fontWeight?: unknown; fontStyle?: unknown; text?: unknown }) {
  const font = typeof json.kkFont === "string" ? fontByKey(json.kkFont) : undefined;
  if (!font) return undefined;
  return {
    font,
    weight: nearestWeight(font, numericWeight(json.fontWeight)),
    italic: font.italic && json.fontStyle === "italic",
    text: typeof json.text === "string" ? json.text : "",
  };
}

export class KKText extends Textbox {
  static override type = "KKText";
  declare kkFont?: string;
  /**
   * Point text (as in Photoshop): the box follows the longest line and wraps only at this width.
   * Unset = a text box whose width the user chose.
   */
  declare kkAutoWidth?: number;

  override initDimensions() {
    const max = this.kkAutoWidth;
    if (!this.initialized || !max) return super.initDimensions();
    this.width = max;
    super.initDimensions();
    this.width = Math.min(this.width, Math.max(this.calcTextWidth(), this.minWidth));
  }

  /** Setting a width (e.g. dragging a side handle) turns point text into a text box. */
  override set(key: string | Record<string, unknown>, value?: unknown) {
    if (this.initialized && (key === "width" || (typeof key === "object" && "width" in key))) this.kkAutoWidth = undefined;
    return super.set(key, value);
  }

  /**
   * As with Photoshop's Move tool, clicking selected text does not start typing; a double-click
   * does. Touch has no double-click event, so there a tap on selected text still does.
   */
  override mouseUpHandler(options: Parameters<Textbox["mouseUpHandler"]>[0]) {
    if (!this.isEditing && "button" in options.e) this.selected = false;
    super.mouseUpHandler(options);
  }

  override doubleClickHandler(options: TPointerEventInfo) {
    if (!this.isEditing && !this.group && !meta(this).kkLocked) this.enterEditing(options.e);
    super.doubleClickHandler(options);
  }

  // Fabric uses this for autosave restore, undo/redo, duplication and nested group children.
  static override async fromObject<T extends TOptions<SerializedTextProps>, S extends FabricText>(object: T): Promise<S> {
    const face = settingsFor(object);
    if (!face) return super.fromObject<T, S>(object);
    try {
      await loadTextFace(face.font, face.weight, face.italic, face.text);
    } catch {
      // A missing font must not prevent a saved design from opening in the editor.
    }
    return super.fromObject<T, S>({
      ...object,
      fontFamily: face.font.family,
      fontWeight: face.weight,
      fontStyle: face.italic ? "italic" : "normal",
    });
  }
}

classRegistry.setClass(KKText);

export async function loadExportFonts(objects: Record<string, unknown>[]) {
  const loads: Promise<void>[] = [];
  function visit(layers: Record<string, unknown>[]) {
    for (const layer of layers) {
      const face = settingsFor(layer);
      if (face) loads.push(loadTextFace(face.font, face.weight, face.italic, face.text));
      if (Array.isArray(layer.objects)) visit(layer.objects);
    }
  }
  visit(objects);
  // Unlike editor restore, a print export must not silently substitute another font.
  await Promise.all(loads);
}

async function refreshFace(editor: DesignEditor, text: KKText, font: FontDef, weight: number, italic: boolean) {
  const style = italic ? "italic" : "normal";
  const isCurrent = () => text.kkFont === font.key && text.fontWeight === weight && text.fontStyle === style;
  try {
    await loadTextFace(font, weight, italic, text.text);
  } catch {
    if (isCurrent() && text.canvas === editor.canvas) {
      editor.flash(`Font ${font.label} tidak dapat dimuat.`, "error");
    }
    return;
  }
  if (!isCurrent()) return;
  const inside = text.canvas === editor.canvas && insideArea(editor, text);
  text.initDimensions();
  text.setCoords();
  if (inside) keepInArea(editor, text);
  text.set("dirty", true);
  if (text.canvas === editor.canvas) editor.touch();
}

export function setTextFace(editor: DesignEditor, text: KKText, font: FontDef, weight: number, italic: boolean) {
  const chosenWeight = nearestWeight(font, weight);
  const useItalic = italic && font.italic;
  editor.update(text, {
    kkFont: font.key,
    fontFamily: font.family,
    fontWeight: chosenWeight,
    fontStyle: useItalic ? "italic" : "normal",
  }, { commit: true });
  void refreshFace(editor, text, font, chosenWeight, useItalic);
}

export function refreshTextSubset(editor: DesignEditor, text: KKText) {
  if (!text.text || typeof document === "undefined") return;
  const face = settingsFor(text);
  if (!face) return;
  const descriptor = `${face.italic ? "italic" : "normal"} ${face.weight} 32px ${face.font.family}`;
  if (!document.fonts.check(descriptor, text.text)) {
    void refreshFace(editor, text, face.font, face.weight, face.italic);
  }
}

/** Cream suits the stock black shirt; over an own photo, pick whichever contrasts with it. */
function defaultColor(editor: DesignEditor) {
  const photo = editor.getBackground() && editor.canvas.backgroundImage;
  if (!(photo instanceof FabricImage)) return TEXT_COLOR;
  const size = 8;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const { x, y, w, h } = editor.area;
  ctx.scale(size / w, size / h);
  ctx.translate(-x, -y);
  photo.render(ctx);
  const { data } = ctx.getImageData(0, 0, size, size);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  return sum / (size * size) > 140 ? DARK_TEXT_COLOR : TEXT_COLOR;
}

/** Text layers are named after their content until the user renames them. */
export const textLayerName = (text: string) => text.trim().replace(/\s+/g, " ").slice(0, 40);

/** Where the text tool was used: a clicked point, or the top left of a dragged box of `width`. */
export interface TextPlace { x: number; y: number; width?: number }

/** Texts whose first typing session is still running and which are in no history step yet. */
export const newTexts = new WeakSet<KKText>();

/**
 * Adds a text on top of all layers, within the print area, and starts typing. It becomes one
 * history step when editing ends (see `install`), or none when it is left empty or untouched.
 */
export function addText(editor: DesignEditor, preset: TextPreset = TEXT_PRESETS[0], place?: TextPlace) {
  const { font, label, size, weight } = preset;
  const { area } = editor;
  const fontSize = Math.max(10, Math.round(size * Math.min(1, area.w / 240)));
  const width = place?.width && Math.min(area.w, Math.max(MIN_BOX_WIDTH, place.width));
  const text = new KKText(label, {
    width: width ?? area.w,
    fontFamily: font.family,
    fontWeight: weight,
    fontSize,
    fill: defaultColor(editor),
    textAlign: place ? "left" : "center",
    originX: place ? "left" : "center",
    originY: place ? "top" : "center",
    ...(place && { left: place.x, top: width ? place.y : place.y - fontSize / 2 }),
  });
  text.kkFont = font.key;
  if (!width) {
    text.kkAutoWidth = area.w;
    text.initDimensions();
    text.setCoords();
  } else if (text.width > width) {
    // The placeholder's longest word is wider than the dragged box: make it fit.
    text.set("fontSize", Math.max(6, Math.floor(fontSize * width / text.width)));
    text.set("width", width);
  }
  editor.setTool("select");
  if (place) keepInArea(editor, text);
  editor.add(text, { name: textLayerName(label), kind: "text", center: !place, top: true, commit: false });
  newTexts.add(text);
  editText(editor, text);
  void refreshFace(editor, text, font, weight, false);
}

/** Starts typing in `text`: everything selected, or the caret at the clicked position. */
export function editText(editor: DesignEditor, text: KKText, at?: PointerEvent) {
  if (editor.isLocked(text)) return;
  editor.setTool("select");
  editor.select([editor.idOf(text)]);
  text.enterEditing();
  if (at) text.setCursorByClick(at);
  else text.selectAll();
  text.hiddenTextarea?.focus();
  editor.canvas.requestRenderAll();
}

/** Changes the alignment without moving the box; point text then grows from the aligned side. */
export function setTextAlign(editor: DesignEditor, text: KKText, textAlign: string) {
  const originX = textAlign === "justify" ? "left" : textAlign as "left" | "center" | "right";
  const { x, y } = text.getPointByOrigin(originX, text.originY);
  editor.update(text, { textAlign, originX, left: x, top: y }, { commit: true });
}
