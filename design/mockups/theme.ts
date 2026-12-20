/**
 * Turns what a member can already set (`DisplayOptions`: four colours, an optional text colour, a picture and
 * how much it is dimmed) into the handful of tokens a card is drawn with. A card never reads the raw colours:
 * everything it needs (muted text, hairlines, text on the accent) is derived here, and the derivation keeps
 * the result readable whatever the member picked.
 */
export interface CardOptions {
  mode?: boolean;
  solid: { bg_color: string; first_component: string; second_component: string; third_component: string };
  color?: string | null;
  dim?: number;
}

export interface Theme {
  /** The page. */
  bg: string;
  /** Main text and figures. */
  ink: string;
  /** Labels and secondary text. */
  muted: string;
  /** Hairlines and the empty part of a bar. */
  line: string;
  /** The one colour that carries progress and the level. */
  accent: string;
  /** Text laid on the accent. */
  onAccent: string;
  /** Tiles and plates; the member's third colour when it stands out from the page. */
  surface: string;
  /** Text on a surface. */
  onSurface: string;
  /** A picture is behind the card, so text sits on plates and the page is dimmed. */
  picture: Buffer | null;
  dim: number;
  /** `acrylic`: panels are frosted glass over the picture (or a soft ambient of the avatar); `flat`: no material. */
  material: "acrylic" | "flat";
  /** The page is dark, which decides how the ambient behind acrylic is treated. */
  dark: boolean;
}

type RGB = [number, number, number];

export function parseHex(value: string, fallback = "#000000"): RGB {
  let hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())?.[1];
  if (!hex) hex = fallback.replace("#", "");
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join("");
  const n = parseInt(hex, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const toHex = ([r, g, b]: RGB) =>
  `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;

export function luminance([r, g, b]: RGB): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `t` of the way from a to b. */
export const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** The colour itself if it reads on `against` with the given ratio, else the nearer of black and white. */
export function readable(color: RGB, against: RGB, ratio: number): RGB {
  if (contrast(color, against) >= ratio) return color;
  const black: RGB = [10, 10, 10];
  const white: RGB = [246, 246, 246];
  return contrast(white, against) >= contrast(black, against) ? white : black;
}

export const rgba = (color: string, alpha: number) => {
  const [r, g, b] = parseHex(color);
  return `rgba(${r},${g},${b},${alpha})`;
};

export function makeTheme(options: CardOptions, picture: Buffer | null = null, material: "acrylic" | "flat" = "acrylic"): Theme {
  const bgRgb = parseHex(options.solid.bg_color);
  // Under a picture the page is darkened, so text is judged against the darkened page.
  const dim = Math.min(100, Math.max(0, options.dim ?? 30));
  const page = picture ? mix(bgRgb, [0, 0, 0], dim / 100) : bgRgb;

  const inkRgb = readable(parseHex(options.color || options.solid.first_component, "#ffffff"), page, 4.5);
  const accentRgb = readable(parseHex(options.solid.second_component, "#c30f45"), page, 3);
  const surfaceRaw = parseHex(options.solid.third_component, "#422242");
  // A surface that is the same as the page would show nothing; fall back to a tint of the ink.
  const surfaceRgb = contrast(surfaceRaw, page) >= 1.15 ? surfaceRaw : mix(page, inkRgb, 0.1);

  return {
    bg: toHex(bgRgb),
    ink: toHex(inkRgb),
    muted: toHex(mix(inkRgb, page, 0.45)),
    line: toHex(mix(inkRgb, page, 0.84)),
    accent: toHex(accentRgb),
    onAccent: toHex(readable([255, 255, 255], accentRgb, 4.5)),
    surface: toHex(surfaceRgb),
    onSurface: toHex(readable(inkRgb, surfaceRgb, 4.5)),
    picture,
    dim,
    material,
    dark: luminance(page) < 0.3,
  };
}
