/** @jsx createElement */
import { Group, Image as ImageLayer, Path2D as Path2DLayer, createElement } from "@nmmty/lazycanvas";
import {
  type Mockup,
  avatarBuffer,
  box,
  clip,
  duration,
  fmt,
  glyph,
  linear,
  mask,
  sample as s,
  text,
} from "./kit";
import { Path2D } from "../../src/helpers/canvas/scene";

/**
 * Style C, "Pop": flat colour blocks, thick black outlines and hard offset shadows, stickers tilted a few
 * degrees. Loud on purpose, easy to read at the size Discord shows it, and it needs no effects at all.
 */
const BLACK = "#14110f";
const CREAM = "#fff4dc";
const YELLOW = "#ffd23f";
const PINK = "#ff6b9d";
const BLUE = "#4cc9f0";
const LIME = "#b8f35c";
const VIOLET = "#a78bfa";
const BIG = "Geist900";
const BOLD = "Geist700";
const MID = "Geist600";

/** A block with an outline and the hard shadow that makes it look like a sticker lying on the page. */
function block(x: number, y: number, w: number, h: number, r: number, color: any, shadow = 6, stroke = 3.5, tilt = 0) {
  const transform = tilt ? { rotate: tilt, origin: "center" as const } : undefined;
  return [
    shadow
      ? box(x + shadow, y + shadow, w, h, r, { color: BLACK, transform })
      : null,
    box(x, y, w, h, r, { color, stroke: { width: stroke, color: BLACK, align: "inside" }, transform }),
  ].filter(Boolean) as any[];
}

/** The page: cream with a corner of halftone dots in the colour of the card. */
function page(w: number, h: number, dots: string) {
  const layers: any[] = [box(0, 0, w, h, 0, { color: CREAM })];
  const step = 16;
  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 14; col++) {
      const size = Math.max(0, 7 - (row + col) * 0.55);
      if (size < 1) continue;
      layers.push(box(w - 20 - col * step - size, 14 + row * step, size * 2, size * 2, size, { color: dots, opacity: 0.9 }));
    }
  }
  return layers;
}

const avatar = (x: number, y: number, size: number, backdrop: string, shadow = 7) => [
  box(x + shadow, y + shadow, size, size, size / 2, { color: BLACK }),
  box(x, y, size, size, size / 2, { color: backdrop, stroke: { width: 4, color: BLACK, align: "inside" } }),
  <ImageLayer
    layout={{ position: "absolute", left: x + 7, top: y + 7, width: size - 14, height: size - 14 }}
    size={{ width: size - 14, height: size - 14, radius: { all: (size - 14) / 2 } }}
    src={avatarBuffer}
    stroke={{ width: 3.5, color: BLACK, align: "outside" }}
  />,
];

const sticker = (x: number, y: number, w: number, label: string, color: string, size = 20, tilt = -3) => [
  ...block(x, y, w, 40, 20, color, 4, 3, tilt),
  text(x + w / 2, y + 21, label, BIG, size, { align: "center", color: BLACK, ...(tilt ? {} : {}) }),
];

/** A chunky bar with tick marks, filled in a flat colour. */
const bar = (x: number, y: number, w: number, h: number, progress: number, color: string) => [
  box(x + 4, y + 4, w, h, h / 2, { color: BLACK }),
  box(x, y, w, h, h / 2, { color: "#ffffff", stroke: { width: 3.5, color: BLACK, align: "inside" } }),
  box(x + 3.5, y + 3.5, Math.max(h - 7, (w - 7) * progress), h - 7, (h - 7) / 2, { color, stroke: { width: 2.5, color: BLACK, align: "inside" } }),
];

const stat = (x: number, y: number, w: number, name: string, value: string, icon: "trophy" | "chat" | "mic", color: string, tilt = 0) => [
  ...block(x, y, w, 108, 22, color, 6, 3.5, tilt),
  glyph(icon, x + 20, y + 18, 24, BLACK),
  text(x + 54, y + 30, name.toUpperCase(), BOLD, 16, { color: BLACK, opacity: 0.8 }),
  text(x + 20, y + 74, value, BIG, 36, { color: BLACK }),
];

export const profile: Mockup = {
  width: 736,
  height: 736,
  async build() {
    return (
      <Group layout={{ width: 736, height: 736 }}>
        {...page(736, 736, PINK)}
        {...block(24, 24, 688, 240, 34, YELLOW, 8)}
        {...avatar(52, 52, 160, PINK)}
        {text(244, 88, s.globalName, BIG, 50, { color: BLACK })}
        {text(244, 128, `@${s.username}`, MID, 22, { color: BLACK, opacity: 0.65 })}
        {...sticker(244, 148, 138, `LEVEL ${s.level}`, PINK, 19, -3)}
        {text(686, 168, `${fmt(s.xp)} / ${fmt(s.totalXp)} XP`, BOLD, 19, { align: "right", color: BLACK })}
        {...bar(244, 204, 442, 36, s.xp / s.totalXp, LIME)}
        {...stat(24, 290, 214, "Rank", `#${s.rank}`, "trophy", BLUE, -1.5)}
        {...stat(261, 290, 214, "Messages", fmt(s.messages), "chat", LIME, 1)}
        {...stat(498, 290, 214, "Voice", duration(s.voiceMs), "mic", PINK, -1)}
        {...block(24, 430, 440, 280, 30, "#ffffff", 8)}
        {...sticker(48, 412, 120, "ABOUT", VIOLET, 18, -4)}
        {text(52, 480, clip(s.bio, 140), MID, 25, { baseline: "top", color: BLACK, wrap: { width: 384, height: 200, spacing: 1.3 } })}
        {...block(488, 430, 224, 280, 30, LIME, 8)}
        {...sticker(512, 412, 128, "BADGES", YELLOW, 18, 3)}
        {...(["star", "bolt", "flame", "heart", "moon", "shield", "trophy", "star", "bolt"] as const).flatMap((g, i) => {
          const bx = 512 + (i % 3) * 64;
          const by = 484 + Math.floor(i / 3) * 70;
          const on = i < 6;
          return [
            ...block(bx, by, 56, 56, 16, on ? [PINK, YELLOW, BLUE][i % 3] : "#ffffff", on ? 4 : 0, 3),
            glyph(g, bx + 14, by + 14, 28, on ? BLACK : "rgba(20,17,15,0.25)"),
          ];
        })}
        {mask(736, 736, 0)}
      </Group>
    );
  },
};

export const rank: Mockup = {
  width: 736,
  height: 260,
  async build() {
    return (
      <Group layout={{ width: 736, height: 260 }}>
        {...page(736, 260, BLUE)}
        {...block(14, 14, 700, 226, 34, YELLOW, 8)}
        {...avatar(40, 44, 142, PINK, 6)}
        {text(212, 66, s.globalName, BIG, 40, { color: BLACK })}
        {text(212, 100, `@${s.username}`, MID, 19, { color: BLACK, opacity: 0.65 })}
        {...block(580, 30, 118, 94, 22, "#ffffff", 5, 3.5, 3)}
        {text(639, 58, "RANK", BOLD, 15, { align: "center", color: BLACK, opacity: 0.7 })}
        {text(639, 96, `#${s.rank}`, BIG, 42, { align: "center", color: BLACK })}
        {...sticker(212, 122, 132, `LEVEL ${s.level}`, PINK, 18, -3)}
        {...block(362, 124, 108, 36, 18, "#ffffff", 3, 3)}
        {glyph("chat", 376, 132, 20, BLACK)}
        {text(404, 143, fmt(s.messages), BOLD, 16, { color: BLACK })}
        {...block(484, 124, 130, 36, 18, "#ffffff", 3, 3)}
        {glyph("mic", 498, 132, 20, BLACK)}
        {text(526, 143, duration(s.voiceMs), BOLD, 16, { color: BLACK })}
        {...bar(212, 180, 486, 34, s.xp / s.totalXp, LIME)}
        {text(690, 198, `${fmt(s.xp)} / ${fmt(s.totalXp)} XP`, BOLD, 16, { align: "right", color: BLACK })}
        {mask(736, 260, 0)}
      </Group>
    );
  },
};

export const balance: Mockup = {
  width: 430,
  height: 270,
  async build() {
    return (
      <Group layout={{ width: 430, height: 270 }}>
        {...page(430, 270, PINK)}
        {...block(12, 12, 400, 240, 30, BLUE, 8)}
        {...block(34, 34, 62, 46, 10, YELLOW, 3, 3)}
        {box(34, 52, 62, 3, 0, { color: BLACK })}
        {box(34, 62, 62, 3, 0, { color: BLACK })}
        {box(58, 34, 3, 46, 0, { color: BLACK })}
        {...sticker(262, 34, 132, "AMELIA BANK", YELLOW, 14, 3)}
        {...block(32, 100, 168, 62, 16, "#ffffff", 4, 3)}
        {text(46, 118, "WALLET", BOLD, 12, { color: BLACK, opacity: 0.6 })}
        {glyph("coin", 44, 126, 24, BLACK)}
        {text(76, 144, fmt(s.wallet), BIG, 25, { color: BLACK })}
        {...block(218, 100, 176, 62, 16, "#ffffff", 4, 3)}
        {text(232, 118, "BANK", BOLD, 12, { color: BLACK, opacity: 0.6 })}
        {glyph("coin", 230, 126, 24, BLACK)}
        {text(262, 144, fmt(s.bank), BIG, 25, { color: BLACK })}
        {text(34, 192, s.cardNumber, "GeistMono700", 25, { color: BLACK })}
        {text(34, 230, s.globalName.toUpperCase(), BIG, 17, { color: BLACK })}
        {box(334, 204, 38, 38, 19, { color: PINK, stroke: { width: 3, color: BLACK, align: "inside" } })}
        {box(354, 204, 38, 38, 19, { color: YELLOW, stroke: { width: 3, color: BLACK, align: "inside" } })}
        {mask(430, 270, 0)}
      </Group>
    );
  },
};

export const levelup: Mockup = {
  width: 400,
  height: 120,
  async build() {
    return (
      <Group layout={{ width: 400, height: 120 }}>
        {...page(400, 120, BLUE)}
        {...block(8, 8, 380, 100, 28, YELLOW, 6)}
        {...block(28, 28, 60, 60, 18, "#ffffff", 4, 3, -4)}
        {text(58, 59, String(s.level - 1), BIG, 32, { align: "center", color: BLACK, opacity: 0.5 })}
        {glyph("arrow", 98, 44, 32, BLACK)}
        {...block(138, 20, 78, 78, 22, PINK, 5, 3.5, 4)}
        {text(177, 60, String(s.level), BIG, 44, { align: "center", color: BLACK })}
        {text(236, 46, "LEVEL", BOLD, 16, { color: BLACK, opacity: 0.7 })}
        {text(236, 74, "UP!", BIG, 32, { color: BLACK })}
        {...avatar(312, 30, 56, LIME, 4)}
        {mask(400, 120, 0)}
      </Group>
    );
  },
};

export const marriage: Mockup = {
  width: 736,
  height: 300,
  async build() {
    const person = (x: number, name: string, user: string, color: string) => [
      ...avatar(x, 34, 120, color, 6),
      text(x + 60, 182, name, BIG, 25, { align: "center", color: BLACK }),
      text(x + 60, 210, `@${user}`, MID, 15, { align: "center", color: BLACK, opacity: 0.65 }),
    ];
    return (
      <Group layout={{ width: 736, height: 300 }}>
        {...page(736, 300, PINK)}
        {...block(14, 14, 704, 272, 36, YELLOW, 8)}
        {...person(54, s.globalName, s.username, BLUE)}
        {...person(562, s.partner.globalName, s.partner.username, LIME)}
        {...block(310, 24, 116, 108, 54, PINK, 6, 3.5, -4)}
        {glyph("heart", 340, 48, 56, BLACK)}
        {text(368, 154, "Married!", BIG, 30, { align: "center", color: BLACK })}
        {text(368, 182, `Since ${s.since}`, MID, 16, { align: "center", color: BLACK, opacity: 0.7 })}
        {...sticker(298, 198, 140, s.together, "#ffffff", 16, 2)}
        {...bar(34, 256, 668, 20, s.milestone.have / s.milestone.need, PINK)}
        {text(36, 245, s.milestone.label, BOLD, 13, { color: BLACK })}
        {text(700, 245, `${s.milestone.have} / ${s.milestone.need}`, BOLD, 13, { align: "right", color: BLACK })}
        {mask(736, 300, 0)}
      </Group>
    );
  },
};
