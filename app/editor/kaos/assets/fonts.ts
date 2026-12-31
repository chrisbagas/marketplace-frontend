// Curated Google fonts for the text tool, self-hosted through next/font. `preload: false` keeps
// them out of the initial page load: a face is downloaded the first time `ensureFont` (or the
// browser rendering it) asks for it. Keys are stable — they are saved in designs as `kkFont`.
import {
  Abril_Fatface,
  Anton,
  Archivo_Black,
  Bangers,
  Barlow_Condensed,
  Bebas_Neue,
  Black_Ops_One,
  Bungee,
  Caveat,
  DM_Serif_Display,
  Dancing_Script,
  Inter,
  Lobster,
  Montserrat,
  Oswald,
  Pacifico,
  Permanent_Marker,
  Playfair_Display,
  Poppins,
  Press_Start_2P,
  Righteous,
  Russo_One,
  Shrikhand,
  Space_Mono,
} from "next/font/google";

export interface FontDef {
  key: string;
  label: string;
  /** CSS font-family stack usable as Fabric `fontFamily` (next/font's hashed family + fallback). */
  family: string;
  category: "sans" | "serif" | "display" | "script" | "mono";
  weights: number[];
  italic: boolean;
}

// next/font requires each loader call at module scope with literal options.
const bebasNeue = Bebas_Neue({ weight: "400", subsets: ["latin"], display: "swap", preload: false });
const anton = Anton({ weight: "400", subsets: ["latin"], display: "swap", preload: false });
const archivoBlack = Archivo_Black({ weight: "400", subsets: ["latin"], display: "swap", preload: false });
const bungee = Bungee({ weight: "400", subsets: ["latin"], display: "swap", preload: false });
const oswald = Oswald({ subsets: ["latin"], display: "swap", preload: false });
const russoOne = Russo_One({ weight: "400", subsets: ["latin"], display: "swap", preload: false });
const blackOpsOne = Black_Ops_One({ weight: "400", subsets: ["latin"], display: "swap", preload: false });
const bangers = Bangers({ weight: "400", subsets: ["latin"], display: "swap", preload: false });
const righteous = Righteous({ weight: "400", subsets: ["latin"], display: "swap", preload: false });
const inter = Inter({ subsets: ["latin"], style: ["normal", "italic"], display: "swap", preload: false });
const poppins = Poppins({
  weight: ["300", "400", "500", "600", "700", "800", "900"],
  style: ["normal", "italic"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
});
const montserrat = Montserrat({ subsets: ["latin"], style: ["normal", "italic"], display: "swap", preload: false });
const barlowCondensed = Barlow_Condensed({
  weight: ["400", "500", "600", "700", "800", "900"],
  style: ["normal", "italic"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
});
const playfairDisplay = Playfair_Display({ subsets: ["latin"], style: ["normal", "italic"], display: "swap", preload: false });
const dmSerifDisplay = DM_Serif_Display({
  weight: "400",
  style: ["normal", "italic"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
});
const abrilFatface = Abril_Fatface({ weight: "400", subsets: ["latin"], display: "swap", preload: false });
const pacifico = Pacifico({ weight: "400", subsets: ["latin"], display: "swap", preload: false });
const lobster = Lobster({ weight: "400", subsets: ["latin"], display: "swap", preload: false });
const dancingScript = Dancing_Script({ subsets: ["latin"], display: "swap", preload: false });
const permanentMarker = Permanent_Marker({ weight: "400", subsets: ["latin"], display: "swap", preload: false });
const caveat = Caveat({ subsets: ["latin"], display: "swap", preload: false });
const shrikhand = Shrikhand({ weight: "400", subsets: ["latin"], display: "swap", preload: false });
const spaceMono = Space_Mono({
  weight: ["400", "700"],
  style: ["normal", "italic"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
});
const pressStart2P = Press_Start_2P({ weight: "400", subsets: ["latin"], display: "swap", preload: false });

const W400 = [400];
const range = (from: number, to: number) => Array.from({ length: (to - from) / 100 + 1 }, (_, i) => from + i * 100);

export const FONTS: FontDef[] = [
  // Streetwear / display
  { key: "bebas-neue", label: "Bebas Neue", family: bebasNeue.style.fontFamily, category: "display", weights: W400, italic: false },
  { key: "anton", label: "Anton", family: anton.style.fontFamily, category: "display", weights: W400, italic: false },
  { key: "archivo-black", label: "Archivo Black", family: archivoBlack.style.fontFamily, category: "display", weights: W400, italic: false },
  { key: "bungee", label: "Bungee", family: bungee.style.fontFamily, category: "display", weights: W400, italic: false },
  { key: "oswald", label: "Oswald", family: oswald.style.fontFamily, category: "display", weights: range(200, 700), italic: false },
  { key: "russo-one", label: "Russo One", family: russoOne.style.fontFamily, category: "display", weights: W400, italic: false },
  { key: "black-ops-one", label: "Black Ops One", family: blackOpsOne.style.fontFamily, category: "display", weights: W400, italic: false },
  { key: "bangers", label: "Bangers", family: bangers.style.fontFamily, category: "display", weights: W400, italic: false },
  { key: "righteous", label: "Righteous", family: righteous.style.fontFamily, category: "display", weights: W400, italic: false },
  // Clean sans
  { key: "inter", label: "Inter", family: inter.style.fontFamily, category: "sans", weights: range(100, 900), italic: true },
  { key: "poppins", label: "Poppins", family: poppins.style.fontFamily, category: "sans", weights: range(300, 900), italic: true },
  { key: "montserrat", label: "Montserrat", family: montserrat.style.fontFamily, category: "sans", weights: range(100, 900), italic: true },
  { key: "barlow-condensed", label: "Barlow Condensed", family: barlowCondensed.style.fontFamily, category: "sans", weights: range(400, 900), italic: true },
  // Serif
  { key: "playfair-display", label: "Playfair Display", family: playfairDisplay.style.fontFamily, category: "serif", weights: range(400, 900), italic: true },
  { key: "dm-serif-display", label: "DM Serif Display", family: dmSerifDisplay.style.fontFamily, category: "serif", weights: W400, italic: true },
  { key: "abril-fatface", label: "Abril Fatface", family: abrilFatface.style.fontFamily, category: "serif", weights: W400, italic: false },
  // Script / hand
  { key: "pacifico", label: "Pacifico", family: pacifico.style.fontFamily, category: "script", weights: W400, italic: false },
  { key: "lobster", label: "Lobster", family: lobster.style.fontFamily, category: "script", weights: W400, italic: false },
  { key: "dancing-script", label: "Dancing Script", family: dancingScript.style.fontFamily, category: "script", weights: range(400, 700), italic: false },
  { key: "permanent-marker", label: "Permanent Marker", family: permanentMarker.style.fontFamily, category: "script", weights: W400, italic: false },
  { key: "caveat", label: "Caveat", family: caveat.style.fontFamily, category: "script", weights: range(400, 700), italic: false },
  { key: "shrikhand", label: "Shrikhand", family: shrikhand.style.fontFamily, category: "script", weights: W400, italic: false },
  // Mono / retro
  { key: "space-mono", label: "Space Mono", family: spaceMono.style.fontFamily, category: "mono", weights: [400, 700], italic: true },
  { key: "press-start-2p", label: "Press Start 2P", family: pressStart2P.style.fontFamily, category: "mono", weights: W400, italic: false },
];

export const FONT_CATEGORIES: { id: FontDef["category"]; label: string }[] = [
  { id: "display", label: "Display & streetwear" },
  { id: "sans", label: "Sans serif" },
  { id: "serif", label: "Serif" },
  { id: "script", label: "Tulisan tangan" },
  { id: "mono", label: "Mono & retro" },
];

export const DEFAULT_FONT_KEY = "bebas-neue";

const byKey = new Map(FONTS.map((f) => [f.key, f]));

export function fontByKey(key: string): FontDef | undefined {
  return byKey.get(key);
}

/** Closest weight the font actually ships (e.g. 700 on a 400-only face → 400). */
export function nearestWeight(font: FontDef, weight: number): number {
  return font.weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best), font.weights[0]);
}

const loading = new Map<string, Promise<void>>();

/**
 * Resolves once the face (family/weight/style) is loaded so canvas text measures and renders with
 * it. Unknown keys resolve immediately. Fabric caches glyph widths per family: after the first
 * load of a family, clear them (`cache.clearFontCache(family)`) before re-measuring text.
 */
export function ensureFont(key: string, weight = 400, italic = false): Promise<void> {
  const font = byKey.get(key);
  if (!font || typeof document === "undefined") return Promise.resolve();
  const w = nearestWeight(font, weight);
  const style = italic && font.italic ? "italic" : "normal";
  const id = `${key}:${w}:${style}`;
  let p = loading.get(id);
  if (!p) {
    p = document.fonts.load(`${style} ${w} 32px ${font.family}`, "AaBb09").then(
      () => undefined,
      (err: unknown) => {
        loading.delete(id); // allow a retry (e.g. offline) next time
        throw err;
      },
    );
    loading.set(id, p);
  }
  return p;
}
