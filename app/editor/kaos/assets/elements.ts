// Original single-color vector elements for the "Elemen" / "Bentuk" libraries. Every SVG uses
// viewBox 0 0 100 100 and fill="currentColor" only (no strokes), so recoloring = setting `fill`.
// Shapes are generated from small geometry helpers below; ids are stable (saved as `kkAssetId`-like refs).

export interface ElementDef {
  id: string;
  label: string;
  category: string;
  tags: string[];
  svg: string;
}

export const ELEMENT_CATEGORIES: { id: string; label: string }[] = [
  { id: "bentuk-dasar", label: "Bentuk dasar" },
  { id: "bintang-hati", label: "Bintang & hati" },
  { id: "lencana-label", label: "Lencana & label" },
  { id: "pita-spanduk", label: "Pita & spanduk" },
  { id: "panah", label: "Panah" },
  { id: "bingkai", label: "Bingkai" },
  { id: "ornamen-garis", label: "Ornamen & garis" },
  { id: "alam", label: "Alam" },
  { id: "streetwear", label: "Streetwear/urban" },
  { id: "simbol", label: "Simbol" },
];

/* ------------------------------------- geometry helpers ------------------------------------ */

type Pt = readonly [number, number];
type Seg = readonly [string, ...number[]];

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Point on a circle; degrees, 0° = right, clockwise on screen. */
function at(cx: number, cy: number, r: number, deg: number): Pt {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

function poly(pts: readonly Pt[]): string {
  return `M${pts.map(([x, y]) => `${r2(x)} ${r2(y)}`).join("L")}Z`;
}

function regular(sides: number, r: number, rot = -90, cx = 50, cy = 50): Pt[] {
  return Array.from({ length: sides }, (_, i) => at(cx, cy, r, rot + (360 / sides) * i));
}

function starPts(points: number, outer: number, inner: number, rot = -90, cx = 50, cy = 50): Pt[] {
  return Array.from({ length: points * 2 }, (_, i) => at(cx, cy, i % 2 ? inner : outer, rot + (180 / points) * i));
}

function circle(cx: number, cy: number, r: number): string {
  return ellipse(cx, cy, r, r);
}

function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  return `M${r2(cx - rx)} ${r2(cy)}a${rx} ${ry} 0 1 0 ${r2(2 * rx)} 0a${rx} ${ry} 0 1 0 ${r2(-2 * rx)} 0Z`;
}

function rect(x: number, y: number, w: number, h: number): string {
  return `M${x} ${y}h${w}v${h}h${-w}Z`;
}

function rrect(x: number, y: number, w: number, h: number, r: number): string {
  return (
    `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}` +
    `H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
  );
}

/** Thick straight bar from a to b. */
function bar(a: Pt, b: Pt, w: number): string {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = (-(b[1] - a[1]) / len) * (w / 2);
  const ny = ((b[0] - a[0]) / len) * (w / 2);
  return poly([
    [a[0] + nx, a[1] + ny],
    [b[0] + nx, b[1] + ny],
    [b[0] - nx, b[1] - ny],
    [a[0] - nx, a[1] - ny],
  ]);
}

/** Moves/scales/rotates a segment list drawn around (ox, oy) to (cx, cy). */
function xform(segs: readonly Seg[], { cx = 50, cy = 50, s = 1, rot = 0, ox = 50, oy = 50 } = {}): string {
  const a = (rot * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  return (
    segs
      .map(([op, ...n]) => {
        const out: number[] = [];
        for (let i = 0; i < n.length; i += 2) {
          const x = (n[i] - ox) * s, y = (n[i + 1] - oy) * s;
          out.push(r2(cx + x * cos - y * sin), r2(cy + x * sin + y * cos));
        }
        return op + out.join(" ");
      })
      .join("") + "Z"
  );
}

/** Smooth closed blob through midpoints of a point ring. */
function blob(pts: readonly Pt[]): string {
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const n = pts.length;
  const start = mid(pts[n - 1], pts[0]);
  let d = `M${r2(start[0])} ${r2(start[1])}`;
  for (let i = 0; i < n; i++) {
    const m = mid(pts[i], pts[(i + 1) % n]);
    d += `Q${r2(pts[i][0])} ${r2(pts[i][1])} ${r2(m[0])} ${r2(m[1])}`;
  }
  return d + "Z";
}

/** Thick band along a closed parametric curve, as same-winding quads (union under nonzero). */
function band(curve: (t: number) => Pt, width: number, steps: number): string {
  const pts = Array.from({ length: steps }, (_, i) => curve((i / steps) * Math.PI * 2));
  const normals = pts.map((_, i) => {
    const a = pts[(i - 1 + steps) % steps], b = pts[(i + 1) % steps];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(-(b[1] - a[1]) / len) * (width / 2), ((b[0] - a[0]) / len) * (width / 2)] as const;
  });
  let d = "";
  for (let i = 0; i < steps; i++) {
    const j = (i + 1) % steps;
    d += poly([
      [pts[i][0] + normals[i][0], pts[i][1] + normals[i][1]],
      [pts[j][0] + normals[j][0], pts[j][1] + normals[j][1]],
      [pts[j][0] - normals[j][0], pts[j][1] - normals[j][1]],
      [pts[i][0] - normals[i][0], pts[i][1] - normals[i][1]],
    ]);
  }
  return d;
}

/** Rect outline with semicircular bites along every edge (postage-stamp edge). */
function perforated(x: number, y: number, size: number, bites: number, r: number): string {
  const step = size / bites;
  const edge = (from: Pt, dir: Pt) => {
    let d = "";
    for (let i = 0; i < bites; i++) {
      const c = step * (i + 0.5);
      const p1: Pt = [from[0] + dir[0] * (c - r), from[1] + dir[1] * (c - r)];
      const p2: Pt = [from[0] + dir[0] * (c + r), from[1] + dir[1] * (c + r)];
      d += `L${r2(p1[0])} ${r2(p1[1])}A${r} ${r} 0 0 0 ${r2(p2[0])} ${r2(p2[1])}`;
    }
    return d;
  };
  const e = x + size, b = y + size;
  return (
    `M${x} ${y}` +
    edge([x, y], [1, 0]) + `L${e} ${y}` +
    edge([e, y], [0, 1]) + `L${e} ${b}` +
    edge([e, b], [-1, 0]) + `L${x} ${b}` +
    edge([x, b], [0, -1]) + "Z"
  );
}

/** Crescent = circle 1 minus circle 2 (circle 2 center must lie outside the chord, see below). */
function crescent(c1: Pt, r1: number, c2: Pt, r2c: number): string {
  const dx = c2[0] - c1[0], dy = c2[1] - c1[1], d = Math.hypot(dx, dy);
  const a = (r1 * r1 - r2c * r2c + d * d) / (2 * d);
  const h = Math.sqrt(r1 * r1 - a * a);
  const px = c1[0] + (a * dx) / d, py = c1[1] + (a * dy) / d;
  const i1: Pt = [px + (h * dy) / d, py - (h * dx) / d];
  const i2: Pt = [px - (h * dy) / d, py + (h * dx) / d];
  // Long way round circle 1 (away from circle 2), back along the short arc of circle 2.
  return `M${r2(i1[0])} ${r2(i1[1])}A${r1} ${r1} 0 1 0 ${r2(i2[0])} ${r2(i2[1])}A${r2c} ${r2c} 0 0 1 ${r2(i1[0])} ${r2(i1[1])}Z`;
}

const path = (d: string, evenodd = false) => `<path${evenodd ? ' fill-rule="evenodd"' : ""} d="${d}"/>`;
const svg = (...parts: string[]) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="currentColor">${parts.join("")}</svg>`;

/* -------------------------------------- base drawings -------------------------------------- */

const HEART: readonly Seg[] = [
  ["M", 50, 88],
  ["C", 22, 70, 6, 52, 6, 33],
  ["C", 6, 19, 17, 9, 30, 9],
  ["C", 39, 9, 46, 14, 50, 22],
  ["C", 54, 14, 61, 9, 70, 9],
  ["C", 83, 9, 94, 19, 94, 33],
  ["C", 94, 52, 78, 70, 50, 88],
];
const heart = (cx = 50, cy = 48.5, s = 1) => xform(HEART, { cx, cy, s, ox: 50, oy: 48.5 });

const SPARKLE: readonly Seg[] = [
  ["M", 50, 4],
  ["C", 53, 34, 66, 47, 96, 50],
  ["C", 66, 53, 53, 66, 50, 96],
  ["C", 47, 66, 34, 53, 4, 50],
  ["C", 34, 47, 47, 34, 50, 4],
];
const sparkle = (cx: number, cy: number, s: number) => xform(SPARKLE, { cx, cy, s });

const PETAL: readonly Seg[] = [
  ["M", 50, 50],
  ["C", 38, 36, 40, 16, 50, 4],
  ["C", 60, 16, 62, 36, 50, 50],
];

/* ----------------------------------------- catalog ----------------------------------------- */

type Def = [id: string, label: string, tags: string[], svg: string];

const group = (category: string, defs: Def[]): ElementDef[] =>
  defs.map(([id, label, tags, s]) => ({ id, label, category, tags, svg: s }));

const BASIC = group("bentuk-dasar", [
  ["persegi", "Persegi", ["kotak", "rect", "square"], svg(path(rect(6, 6, 88, 88)))],
  ["persegi-bulat", "Persegi sudut bulat", ["kotak", "rounded", "tombol"], svg(path(rrect(6, 6, 88, 88, 18)))],
  ["lingkaran", "Lingkaran", ["bulat", "circle", "titik"], svg(path(circle(50, 50, 44)))],
  ["elips", "Elips", ["oval", "ellipse"], svg(path(ellipse(50, 50, 46, 30)))],
  ["segitiga", "Segitiga", ["triangle", "tiga"], svg(path(poly(regular(3, 50, -90, 50, 58))))],
  ["segitiga-siku", "Segitiga siku-siku", ["triangle", "siku"], svg(path(poly([[8, 8], [92, 92], [8, 92]])))],
  ["belah-ketupat", "Belah ketupat", ["diamond", "wajik", "rhombus"], svg(path(poly([[50, 4], [92, 50], [50, 96], [8, 50]])))],
  ["pentagon", "Segi lima", ["pentagon", "lima"], svg(path(poly(regular(5, 47, -90, 50, 53))))],
  ["heksagon", "Segi enam", ["hexagon", "enam", "sarang"], svg(path(poly(regular(6, 47, 0))))],
  ["oktagon", "Segi delapan", ["octagon", "delapan", "stop"], svg(path(poly(regular(8, 47, 22.5))))],
  ["bintang-5", "Bintang", ["star", "bintang lima"], svg(path(poly(starPts(5, 48, 19, -90, 50, 53))))],
  ["ledakan", "Ledakan bintang", ["starburst", "promo", "diskon", "seal"], svg(path(poly(starPts(16, 47, 36))))],
  ["hati", "Hati", ["heart", "cinta", "love"], svg(path(heart()))],
  [
    "gelembung-bicara",
    "Gelembung bicara",
    ["speech bubble", "chat", "obrolan", "komik"],
    svg(path("M20 10H80Q94 10 94 24V56Q94 70 80 70H44L18 92L26 70H20Q6 70 6 56V24Q6 10 20 10Z")),
  ],
  ["panah-kanan", "Panah", ["arrow", "kanan", "right"], svg(path(poly([[6, 38], [56, 38], [56, 16], [94, 50], [56, 84], [56, 62], [6, 62]])))],
  ["garis", "Garis", ["line", "lurus", "pembatas"], svg(path(rect(4, 46, 92, 8)))],
  ["setengah-lingkaran", "Setengah lingkaran", ["semicircle", "busur"], svg(path("M4 73A46 46 0 0 1 96 73Z"))],
  ["cincin", "Cincin", ["ring", "donat", "lingkaran"], svg(path(circle(50, 50, 44) + circle(50, 50, 28), true))],
  ["tambah", "Tanda tambah", ["plus", "salib", "cross"], svg(path("M38 6H62V38H94V62H62V94H38V62H6V38H38Z"))],
  ["jajar-genjang", "Jajar genjang", ["parallelogram", "miring"], svg(path(poly([[26, 18], [96, 18], [74, 82], [4, 82]])))],
]);

const STARS_HEARTS = group("bintang-hati", [
  ["kilau", "Kilau", ["sparkle", "kilap", "bling"], svg(path(sparkle(50, 50, 1)))],
  ["bintang-6", "Bintang enam", ["star", "enam"], svg(path(poly(starPts(6, 47, 26))))],
  ["bintang-8", "Bintang delapan", ["star", "kompas"], svg(path(poly(starPts(8, 47, 21))))],
  [
    "bintang-garis",
    "Bintang garis",
    ["star", "outline"],
    svg(path(poly(starPts(5, 48, 19, -90, 50, 53)) + poly(starPts(5, 33, 12.6, -90, 50, 53)), true)),
  ],
  ["hati-garis", "Hati garis", ["heart", "outline", "cinta"], svg(path(heart() + heart(50, 47, 0.68), true))],
  ["dua-hati", "Dua hati", ["hearts", "pasangan", "cinta"], svg(path(heart(34, 40, 0.58)), path(heart(70, 66, 0.42)))],
  [
    "kilau-trio",
    "Kilau trio",
    ["sparkles", "bintang", "bling"],
    svg(path(sparkle(40, 58, 0.8)), path(sparkle(80, 20, 0.36)), path(sparkle(82, 80, 0.28))),
  ],
  [
    "medali-bintang",
    "Medali bintang",
    ["star", "badge", "juara"],
    svg(path(circle(50, 50, 46) + poly(starPts(5, 32, 12.5, -90, 50, 52)), true)),
  ],
  [
    "hati-retak",
    "Hati retak",
    ["broken heart", "patah hati", "galau"],
    svg(
      path("M50 22C46 14 39 9 30 9C17 9 6 19 6 33C6 52 22 70 48 87L42 68L50 52L41 38Z"),
      path("M50 22C54 14 61 9 70 9C83 9 94 19 94 33C94 52 78 70 52 87L48 70L56 53L47 38Z"),
    ),
  ],
  [
    "bintang-jatuh",
    "Bintang jatuh",
    ["shooting star", "meteor", "harapan"],
    svg(
      path(poly([[58, 36], [66, 46], [8, 92]])),
      path(poly([[52, 28], [57, 35], [6, 62]])),
      path(poly([[66, 50], [71, 55], [36, 95]])),
      path(poly(starPts(5, 24, 9.5, -90, 70, 30))),
    ),
  ],
]);

const BADGES = group("lencana-label", [
  [
    "segel-gerigi",
    "Segel bergerigi",
    ["seal", "stempel", "badge", "promo"],
    svg(path(poly(starPts(24, 48, 42)) + circle(50, 50, 36) + circle(50, 50, 32), true)),
  ],
  [
    "roset",
    "Roset",
    ["rosette", "badge", "bergelombang"],
    svg(path(Array.from({ length: 12 }, (_, i) => at(50, 50, 37, i * 30)).map(([x, y]) => circle(x, y, 10)).join("") + circle(50, 50, 38))),
  ],
  ["perisai", "Perisai", ["shield", "tameng", "klub"], svg(path("M50 4L90 16V44C90 70 72 86 50 96C28 86 10 70 10 44V16Z"))],
  [
    "perisai-garis",
    "Perisai garis",
    ["shield", "outline", "emblem"],
    svg(path("M50 4L90 16V44C90 70 72 86 50 96C28 86 10 70 10 44V16Z" + "M50 14L80 23V44C80 64 67 77 50 85C33 77 20 64 20 44V23Z", true)),
  ],
  ["label-harga", "Label harga", ["tag", "price", "diskon"], svg(path("M4 50L28 18H94V82H28Z" + circle(30, 50, 7), true))],
  [
    "lencana-heksagon",
    "Lencana segi enam",
    ["hexagon", "badge", "emblem"],
    svg(path(poly(regular(6, 48, -90)) + poly(regular(6, 40, -90)) + poly(regular(6, 35, -90)), true)),
  ],
  [
    "label-oval",
    "Label oval",
    ["oval", "emblem", "vintage"],
    svg(path(ellipse(50, 50, 47, 34) + ellipse(50, 50, 41, 28) + ellipse(50, 50, 37, 24), true)),
  ],
  [
    "pangkat",
    "Pangkat",
    ["chevron", "militer", "rank", "garis"],
    svg(
      ...[34, 56, 78].map((y) => path(poly([[10, y], [50, y - 22], [90, y], [90, y + 12], [50, y - 10], [10, y + 12]]))),
    ),
  ],
  [
    "medali",
    "Medali",
    ["medal", "juara", "award", "pita"],
    svg(
      path(poly([[28, 60], [46, 70], [36, 96], [30, 88], [20, 92]])),
      path(poly([[72, 60], [54, 70], [64, 96], [70, 88], [80, 92]])),
      path(circle(50, 40, 34) + circle(50, 40, 26) + circle(50, 40, 22), true),
    ),
  ],
]);

const RIBBONS = group("pita-spanduk", [
  [
    "spanduk-pita",
    "Spanduk pita",
    ["ribbon", "banner", "judul"],
    svg(
      path(rect(20, 28, 60, 32)),
      path(poly([[2, 38], [16, 38], [16, 70], [2, 70], [9, 54]])),
      path(poly([[98, 38], [84, 38], [84, 70], [98, 70], [91, 54]])),
      path(poly([[16, 60], [20, 60], [16, 70]])),
      path(poly([[84, 60], [80, 60], [84, 70]])),
    ),
  ],
  ["pita-lurus", "Pita lurus", ["banner", "ribbon", "label"], svg(path(poly([[2, 34], [98, 34], [88, 50], [98, 66], [2, 66], [12, 50]])))],
  ["pita-lengkung", "Pita lengkung", ["banner", "arch", "melengkung"], svg(path("M8 46Q50 8 92 46L86 59L92 72Q50 34 8 72L14 59Z"))],
  ["bendera-segitiga", "Bendera segitiga", ["pennant", "panji", "flag"], svg(path(rect(6, 8, 6, 88)), path(poly([[12, 12], [94, 33], [12, 54]])))],
  [
    "bendera",
    "Bendera berkibar",
    ["flag", "berkibar", "merdeka"],
    svg(path(rect(8, 8, 6, 88)), path("M14 14C34 6 50 22 70 14C80 10 88 10 94 12V56C88 54 80 54 70 58C50 66 34 50 14 58Z")),
  ],
  [
    "gulungan",
    "Gulungan",
    ["scroll", "perkamen", "piagam", "vintage"],
    svg(path(rect(24, 26, 52, 44)), path(rrect(8, 20, 13, 54, 6.5)), path(rrect(79, 26, 13, 54, 6.5))),
  ],
  [
    "pita-kado",
    "Pita kado",
    ["bow", "hadiah", "gift"],
    svg(
      path("M50 46C34 22 8 24 10 40C12 54 34 54 50 46Z"),
      path("M50 46C66 22 92 24 90 40C88 54 66 54 50 46Z"),
      path("M46 50L30 88L38 86L42 94L52 54Z"),
      path("M54 50L70 88L62 86L58 94L48 54Z"),
      path(circle(50, 46, 8)),
    ),
  ],
]);

const rotArrow = (() => {
  const R = 40, r = 26, c: Pt = [50, 52], a1 = -40, a2 = 250;
  const o1 = at(c[0], c[1], R, a1), o2 = at(c[0], c[1], R, a2);
  const i1 = at(c[0], c[1], r, a1), i2 = at(c[0], c[1], r, a2);
  const headOut = at(c[0], c[1], R + 9, a2), headIn = at(c[0], c[1], r - 9, a2);
  const mid = at(c[0], c[1], (R + r) / 2, a2);
  const t = ((a2 + 90) * Math.PI) / 180;
  const tip: Pt = [mid[0] + Math.cos(t) * 20, mid[1] + Math.sin(t) * 20];
  const f = (p: Pt) => `${r2(p[0])} ${r2(p[1])}`;
  return `M${f(o1)}A${R} ${R} 0 1 1 ${f(o2)}L${f(headOut)}L${f(tip)}L${f(headIn)}L${f(i2)}A${r} ${r} 0 1 0 ${f(i1)}Z`;
})();

const ARROWS = group("panah", [
  [
    "panah-lengkung",
    "Panah lengkung",
    ["curved arrow", "melengkung", "arah"],
    svg(path("M10 66A40 40 0 0 1 90 66H98L83 88L68 66H76A26 26 0 0 0 24 66Z")),
  ],
  [
    "panah-dua-arah",
    "Panah dua arah",
    ["double arrow", "bolak-balik"],
    svg(path(poly([[4, 50], [28, 24], [28, 40], [72, 40], [72, 24], [96, 50], [72, 76], [72, 60], [28, 60], [28, 76]]))),
  ],
  ["chevron", "Chevron", ["arrow", "lanjut", "next"], svg(path(poly([[24, 6], [48, 6], [84, 50], [48, 94], [24, 94], [60, 50]])))],
  ["panah-putar", "Panah putar", ["rotate", "ulang", "refresh", "siklus"], svg(path(rotArrow))],
  ["panah-atas", "Panah atas", ["up arrow", "naik"], svg(path(poly([[50, 4], [92, 46], [66, 46], [66, 96], [34, 96], [34, 46], [8, 46]])))],
  ["panah-belok", "Panah belok", ["turn arrow", "belok kanan"], svg(path("M14 92V40Q14 26 28 26H62V8L94 36L62 64V46H34V92Z"))],
  ["panah-tipis", "Panah tipis", ["arrow", "ramping"], svg(path("M4 46H70V30L96 50L70 70V54H4Z"))],
]);

const FRAMES = group("bingkai", [
  ["bingkai-persegi", "Bingkai persegi", ["frame", "kotak", "border"], svg(path(rect(4, 4, 92, 92) + rect(14, 14, 72, 72), true))],
  ["bingkai-bulat", "Bingkai bulat", ["frame", "circle", "lingkaran"], svg(path(circle(50, 50, 47) + circle(50, 50, 39), true))],
  ["bingkai-sudut-bulat", "Bingkai sudut bulat", ["frame", "rounded"], svg(path(rrect(4, 4, 92, 92, 18) + rrect(13, 13, 74, 74, 10), true))],
  [
    "bingkai-ganda",
    "Bingkai ganda",
    ["frame", "double", "garis dua"],
    svg(path(rect(4, 4, 92, 92) + rect(9, 9, 82, 82) + rect(13, 13, 74, 74) + rect(17, 17, 66, 66), true)),
  ],
  [
    "bingkai-siku",
    "Bingkai siku",
    ["corner", "sudut", "bracket"],
    svg(path("M4 4H34V12H12V34H4Z" + "M96 4V34H88V12H66V4Z" + "M96 96H66V88H88V66H96Z" + "M4 96V66H12V88H34V96Z")),
  ],
  ["bingkai-perangko", "Bingkai perangko", ["stamp", "prangko", "pos"], svg(path(perforated(6, 6, 88, 8, 4) + rect(17, 17, 66, 66), true))],
  ["bingkai-oval", "Bingkai oval", ["frame", "oval", "potret"], svg(path(ellipse(50, 50, 37, 47) + ellipse(50, 50, 29, 39), true))],
]);

const ORNAMENTS = group("ornamen-garis", [
  ["garis-putus", "Garis putus-putus", ["dashed", "garis", "potong"], svg(path(Array.from({ length: 6 }, (_, i) => rect(4 + i * 16, 46, 12, 8)).join("")))],
  [
    "garis-gelombang",
    "Garis gelombang",
    ["wave", "ombak", "zigzag halus"],
    svg(path("M4 44Q13 32 22 44T40 44T58 44T76 44T94 44L94 56Q85 44 76 56T58 56T40 56T22 56T4 56Z")),
  ],
  [
    "pembatas-berlian",
    "Pembatas berlian",
    ["divider", "garis", "diamond"],
    svg(path(rect(4, 48, 32, 4) + rect(64, 48, 32, 4) + poly([[50, 38], [60, 50], [50, 62], [40, 50]]))),
  ],
  ["garis-ganda", "Garis ganda", ["double line", "garis"], svg(path(rect(4, 40, 92, 7) + rect(4, 53, 92, 3)))],
  ["titik-titik", "Titik-titik", ["dots", "bulatan", "titik"], svg(path(Array.from({ length: 7 }, (_, i) => circle(8 + i * 14, 50, 4.5)).join("")))],
  [
    "garis-zigzag",
    "Garis zigzag",
    ["zigzag", "petir", "garis"],
    svg(path(poly([[4, 56], [19, 40], [34, 56], [49, 40], [64, 56], [79, 40], [94, 56], [94, 66], [79, 50], [64, 66], [49, 50], [34, 66], [19, 50], [4, 66]]))),
  ],
  [
    "ornamen-bunga",
    "Ornamen bunga",
    ["fleuron", "hiasan", "batik"],
    svg(
      path([0, 90, 180, 270].map((rot) => xform(PETAL, { rot })).join("")),
      path([45, 135, 225, 315].map((deg) => circle(...at(50, 50, 30, deg), 5)).join("")),
    ),
  ],
  [
    "pembatas-runcing",
    "Pembatas runcing",
    ["divider", "elegan", "garis"],
    svg(path(poly([[42, 46], [4, 50], [42, 54]])), path(poly([[58, 46], [96, 50], [58, 54]])), path(poly([[50, 40], [58, 50], [50, 60], [42, 50]]))),
  ],
]);

const NATURE = group("alam", [
  [
    "daun",
    "Daun",
    ["leaf", "hijau", "tanaman"],
    svg(path("M14 86C14 46 40 14 88 12C86 58 58 86 14 86Z" + poly([[18, 80], [76, 22], [78, 24], [20, 82]]), true)),
  ],
  [
    "matahari",
    "Matahari",
    ["sun", "cerah", "panas"],
    svg(path(circle(50, 50, 20) + Array.from({ length: 12 }, (_, i) => poly([at(50, 50, 26, i * 30 - 7), at(50, 50, 47, i * 30), at(50, 50, 26, i * 30 + 7)])).join(""))),
  ],
  ["bulan-sabit", "Bulan sabit", ["moon", "malam", "crescent"], svg(path(crescent([46, 50], 40, [70, 36], 30)))],
  [
    "awan",
    "Awan",
    ["cloud", "langit", "cuaca"],
    svg(path(circle(30, 58, 18)), path(circle(52, 44, 22)), path(circle(72, 56, 18)), path(rrect(12, 56, 78, 20, 10))),
  ],
  [
    "gunung",
    "Gunung",
    ["mountain", "pendaki", "alam"],
    svg(path(poly([[4, 86], [36, 30], [52, 56], [66, 40], [96, 86]]) + poly([[28, 44], [36, 30], [44, 44], [40, 40], [36, 46], [32, 40]]), true)),
  ],
  [
    "ombak",
    "Ombak",
    ["wave", "laut", "pantai", "surf"],
    svg(path("M4 92V80C12 52 34 30 60 28C80 27 94 40 92 56C91 66 80 70 73 64C68 59 71 51 78 51C74 44 62 44 55 52C46 62 50 78 64 84L96 84V92Z")),
  ],
  [
    "bunga",
    "Bunga",
    ["flower", "kembang", "floral"],
    svg(path(Array.from({ length: 5 }, (_, i) => circle(...at(50, 50, 24, i * 72 - 90), 17)).join("") + circle(50, 50, 6))),
  ],
  [
    "pohon-cemara",
    "Pohon cemara",
    ["pine", "pohon", "hutan", "natal"],
    svg(path(poly([[50, 4], [76, 36], [24, 36]]) + poly([[50, 22], [84, 60], [16, 60]]) + poly([[50, 42], [92, 84], [8, 84]]) + rect(44, 84, 12, 12))),
  ],
  ["tetes-air", "Tetes air", ["drop", "air", "hujan"], svg(path("M50 4C50 4 84 44 84 64C84 84 68 96 50 96C32 96 16 84 16 64C16 44 50 4 50 4Z"))],
]);

const SPLAT_RADII = [40, 30, 44, 28, 38, 33, 46, 29, 36, 31, 42, 27, 39, 32];
const BARCODE: [number, number][] = (() => {
  const widths = [4, 2, 6, 2, 2, 4, 6, 2, 4, 2, 2, 6, 4, 2, 4];
  const gaps = [2, 3, 2, 2, 3, 2, 2, 3, 2, 2, 3, 2, 2, 3];
  const total = widths.reduce((a, b) => a + b, 0) + gaps.reduce((a, b) => a + b, 0);
  const k = 88 / total;
  let x = 6;
  return widths.map((w, i) => {
    const bx = x;
    x += (w + (gaps[i] ?? 0)) * k;
    return [r2(bx), r2(w * k)];
  });
})();

const URBAN = group("streetwear", [
  ["petir", "Petir", ["lightning", "kilat", "energi"], svg(path(poly([[60, 4], [20, 58], [46, 58], [38, 96], [80, 40], [54, 40], [68, 4]])))],
  [
    "mahkota",
    "Mahkota",
    ["crown", "raja", "king", "queen"],
    svg(path("M10 78L6 30L30 50L50 16L70 50L94 30L90 78Z"), path(rect(10, 84, 80, 9)), path(circle(6, 28, 5)), path(circle(50, 13, 5)), path(circle(94, 28, 5))),
  ],
  [
    "api",
    "Api",
    ["flame", "fire", "panas", "hot"],
    svg(
      path(
        "M50 96C28 96 14 80 14 62C14 42 30 32 34 12C44 22 46 34 44 44C50 38 54 30 54 22C70 34 86 50 86 66C86 84 72 96 50 96Z" +
          "M50 90C40 90 34 82 34 74C34 64 42 58 44 48C52 56 54 62 52 70C56 68 58 64 60 60C64 66 66 70 66 76C66 84 60 90 50 90Z",
        true,
      ),
    ),
  ],
  [
    "tengkorak",
    "Tengkorak",
    ["skull", "rock", "punk"],
    svg(
      path(
        "M50 6C26 6 10 22 10 46C10 60 18 68 26 72V86C26 90 30 94 34 94H66C70 94 74 90 74 86V72C82 68 90 60 90 46C90 22 74 6 50 6Z" +
          circle(34, 46, 10) + circle(66, 46, 10) + poly([[50, 58], [55, 68], [45, 68]]) + rect(38, 80, 3, 10) + rect(48.5, 80, 3, 10) + rect(59, 80, 3, 10),
        true,
      ),
    ),
  ],
  [
    "percikan",
    "Percikan cat",
    ["splat", "cat", "noda", "graffiti"],
    svg(
      path(blob(SPLAT_RADII.map((r, i) => at(50, 50, r, (360 / SPLAT_RADII.length) * i)))),
      path(circle(90, 16, 5) + circle(10, 88, 4) + circle(91, 80, 3.5) + circle(12, 14, 3)),
    ),
  ],
  [
    "tetesan",
    "Tetesan cat",
    ["drip", "leleh", "graffiti"],
    svg(
      path(rect(4, 6, 92, 24)),
      ...[[10, 40], [32, 62], [56, 30], [78, 52]].map(([x, len]) => path(`M${x} 28H${x + 10}V${28 + len}A5 5 0 0 1 ${x} ${28 + len}Z`)),
    ),
  ],
  [
    "bidik",
    "Bidikan",
    ["crosshair", "target", "sniper"],
    svg(
      path(circle(50, 50, 40) + circle(50, 50, 32), true),
      path(rect(47, 2, 6, 28) + rect(47, 70, 6, 28) + rect(2, 47, 28, 6) + rect(70, 47, 28, 6)),
      path(circle(50, 50, 6)),
    ),
  ],
  [
    "permata",
    "Permata",
    ["diamond", "gem", "berlian", "bling"],
    svg(path(poly([[24, 10], [76, 10], [96, 36], [4, 36]]) + poly([[38, 14], [62, 14], [50, 31]]), true), path(poly([[4, 41], [96, 41], [50, 94]]))),
  ],
  ["barcode", "Barcode", ["kode batang", "label", "urban"], svg(path(BARCODE.map(([x, w]) => rect(x, 12, w, 76)).join("")))],
  [
    "halftone",
    "Halftone",
    ["titik", "dots", "gradasi", "pop art"],
    svg(
      path(
        Array.from({ length: 49 }, (_, k) => {
          const i = k % 7, j = Math.floor(k / 7);
          return circle(8 + i * 14, 8 + j * 14, r2(Math.max(1, 6.6 * (1 - (i + j) / 13))));
        }).join(""),
      ),
    ),
  ],
  [
    "senyum",
    "Wajah senyum",
    ["smiley", "senang", "happy", "emoji"],
    svg(path(circle(50, 50, 46) + ellipse(36, 38, 5, 8) + ellipse(64, 38, 5, 8) + "M26 58C30 76 70 76 74 58C66 67 34 67 26 58Z", true)),
  ],
  [
    "kaleng-semprot",
    "Kaleng semprot",
    ["spray", "pilox", "graffiti", "cat"],
    svg(
      path(rrect(28, 30, 44, 66, 6) + rect(33, 50, 34, 24), true),
      path(rect(36, 17, 28, 10)),
      path(rect(45, 8, 10, 7)),
      path(circle(82, 12, 2.5) + circle(90, 20, 2) + circle(86, 4, 2) + circle(94, 8, 1.8)),
    ),
  ],
]);

const SYMBOLS = group("simbol", [
  ["centang", "Centang", ["check", "ok", "benar"], svg(path(poly([[6, 52], [18, 40], [38, 60], [82, 16], [94, 28], [38, 84]])))],
  [
    "silang",
    "Silang",
    ["x", "cross", "salah", "close"],
    svg(path(poly([[18, 6], [50, 38], [82, 6], [94, 18], [62, 50], [94, 82], [82, 94], [50, 62], [18, 94], [6, 82], [38, 50], [6, 18]]))),
  ],
  [
    "pin-lokasi",
    "Pin lokasi",
    ["location", "peta", "map", "kota"],
    svg(path("M50 96C50 96 16 60 16 38C16 18 31 4 50 4C69 4 84 18 84 38C84 60 50 96 50 96Z" + circle(50, 38, 13), true)),
  ],
  [
    "not-musik",
    "Not musik",
    ["music", "lagu", "nada"],
    svg(path(circle(26, 80, 12)), path(circle(72, 70, 12)), path(rect(32, 22, 6, 58)), path(rect(78, 12, 6, 58)), path(poly([[32, 22], [84, 12], [84, 26], [32, 36]]))),
  ],
  [
    "tak-hingga",
    "Tak hingga",
    ["infinity", "selamanya", "forever"],
    svg(
      path(
        band((t) => {
          const k = 1 + Math.sin(t) ** 2;
          return [50 + (44 * Math.cos(t)) / k, 50 + (44 * Math.sin(t) * Math.cos(t)) / k];
        }, 10, 96),
      ),
    ),
  ],
  [
    "peringatan",
    "Peringatan",
    ["warning", "awas", "bahaya"],
    svg(path(poly([[50, 6], [96, 90], [4, 90]]) + rect(46, 36, 8, 30) + circle(50, 77, 5), true)),
  ],
  [
    "perdamaian",
    "Perdamaian",
    ["peace", "damai", "retro"],
    svg(
      path(circle(50, 50, 46) + circle(50, 50, 38), true),
      path(rect(46, 10, 8, 80)),
      path(bar([50, 50], at(50, 50, 40, 135), 8)),
      path(bar([50, 50], at(50, 50, 40, 45), 8)),
    ),
  ],
  [
    "tagar",
    "Tagar",
    ["hashtag", "pagar", "sosmed"],
    svg(path(bar([40, 6], [30, 94], 10)), path(bar([72, 6], [62, 94], 10)), path(bar([6, 34], [94, 34], 10)), path(bar([6, 66], [94, 66], 10))),
  ],
]);

export const ELEMENTS: ElementDef[] = [...BASIC, ...STARS_HEARTS, ...BADGES, ...RIBBONS, ...ARROWS, ...FRAMES, ...ORNAMENTS, ...NATURE, ...URBAN, ...SYMBOLS];

const byId = new Map(ELEMENTS.map((e) => [e.id, e]));

export function elementById(id: string): ElementDef | undefined {
  return byId.get(id);
}

/** SVG markup with `currentColor` resolved (Fabric's SVG parser does not support currentColor). */
export function elementSvg(el: ElementDef, color: string): string {
  return el.svg.replaceAll("currentColor", color);
}
