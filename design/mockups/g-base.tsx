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

/** The spacing every card is built on, in pixels: the margin around panels, the padding inside them, the gap between them. */
const MARGIN = 20;
const PAD = 28;
const GAP = 16;

export function cards(t: Theme): Record<"profile" | "rank" | "balance" | "levelup" | "marriage", Mockup> {
  const pct = s.xp / s.totalXp;

  const profile: Mockup = {
    width: 736,
    height: 572,
    async build() {
      const W = 736;
      const H = 572;
      const panelH = H - MARGIN * 2;
      const leftW = 248;
      const rightX = MARGIN + leftW + GAP;
      const rightW = W - MARGIN - rightX;
      const lx = MARGIN + PAD; // left content edge
      const lw = leftW - PAD * 2;
      const rx = rightX + PAD; // right content edge
      const rw = rightW - PAD * 2;
      const CELL = 44;
      const SLOT_GAP = 10;
      const gridW = CELL * 3 + SLOT_GAP * 2;
      const gx = rx + rw - gridW;
      const gy = MARGIN + 276;
      const slots = Array.from({ length: 12 }, (_, i) => {
        const col = i % 3;
        const r = Math.floor(i / 3);
        const x = gx + col * (CELL + SLOT_GAP);
        const y = gy + r * (CELL + SLOT_GAP);
        const icon = sampleIcons.find((i2) => i2.pos[0] === col && i2.pos[1] === r);
        return icon
          ? [tile(t, x, y, CELL, CELL, 14), glyph(icon.glyph, x + 11, y + 11, 22, t.onSurface)]
          : [box(x + CELL / 2 - 2.5, y + CELL / 2 - 2.5, 5, 5, 2.5, { color: t.line })];
      }).flat();
      return (
        <Group layout={{ width: W, height: H }}>
          {...await photo(t, W, H)}
          {...plate(t, MARGIN, MARGIN, leftW, panelH)}
          {...plate(t, rightX, MARGIN, rightW, panelH)}
          {picture(lx, MARGIN + PAD, lw, 38)}
          {text(lx, MARGIN + PAD + lw + 38, s.globalName, NAME, 30, { color: t.ink })}
          {text(lx, MARGIN + PAD + lw + 70, `@${s.username}`, BODY, 16, { color: t.muted })}
          {caption(lx, 396, "Level", LABEL, 12, t.muted)}
          {text(lx, 444, String(s.level), NUM, 72, { color: t.accent })}
          {...progress(t, lx, 488, lw, pct)}
          {text(lx, 514, `${fmt(s.xp)} / ${fmt(s.totalXp)} XP`, BODY, 14, { color: t.muted })}
          {text(lx + lw, 514, `${Math.round(pct * 100)}%`, BODY, 14, { align: "right", color: t.muted })}
          {caption(rx, MARGIN + PAD + 4, "Statistics", LABEL, 12, t.muted)}
          {...row(t, rx, MARGIN + PAD + 48, rw, "Rank", `#${s.rank}`)}
          {...row(t, rx, MARGIN + PAD + 102, rw, "Messages", fmt(s.messages))}
          {...row(t, rx, MARGIN + PAD + 156, rw, "Voice time", duration(s.voiceMs))}
          {caption(rx, MARGIN + 242, "About", LABEL, 12, t.muted)}
          {text(rx, MARGIN + 270, clip(s.bio, 100), BODY, 19, { baseline: "top", color: t.ink, wrap: { width: rw - gridW - PAD, height: 220, spacing: 1.45 } })}
          {caption(gx, MARGIN + 242, "Icons", LABEL, 12, t.muted)}
          {...slots}
          {mask(W, H, 28)}
        </Group>
      );
    },
  };

  const rank: Mockup = {
    width: 736,
    height: 232,
    async build() {
      const AV = 144;
      const x0 = MARGIN + PAD; // 48
      const tx = x0 + AV + PAD; // text column
      const right = 736 - MARGIN - PAD;
      const top = MARGIN + PAD - 8; // the panel is 8px tighter on top and bottom than the sides
      const col = (x: number, name: string, value: string, color = t.ink) => [
        caption(x, top + 84, name, LABEL, 11, t.muted),
        text(x, top + 108, value, STRONG, 21, { color }),
      ];
      return (
        <Group layout={{ width: 736, height: 232 }}>
          {...await photo(t, 736, 232)}
          {...plate(t, 16, 16, 704, 200)}
          {picture(x0, top, AV, 28)}
          {text(tx, top + 16, s.globalName, NAME, 30, { color: t.ink })}
          {text(tx, top + 48, `@${s.username}`, BODY, 16, { color: t.muted })}
          {text(right, top + 16, `${fmt(s.xp)} / ${fmt(s.totalXp)} XP`, BODY, 15, { align: "right", color: t.muted })}
          {...col(tx, "Level", String(s.level), t.accent)}
          {...col(tx + 104, "Rank", `#${s.rank}`)}
          {...col(tx + 208, "Messages", fmt(s.messages))}
          {...col(tx + 344, "Voice", duration(s.voiceMs))}
          {...progress(t, tx, top + AV - 4, right - tx, pct)}
          {mask(736, 232, 28)}
        </Group>
      );
    },
  };

  const balance: Mockup = {
    width: 520,
    height: 284,
    async build() {
      const W = 520;
      const x0 = MARGIN + PAD - 4; // 44: the panel is a little tighter than the profile's
      const x1 = W - x0;
      const total = s.wallet + s.bank;
      const wallet = s.wallet / total;
      const barW = x1 - x0;
      const walletW = Math.max(6, Math.round(barW * wallet) - 2);
      const legend = (x: number, dot: string, name: string, amount: string) => [
        box(x, 236, 8, 8, 4, { color: dot }),
        text(x + 18, 240, name, BODY, 15, { color: t.muted }),
        text(x + 86, 240, amount, STRONG, 16, { color: t.ink }),
      ];
      return (
        <Group layout={{ width: W, height: 284 }}>
          {...await photo(t, W, 284)}
          {...plate(t, 16, 16, W - 32, 252)}
          {picture(x0, 44, 44, 12)}
          {text(x0 + 58, 54, s.globalName, NAME, 17, { color: t.ink })}
          {text(x0 + 58, 76, "Balance", BODY, 14, { color: t.muted })}
          {text(x1, 54, s.cardNumber, "GeistMono400", 13, { align: "right", color: t.muted, letterSpacing: 1 })}
          {caption(x0, 124, "Total", LABEL, 12, t.muted)}
          {box(x0, 143, 40, 40, 20, { stroke: { width: 3.5, color: t.accent, align: "inside" } })}
          {box(x0 + 12, 155, 16, 16, 8, { color: t.accent })}
          {text(x0 + 54, 164, fmt(total), NUM, 64, { color: t.ink })}
          {box(x0, 206, walletW, 8, 4, { color: t.accent })}
          {box(x0 + walletW + 3, 206, barW - walletW - 3, 8, 4, { color: t.muted })}
          {...legend(x0, t.accent, "Wallet", fmt(s.wallet))}
          {...legend(x0 + barW / 2 + 8, t.muted, "Bank", fmt(s.bank))}
          {mask(W, 284, 28)}
        </Group>
      );
    },
  };

  const levelup: Mockup = {
    width: 400,
    height: 120,
    async build() {
      const x0 = 36;
      return (
        <Group layout={{ width: 400, height: 120 }}>
          {...await photo(t, 400, 120)}
          {...plate(t, 12, 12, 376, 96, 22)}
          {picture(x0, 32, 56, 16)}
          {caption(x0 + 56 + 24, 44, "Level up", LABEL, 12, t.muted)}
          {text(x0 + 56 + 24, 82, String(s.level - 1), NUM, 30, { color: t.muted })}
          {rule(x0 + 56 + 24 + 42, 82, 28, t.muted, 1.5)}
          {text(x0 + 56 + 24 + 90, 80, String(s.level), STRONG, 52, { color: t.accent })}
          {mask(400, 120, 28)}
        </Group>
      );
    },
  };

  const marriage: Mockup = {
    width: 736,
    height: 292,
    async build() {
      const mpct = s.milestone.have / s.milestone.need;
      const x0 = MARGIN + PAD;
      const x1 = 736 - MARGIN - PAD;
      const AV = 84;
      const person = (align: "left" | "right", name: string, user: string) => [
        picture(align === "left" ? x0 : x1 - AV, 48, AV, 22),
        text(align === "left" ? x0 + AV + 20 : x1 - AV - 20, 72, name, NAME, 24, { align, color: t.ink }),
        text(align === "left" ? x0 + AV + 20 : x1 - AV - 20, 102, `@${user}`, BODY, 15, { align, color: t.muted }),
      ];
      return (
        <Group layout={{ width: 736, height: 292 }}>
          {...await photo(t, 736, 292)}
          {...plate(t, 16, 16, 704, 260)}
          {...person("left", s.globalName, s.username)}
          {...person("right", s.partner.globalName, s.partner.username)}
          {rule(x0, 156, x1 - x0, t.line)}
          {caption(x0, 188, "Married", LABEL, 12, t.muted)}
          {text(368, 188, s.together, NUM, 34, { align: "center", color: t.accent })}
          {text(x1, 188, `since ${s.since}`, BODY, 15, { align: "right", color: t.muted })}
          {...progress(t, x0, 226, x1 - x0, mpct)}
          {text(x0, 250, s.milestone.label, BODY, 13, { color: t.muted })}
          {text(x1, 250, `${s.milestone.have} / ${s.milestone.need}`, BODY, 13, { align: "right", color: t.muted })}
          {mask(736, 292, 28)}
        </Group>
      );
    },
  };

  return { profile, rank, balance, levelup, marriage };
}
