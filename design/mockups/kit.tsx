/** @jsx createElement */
import { Fonts } from "@nmmty/lazycanvas/fonts";
import { Gradient, Morph, Text, FontWeight, createElement } from "@nmmty/lazycanvas";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import fs from "node:fs";
import path from "node:path";
import { canvasAdapter } from "../../src/helpers/canvas/scene";

/**
 * The bundled Geist registers every weight under one family and @napi-rs/canvas then draws all of
 * them in the heaviest cut, so each weight gets a family of its own: `Geist400`, `Geist700`, ...
 */
for (const [family, weights] of Object.entries(Fonts)) {
  for (const [weight, data] of Object.entries(weights)) {
    const base64 = typeof data === "string" ? data : Buffer.from(data).toString("base64");
    canvasAdapter.fonts.register(base64, `${family}${weight}`);
  }
}
const FONT_DIR = path.resolve(__dirname, "../fonts");
canvasAdapter.fonts.registerFromPath(path.join(FONT_DIR, "PT_Serif-Web-Regular.ttf"), "Serif");
canvasAdapter.fonts.registerFromPath(path.join(FONT_DIR, "PT_Serif-Web-Italic.ttf"), "SerifItalic");
canvasAdapter.fonts.registerFromPath(path.join(FONT_DIR, "PT_Serif-Web-Bold.ttf"), "SerifBold");

export const avatarBuffer = fs.readFileSync(path.resolve(__dirname, "../avatar.jpg"));

/** The same sample member on every card, so the styles can be compared side by side. */
export const sample = {
  globalName: "Dispersion",
  username: "hitomihiumi",
  level: 15,
  xp: 650,
  totalXp: 1250,
  rank: 5,
  messages: 2504,
  voiceMs: 3600000 * 14 + 60000 * 25,
  wallet: 12500,
  bank: 50000,
  currency: "🪙",
  cardNumber: "1259 2130 5844 7783",
  bio: "Writes the bot, drinks too much coffee and pets every cat in the server.",
  partner: { globalName: "Mayari", username: "dime0w" },
  since: "11 Dec 2026",
  together: "1y 2mo 3d",
  milestone: { have: 412, need: 500, label: "Next milestone: 500 days" },
};

export const fmt = (n: number) => n.toLocaleString("en-US").replace(/,/g, " ");
export const duration = (ms: number) => {
  const m = Math.floor(ms / 60000);
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};

/** Picture cut to a box as `cover` does it, optionally pre-darkened; cards get uploads cut like this. */
export async function cover(buffer: Buffer, width: number, height: number, focusY = 0.3): Promise<Buffer> {
  const img = await loadImage(buffer);
  const scale = Math.max(width / img.width, height / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, (width - w) / 2, (height - h) * focusY, w, h);
  return canvas.toBuffer("image/png");
}

type Pos = { x: number; y: number };
export const linear = (from: Pos, to: Pos, ...stops: Array<[number, string]>) =>
  new Gradient()
    .setType("linear")
    .setPoints(from, to)
    .setStops(...stops.map(([offset, color]) => ({ offset, color })));

export const radial = (c: Pos, r: number, ...stops: Array<[number, string]>) =>
  new Gradient()
    .setType("radial")
    .setPoints({ x: c.x, y: c.y }, { x: c.x, y: c.y + r })
    .setStops(...stops.map(([offset, color]) => ({ offset, color })));

/** A rounded box at a place. Everything in the mockups is placed this way, in pixels. */
export function box(
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number | { leftTop?: number; rightTop?: number; leftBottom?: number; rightBottom?: number },
  props: Record<string, any> = {},
) {
  return (
    <Morph
      layout={{ position: "absolute", left: x, top: y, width: w, height: h }}
      size={{ width: w, height: h, radius: typeof radius === "number" ? { all: radius } : radius }}
      {...props}
    />
  );
}

export interface TextOptions {
  align?: "left" | "center" | "right";
  baseline?: "top" | "middle" | "bottom" | "alphabetic";
  color?: any;
  opacity?: number;
  shadow?: { color: string; blur: number; offsetX?: number; offsetY?: number };
  effects?: any[];
  letterSpacing?: number;
  /** Wraps the text inside a box of this size. */
  wrap?: { width: number; height: number; spacing?: number };
}

export function text(x: number, y: number, value: string, family: string, size: number, options: TextOptions = {}) {
  return (
    <Text
      position={{ x, y }}
      text={value}
      font={{ family, size, weight: FontWeight.Regular }}
      align={options.align ?? "left"}
      baseline={options.baseline ?? "middle"}
      color={options.color ?? "#ffffff"}
      opacity={options.opacity}
      shadow={options.shadow}
      effects={options.effects}
      letterSpacing={options.letterSpacing}
      multiline={options.wrap ? { enabled: true, spacing: options.wrap.spacing ?? 6 } : undefined}
      size={options.wrap ? { width: options.wrap.width, height: options.wrap.height } : undefined}
    />
  );
}

/** Cuts a long line to what fits, with an ellipsis. */
export const clip = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

export interface Mockup {
  width: number;
  height: number;
  /** Builds the layers; async because backgrounds are cut to size first. */
  build(): Promise<any>;
}

import { Path2D as Path2DLayer } from "@nmmty/lazycanvas";
import { Path2D } from "../../src/helpers/canvas/scene";

/** Material-style glyphs on a 24 × 24 grid, so every style shares the same icons. */
export const GLYPHS = {
  heart: "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z",
  star: "M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z",
  mic: "M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.91-3c-.49 0-.9.36-.98.85C16.52 14.2 14.47 16 12 16s-4.52-1.8-4.93-4.15a.998.998 0 0 0-.98-.85c-.61 0-1.09.54-1 1.14.49 3 2.89 5.35 5.91 5.78V20c0 .55.45 1 1 1s1-.45 1-1v-2.08a6.993 6.993 0 0 0 5.91-5.78c.1-.6-.39-1.14-1-1.14z",
  chat: "M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z",
  trophy: "M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.1c1.63-.33 2.98-1.46 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z",
  bolt: "M7 2v11h3v9l7-12h-4l4-8z",
  arrow: "M4 11h12.17l-5.59-5.59L12 4l8 8-8 8-1.41-1.41L16.17 13H4z",
  coin: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 3.2a6.8 6.8 0 1 1 0 13.6 6.8 6.8 0 0 1 0-13.6zM11 8v1.1c-1.3.2-2.1 1-2.1 2 0 1.2.9 1.7 2.4 2.1 1 .3 1.3.5 1.3.9 0 .4-.4.7-1.1.7-.7 0-1.2-.3-1.3-.9H8.8c.1 1.1.9 1.9 2.2 2.1V17h1.5v-1.1c1.4-.2 2.2-1 2.2-2.1 0-1.3-1-1.8-2.5-2.2-.9-.3-1.2-.5-1.2-.8 0-.4.4-.6 1-.6.6 0 1 .3 1.1.8h1.5c-.1-1-.8-1.7-2-1.9V8H11z",
  shield: "M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z",
  moon: "M12.43 2.3c-2.38-.59-4.68-.27-6.63.64-.35.16-.41.64-.1.86C8.3 5.6 10 8.6 10 12c0 3.4-1.7 6.4-4.3 8.2-.32.22-.25.7.1.86 1.28.6 2.71.94 4.2.94 5.52 0 10-4.48 10-10 0-4.67-3.2-8.6-7.57-9.7z",
  flame: "M13.5.67s.74 2.65.74 4.8c0 2.06-1.35 3.73-3.41 3.73-2.07 0-3.63-1.67-3.63-3.73l.03-.36C5.21 7.51 4 10.62 4 14c0 4.42 3.58 8 8 8s8-3.58 8-8C20 8.61 17.41 3.8 13.5.67zM11.71 19c-1.78 0-3.22-1.4-3.22-3.14 0-1.62 1.05-2.76 2.81-3.12 1.77-.36 3.6-1.21 4.62-2.58.39 1.29.59 2.65.59 4.04 0 2.65-2.15 4.8-4.8 4.8z",
};

/** A glyph with its top-left corner at (x, y), `size` pixels wide. */
export function glyph(name: keyof typeof GLYPHS, x: number, y: number, size: number, color: any, opacity = 1) {
  const scale = size / 24;
  return (
    <Path2DLayer
      path2D={new Path2D(GLYPHS[name])}
      transform={{ scale: { x: scale, y: scale }, translate: { x, y } }}
      color={color}
      opacity={opacity}
    />
  );
}

/** A mask for the end of a card: keeps what was drawn inside the rounded corners. */
export const mask = (w: number, h: number, radius: number) =>
  box(0, 0, w, h, radius, { color: "#ffffff", globalComposite: "destination-in" });

/** A one pixel rule. */
export const rule = (x: number, y: number, w: number, color: string, thickness = 1) => box(x, y, w, thickness, 0, { color });

/** A small upper-case label, the only place the styles use letter spacing. */
export const caption = (x: number, y: number, value: string, family: string, size: number, color: string, align: "left" | "center" | "right" = "left") =>
  text(x, y, value.toUpperCase(), family, size, { color, align, letterSpacing: size * 0.12 });

/** The part of a picture shown in a box of its own, for the styles that use the photo as a block. */
export { cover as cropped };
