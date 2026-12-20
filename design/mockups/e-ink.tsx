/** @jsx createElement */
import { Group, Image as ImageLayer, createElement } from "@nmmty/lazycanvas";
import {
  type Mockup,
  avatarBuffer,
  box,
  caption,
  clip,
  duration,
  fmt,
  glyph,
  mask,
  rule,
  sample as s,
  text,
} from "./kit";

/**
 * Style E, "Ink": near-black with one sand accent. Information is laid out as a ledger (a label on
 * the left, the figure on the right, a hairline between rows) instead of as tiles.
 */
const BG = "#0e0e10";
const SURFACE = "#151518";
const FG = "#ececea";
const MUTED = "#76767e";
const LINE = "#26262b";
const SAND = "#d8c7a3";
const NAME = "Geist600";
const BODY = "Geist400";
const LABEL = "Geist500";
const NUM = "Geist300";
const STRONG = "Geist500";

const page = (w: number, h: number) => box(0, 0, w, h, 0, { color: BG });
const surface = (x: number, y: number, w: number, h: number, r = 22) =>
  box(x, y, w, h, r, { color: SURFACE, stroke: { width: 1, color: LINE, align: "inside" } });

const picture = (x: number, y: number, size: number, radius: number) => (
  <ImageLayer
    layout={{ position: "absolute", left: x, top: y, width: size, height: size }}
    size={{ width: size, height: size, radius: { all: radius } }}
    src={avatarBuffer}
  />
);

const progress = (x: number, y: number, w: number, value: number, h = 3) => [
  box(x, y, w, h, h / 2, { color: LINE }),
  box(x, y, Math.max(h, w * value), h, h / 2, { color: SAND }),
];

/** One row of the ledger. */
const row = (x: number, y: number, w: number, name: string, value: string) => [
  text(x, y, name, BODY, 17, { color: MUTED }),
  text(x + w, y, value, STRONG, 22, { align: "right", color: FG }),
  rule(x, y + 28, w, LINE),
];

export const profile: Mockup = {
  width: 736,
  height: 560,
  async build() {
    const pct = s.xp / s.totalXp;
    return (
      <Group layout={{ width: 736, height: 560 }}>
        {page(736, 560)}
        {surface(24, 24, 256, 512)}
        {picture(52, 52, 200, 26)}
        {text(52, 296, s.globalName, NAME, 28, { color: FG })}
        {text(52, 328, `@${s.username}`, BODY, 16, { color: MUTED })}
        {rule(52, 362, 200, LINE)}
        {caption(52, 394, "Level", LABEL, 12, MUTED)}
        {text(252, 394, String(s.level), NUM, 56, { align: "right", color: SAND, baseline: "middle" })}
        {...progress(52, 440, 200, pct)}
        {text(52, 466, `${fmt(s.xp)} / ${fmt(s.totalXp)} XP`, BODY, 14, { color: MUTED })}
        {text(252, 466, `${Math.round(pct * 100)}%`, BODY, 14, { align: "right", color: MUTED })}
        {caption(312, 50, "Statistics", LABEL, 12, MUTED)}
        {...row(312, 94, 400, "Rank", `#${s.rank}`)}
        {...row(312, 148, 400, "Messages", fmt(s.messages))}
        {...row(312, 202, 400, "Voice time", duration(s.voiceMs))}
        {caption(312, 276, "About", LABEL, 12, MUTED)}
        {text(312, 300, clip(s.bio, 110), BODY, 21, { baseline: "top", color: FG, wrap: { width: 400, height: 110, spacing: 1.45 } })}
        {caption(312, 438, "Badges", LABEL, 12, MUTED)}
        {...(["star", "bolt", "heart", "moon", "shield", "trophy"] as const).flatMap((g, i) => {
          const bx = 312 + i * 62;
          const on = i < 4;
          return [
            box(bx, 462, 48, 48, 14, { stroke: { width: 1.2, color: on ? MUTED : LINE, align: "inside" } }),
            glyph(g, bx + 13, 475, 22, on ? SAND : LINE),
          ];
        })}
        {mask(736, 560, 28)}
      </Group>
    );
  },
};

export const rank: Mockup = {
  width: 736,
  height: 212,
  async build() {
    const pct = s.xp / s.totalXp;
    const col = (x: number, name: string, value: string) => [
      caption(x, 128, name, LABEL, 11, MUTED),
      text(x, 154, value, STRONG, 21, { color: FG }),
    ];
    return (
      <Group layout={{ width: 736, height: 212 }}>
        {page(736, 212)}
        {picture(32, 32, 148, 24)}
        {text(212, 56, s.globalName, NAME, 30, { color: FG })}
        {text(212, 88, `@${s.username}`, BODY, 16, { color: MUTED })}
        {...col(212, "Level", String(s.level))}
        {...col(316, "Rank", `#${s.rank}`)}
        {...col(420, "Messages", fmt(s.messages))}
        {...col(556, "Voice", duration(s.voiceMs))}
        {...progress(212, 184, 492, pct)}
        {text(704, 62, `${fmt(s.xp)} / ${fmt(s.totalXp)} XP`, "GeistMono400", 15, { align: "right", color: SAND })}
        {mask(736, 212, 28)}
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
        {box(0, 0, 430, 270, 0, { color: SAND })}
        {text(32, 40, "Amelia", NAME, 18, { color: "#17150f" })}
        {caption(32, 100, "Wallet", LABEL, 11, "#6b5f43")}
        {text(32, 136, fmt(s.wallet), STRONG, 38, { color: "#17150f" })}
        {caption(238, 100, "Bank", LABEL, 11, "#6b5f43")}
        {text(238, 136, fmt(s.bank), STRONG, 38, { color: "#17150f" })}
        {rule(32, 180, 366, "#b9a67c")}
        {text(32, 208, s.cardNumber, "GeistMono500", 19, { color: "#17150f", letterSpacing: 1.5 })}
        {text(32, 238, s.globalName.toUpperCase(), LABEL, 13, { color: "#6b5f43", letterSpacing: 1.6 })}
        {mask(430, 270, 28)}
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
        {box(0, 0, 400, 120, 0, { color: SURFACE })}
        {picture(28, 28, 64, 16)}
        {caption(116, 42, "Level up", LABEL, 12, MUTED)}
        {text(116, 80, String(s.level - 1), NUM, 30, { color: MUTED })}
        {rule(158, 80, 28, MUTED, 1.5)}
        {text(206, 78, String(s.level), STRONG, 52, { color: SAND })}
        {mask(400, 120, 28)}
      </Group>
    );
  },
};

export const marriage: Mockup = {
  width: 736,
  height: 264,
  async build() {
    const pct = s.milestone.have / s.milestone.need;
    const person = (x: number, align: "left" | "right", name: string, user: string) => [
      picture(align === "left" ? x : x - 80, 32, 80, 20),
      text(align === "left" ? x + 100 : x - 100, 58, name, NAME, 24, { align, color: FG }),
      text(align === "left" ? x + 100 : x - 100, 88, `@${user}`, BODY, 15, { align, color: MUTED }),
    ];
    return (
      <Group layout={{ width: 736, height: 264 }}>
        {box(0, 0, 736, 264, 0, { color: SURFACE })}
        {...person(44, "left", s.globalName, s.username)}
        {...person(692, "right", s.partner.globalName, s.partner.username)}
        {rule(44, 136, 648, LINE)}
        {caption(44, 168, "Married", LABEL, 12, MUTED)}
        {text(368, 168, s.together, NUM, 36, { align: "center", color: SAND })}
        {text(692, 168, `since ${s.since}`, BODY, 15, { align: "right", color: MUTED })}
        {...progress(44, 208, 648, pct)}
        {text(44, 234, s.milestone.label, BODY, 13, { color: MUTED })}
        {text(692, 234, `${s.milestone.have} / ${s.milestone.need}`, BODY, 13, { align: "right", color: MUTED })}
        {mask(736, 264, 28)}
      </Group>
    );
  },
};
