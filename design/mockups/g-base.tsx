/** @jsx createElement */
import { Group, Image as ImageLayer, createElement } from "@nmmty/lazycanvas";
import { Filters } from "@nmmty/lazycanvas";
import { acrylic } from "@nmmty/lazycanvas/effects";
import { type Mockup, avatarBuffer, box, caption, clip, cover, duration, fmt, glyph, mask, rule, sample as s, text } from "./kit";
import { type Theme, rgba } from "./theme";

/**
 * The base layout: one minimal design whose every colour comes from a Theme, which in turn comes from the
 * four colours, the text colour and the picture a member can already set. Layout never depends on colour,
 * so any choice of colours gives a card that is arranged the same way and stays readable.
 */
const NAME = "Geist600";
const BODY = "Geist400";
const LABEL = "Geist500";
const NUM = "Geist300";
const STRONG = "Geist500";
const MONO = "GeistMono500";

/** What a member put on the icon grid of the profile: a name and a cell (column 0-2, row 0-3). */
export const sampleIcons = [
  { glyph: "star", pos: [0, 0] },
  { glyph: "bolt", pos: [1, 0] },
  { glyph: "heart", pos: [2, 1] },
  { glyph: "moon", pos: [0, 2] },
  { glyph: "shield", pos: [1, 3] },
  { glyph: "trophy", pos: [2, 3] },
] as const;

/**
 * The page. A picture the member chose is dimmed as before. Without one, acrylic panels still need something
 * to blur, so the avatar is spread thin and heavily blurred under a veil of the page colour: it tints the
 * card with the avatar's colours without drawing attention to itself.
 */
const photo = async (t: Theme, w: number, h: number) => {
  if (t.picture) {
    return [
      <ImageLayer layout={{ position: "absolute", left: 0, top: 0, width: w, height: h }} size={{ width: w, height: h }} src={await cover(t.picture, w, h, 0.2)} />,
      box(0, 0, w, h, 0, { color: "#000000", opacity: t.dim / 100 }),
    ];
  }
  if (t.material === "flat") return [box(0, 0, w, h, 0, { color: t.bg })];
  const big = Math.max(w, h) * 1.3;
  return [
    box(0, 0, w, h, 0, { color: t.bg }),
    <ImageLayer
      layout={{ position: "absolute", left: (w - big) / 2, top: (h - big) / 2, width: big, height: big }}
      size={{ width: big, height: big }}
      src={avatarBuffer}
      filter={t.dark ? `${Filters.blur(42)} saturate(220%) brightness(55%)` : `${Filters.blur(42)} saturate(170%)`}
    />,
    box(0, 0, w, h, 0, { color: rgba(t.bg, t.dark ? 0.5 : 0.62) }),
  ];
};

const edge = (t: Theme) => ({ width: 1, color: rgba(t.ink, 0.13), align: "inside" as const });

/** A panel text sits on: acrylic, or (flat) a plain plate under a picture and nothing otherwise. */
const plate = (t: Theme, x: number, y: number, w: number, h: number, r = 24) => {
  if (t.material === "acrylic") {
    return [box(x, y, w, h, r, { effects: acrylic({ blur: 28, color: rgba(t.bg, 0.5), saturate: 130, noise: 0.035 }), stroke: edge(t) })];
  }
  return t.picture ? [box(x, y, w, h, r, { color: rgba(t.bg, 0.8) })] : [];
};

/** A small tile (an icon, a wallet): the third colour, as a lighter acrylic or a flat fill. */
const tile = (t: Theme, x: number, y: number, w: number, h: number, r: number) =>
  t.material === "acrylic"
    ? box(x, y, w, h, r, { effects: acrylic({ blur: 18, color: rgba(t.surface, 0.62), saturate: 120, noise: 0.03 }), stroke: edge(t) })
    : box(x, y, w, h, r, { color: t.surface });

const picture = (x: number, y: number, size: number, r: number) => (
  <ImageLayer
    layout={{ position: "absolute", left: x, top: y, width: size, height: size }}
    size={{ width: size, height: size, radius: { all: r } }}
    src={avatarBuffer}
  />
);

const progress = (t: Theme, x: number, y: number, w: number, value: number, h = 4) => [
  box(x, y, w, h, h / 2, { color: t.line }),
  box(x, y, Math.max(h, w * value), h, h / 2, { color: t.accent }),
];

const row = (t: Theme, x: number, y: number, w: number, name: string, value: string) => [
  text(x, y, name, BODY, 17, { color: t.muted }),
  text(x + w, y, value, STRONG, 22, { align: "right", color: t.ink }),
  rule(x, y + 28, w, t.line),
];

export function cards(t: Theme): Record<"profile" | "rank" | "balance" | "levelup" | "marriage", Mockup> {
  const pct = s.xp / s.totalXp;

  const profile: Mockup = {
    width: 736,
    height: 560,
    async build() {
      const CELL = 44;
      const GAP = 10;
      const GX = 556;
      const GY = 316;
      const slots = Array.from({ length: 12 }, (_, i) => {
        const col = i % 3;
        const r = Math.floor(i / 3);
        const x = GX + col * (CELL + GAP);
        const y = GY + r * (CELL + GAP);
        const icon = sampleIcons.find((i2) => i2.pos[0] === col && i2.pos[1] === r);
        return icon
          ? [tile(t, x, y, CELL, CELL, 14), glyph(icon.glyph, x + 11, y + 11, 22, t.onSurface)]
          : [box(x + CELL / 2 - 2.5, y + CELL / 2 - 2.5, 5, 5, 2.5, { color: t.line })];
      }).flat();
      return (
        <Group layout={{ width: 736, height: 560 }}>
          {...await photo(t, 736, 560)}
          {...plate(t, 24, 24, 256, 512)}
          {...plate(t, 296, 24, 416, 512)}
          {picture(40, 40, 160, 34)}
          {text(40, 238, s.globalName, NAME, 30, { color: t.ink })}
          {text(40, 270, `@${s.username}`, BODY, 16, { color: t.muted })}
          {caption(40, 326, "Level", LABEL, 12, t.muted)}
          {text(40, 384, String(s.level), NUM, 72, { color: t.accent })}
          {...progress(t, 40, 438, 216, pct)}
          {text(40, 464, `${fmt(s.xp)} / ${fmt(s.totalXp)} XP`, BODY, 14, { color: t.muted })}
          {text(256, 464, `${Math.round(pct * 100)}%`, BODY, 14, { align: "right", color: t.muted })}
          {caption(320, 52, "Statistics", LABEL, 12, t.muted)}
          {...row(t, 320, 94, 368, "Rank", `#${s.rank}`)}
          {...row(t, 320, 148, 368, "Messages", fmt(s.messages))}
          {...row(t, 320, 202, 368, "Voice time", duration(s.voiceMs))}
          {caption(320, 284, "About", LABEL, 12, t.muted)}
          {text(320, 308, clip(s.bio, 100), BODY, 19, { baseline: "top", color: t.ink, wrap: { width: 200, height: 200, spacing: 1.45 } })}
          {caption(GX, 284, "Icons", LABEL, 12, t.muted)}
          {...slots}
          {mask(736, 560, 28)}
        </Group>
      );
    },
  };

  const rank: Mockup = {
    width: 736,
    height: 208,
    async build() {
      const col = (x: number, name: string, value: string, color = t.ink) => [
        caption(x, 124, name, LABEL, 11, t.muted),
        text(x, 150, value, STRONG, 21, { color }),
      ];
      return (
        <Group layout={{ width: 736, height: 208 }}>
          {...await photo(t, 736, 208)}
          {...plate(t, 16, 16, 704, 176)}
          {picture(32, 32, 144, 28)}
          {text(208, 58, s.globalName, NAME, 30, { color: t.ink })}
          {text(208, 90, `@${s.username}`, BODY, 16, { color: t.muted })}
          {text(704, 58, `${fmt(s.xp)} / ${fmt(s.totalXp)} XP`, BODY, 15, { align: "right", color: t.muted })}
          {...col(208, "Level", String(s.level), t.accent)}
          {...col(312, "Rank", `#${s.rank}`)}
          {...col(416, "Messages", fmt(s.messages))}
          {...col(552, "Voice", duration(s.voiceMs))}
          {...progress(t, 208, 176, 496, pct)}
          {mask(736, 208, 28)}
        </Group>
      );
    },
  };

  const balance: Mockup = {
    width: 430,
    height: 270,
    async build() {
      const money = (x: number, name: string, value: string) => [
        tile(t, x, 84, 170, 88, 18),
        caption(x + 20, 108, name, LABEL, 11, t.onSurface === t.ink ? t.muted : t.onSurface),
        text(x + 20, 144, value, STRONG, 30, { color: t.onSurface }),
      ];
      return (
        <Group layout={{ width: 430, height: 270 }}>
          {...await photo(t, 430, 270)}
          {text(32, 42, "Amelia", NAME, 18, { color: t.ink })}
          {box(104, 36, 7, 7, 3.5, { color: t.accent })}
          {...money(32, "Wallet", fmt(s.wallet))}
          {...money(228, "Bank", fmt(s.bank))}
          {text(32, 208, s.cardNumber, MONO, 19, { color: t.ink, letterSpacing: 1.5 })}
          {text(32, 238, s.globalName.toUpperCase(), LABEL, 12, { color: t.muted, letterSpacing: 1.6 })}
          {mask(430, 270, 28)}
        </Group>
      );
    },
  };

  const levelup: Mockup = {
    width: 400,
    height: 112,
    async build() {
      return (
        <Group layout={{ width: 400, height: 112 }}>
          {...await photo(t, 400, 112)}
          {...plate(t, 8, 8, 384, 96, 20)}
          {picture(28, 24, 64, 16)}
          {caption(116, 38, "Level up", LABEL, 12, t.muted)}
          {text(116, 76, String(s.level - 1), NUM, 30, { color: t.muted })}
          {rule(158, 76, 28, t.muted, 1.5)}
          {text(206, 74, String(s.level), STRONG, 52, { color: t.accent })}
          {mask(400, 112, 28)}
        </Group>
      );
    },
  };

  const marriage: Mockup = {
    width: 736,
    height: 248,
    async build() {
      const mpct = s.milestone.have / s.milestone.need;
      const person = (x: number, align: "left" | "right", name: string, user: string) => [
        picture(align === "left" ? x : x - 80, 28, 80, 20),
        text(align === "left" ? x + 100 : x - 100, 54, name, NAME, 24, { align, color: t.ink }),
        text(align === "left" ? x + 100 : x - 100, 84, `@${user}`, BODY, 15, { align, color: t.muted }),
      ];
      return (
        <Group layout={{ width: 736, height: 248 }}>
          {...await photo(t, 736, 248)}
          {...plate(t, 16, 16, 704, 216)}
          {...person(44, "left", s.globalName, s.username)}
          {...person(692, "right", s.partner.globalName, s.partner.username)}
          {rule(44, 128, 648, t.line)}
          {caption(44, 158, "Married", LABEL, 12, t.muted)}
          {text(368, 158, s.together, NUM, 34, { align: "center", color: t.accent })}
          {text(692, 158, `since ${s.since}`, BODY, 15, { align: "right", color: t.muted })}
          {...progress(t, 44, 196, 648, mpct)}
          {text(44, 218, s.milestone.label, BODY, 13, { color: t.muted })}
          {text(692, 218, `${s.milestone.have} / ${s.milestone.need}`, BODY, 13, { align: "right", color: t.muted })}
          {mask(736, 248, 28)}
        </Group>
      );
    },
  };

  return { profile, rank, balance, levelup, marriage };
}
