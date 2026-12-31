"use client";

import { useState, type CSSProperties } from "react";
import type { FabricObject } from "fabric";
import { DEFAULT_FONT_KEY, FONTS, FONT_CATEGORIES, fontByKey } from "../../assets/fonts";
import type { DesignEditor } from "../../engine/editor";
import { ColorPicker } from "../../ui/kit/ColorPicker";
import { NumberField, Segmented, Select, Toggle, controlBoxClass, cx, fieldLabelClass } from "../../ui/kit/controls";
import { Plus, TextAlignCenter, TextAlignEnd, TextAlignJustify, TextAlignStart, TextCursorInput } from "../../ui/kit/icons";
import { KKText, TEXT_COLOR, TEXT_PRESETS, addText, editText, setTextAlign, setTextFace } from "./model";

const FONT_OPTIONS = FONTS.map((font) => ({ value: font.key, label: font.label }));
const ALIGNMENTS = [
  { value: "left", label: "Rata kiri", icon: TextAlignStart },
  { value: "center", label: "Rata tengah", icon: TextAlignCenter },
  { value: "right", label: "Rata kanan", icon: TextAlignEnd },
  { value: "justify", label: "Rata kiri dan kanan", icon: TextAlignJustify },
];
const ACTION_CLASS = "flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-neutral-200 bg-white px-2.5 text-xs font-medium text-ink/80 hover:border-jade-600/40 hover:bg-jade-50 hover:text-jade-700 focus-visible:outline-2 focus-visible:outline-jade-600";

export function TextOptions({ editor }: { editor: DesignEditor }) {
  return (
    <>
      <button type="button" className={cx(ACTION_CLASS, "h-7 min-h-0 shrink-0")} onClick={() => addText(editor)}>
        <Plus className="size-4" aria-hidden /> Tambah teks
      </button>
      <span className="truncate text-[11px] text-ink/55">
        Klik kaos untuk menulis<span className="hidden md:inline"> · seret untuk membuat kotak teks · klik teks lama untuk mengeditnya · Esc untuk selesai</span>
      </span>
    </>
  );
}

export function TextLibrary({ editor, close }: { editor: DesignEditor; close(): void }) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const matches = search ? FONTS.filter((font) => font.label.toLowerCase().includes(search)) : FONTS;

  return (
    <div className="space-y-4 p-3">
      <div className="space-y-1.5" aria-label="Preset teks">
        {TEXT_PRESETS.map((preset, i) => (
          <button
            key={preset.label}
            type="button"
            aria-label={`Tambah ${preset.label.toLowerCase()}`}
            className={cx(ACTION_CLASS, "w-full justify-start py-1.5 leading-tight")}
            style={{ fontFamily: preset.font.family, fontWeight: preset.weight, fontSize: [27, 20, 15][i] }}
            onClick={() => { close(); addText(editor, preset); }}
          >
            {preset.label}
          </button>
        ))}
      </div>
      <label className="block space-y-1">
        <span className={fieldLabelClass}>Cari font</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder="Nama font"
          className={cx(controlBoxClass, "block w-full px-2")}
        />
      </label>
      {matches.length === 0 && <p className="text-xs text-ink/60">Font tidak ditemukan.</p>}
      {FONT_CATEGORIES.map((category) => {
        const fonts = matches.filter((font) => font.category === category.id);
        if (!fonts.length) return null;
        return (
          <div key={category.id}>
            <h3 className={cx(fieldLabelClass, "mb-1 uppercase tracking-wide")}>{category.label}</h3>
            <ul className="space-y-0.5">
              {fonts.map((font) => (
                <li key={font.key}>
                  <button
                    type="button"
                    aria-label={`Tambah teks dengan font ${font.label}`}
                    className="group flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-jade-50 hover:text-jade-700 focus-visible:outline-2 focus-visible:outline-jade-600"
                    style={{ "--text-preview-font": font.family } as CSSProperties}
                    onClick={() => {
                      close();
                      addText(editor, { label: "Teks baru", font, size: 36, weight: 400 });
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">{font.label}</span>
                    <span
                      aria-hidden
                      className="text-xs text-ink/60 group-hover:[font-family:var(--text-preview-font)] group-focus-visible:[font-family:var(--text-preview-font)]"
                    >
                      Aa
                    </span>
                    <Plus className="size-3.5 shrink-0 text-ink/50" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

export function Typography({ editor, objects }: { editor: DesignEditor; objects: FabricObject[] }) {
  const [text] = objects;
  if (!(text instanceof KKText)) return null;
  if (editor.isLocked(text)) {
    return <p className="text-xs text-ink/60">Buka kunci lapisan untuk mengubah teks.</p>;
  }
  const font = fontByKey(text.kkFont ?? DEFAULT_FONT_KEY);
  const weight = Number(text.fontWeight) || 400;
  const italic = text.fontStyle === "italic";

  return (
    <div key={editor.idOf(text)} className="space-y-2.5">
      <button type="button" className={cx(ACTION_CLASS, "w-full")} onClick={() => editText(editor, text)}>
        <TextCursorInput className="size-4" aria-hidden /> Edit teks di kanvas
      </button>
      <Select label="Font" value={font?.key ?? DEFAULT_FONT_KEY} options={FONT_OPTIONS} onChange={(key) => {
        const next = fontByKey(key);
        if (next) setTextFace(editor, text, next, weight, italic);
      }} />
      {font && (
        <Select
          label="Ketebalan"
          value={String(weight)}
          options={font.weights.map((value) => ({ value: String(value), label: String(value) }))}
          disabled={font.weights.length < 2}
          onChange={(value) => setTextFace(editor, text, font, Number(value), italic)}
        />
      )}
      {font?.italic && (
        <Toggle label="Miring" checked={italic} onChange={(value) => setTextFace(editor, text, font, weight, value)} />
      )}
      <NumberField
        label="Ukuran font" value={text.fontSize} min={4} max={640} unit="px"
        onChange={(fontSize, commit) => editor.update(text, { fontSize }, { commit })}
      />
      <NumberField
        label="Jarak huruf" value={text.charSpacing / 10} min={-20} max={100} step={0.5} unit="%"
        onChange={(value, commit) => editor.update(text, { charSpacing: value * 10 }, { commit })}
      />
      <NumberField
        label="Tinggi baris" value={text.lineHeight} min={0.5} max={4} step={0.05}
        onChange={(lineHeight, commit) => editor.update(text, { lineHeight }, { commit })}
      />
      <ColorPicker
        label="Warna teks" value={typeof text.fill === "string" ? text.fill : TEXT_COLOR}
        onChange={(fill, commit) => { if (typeof fill === "string") editor.update(text, { fill }, { commit }); }}
      />
      <Segmented
        label="Perataan teks" value={text.textAlign} options={ALIGNMENTS}
        onChange={(textAlign) => setTextAlign(editor, text, textAlign)}
      />
    </div>
  );
}
