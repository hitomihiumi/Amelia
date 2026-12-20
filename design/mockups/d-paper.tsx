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
 * Style D, "Paper": warm paper, one ink colour, one accent that only the progress carries. No panels:
 * the card is the page, and a grid of hairlines and type sizes does all the organising.
 */
const BG = "#f5f2eb";
const FG = "#1b1a18";
const MUTED = "#8b867b";
const LINE = "#dcd6c9";
const ACCENT = "#c4452d";
const NAME = "Geist600";
const BODY = "Geist400";
const LABEL = "Geist500";
const NUM = "Geist300";
const STRONG = "Geist500";

const page = (w: number, h: number) => box(0, 0, w, h, 0, { color: BG });

const avatar = (x: number, y: number, size: number) => (
  <ImageLayer
    layout={{ position: "absolute", left: x, top: y, width: size, height: size }}
    size={{ width: size, height: size, radius: { all: size / 2 } }}
    src={avatarBuffer}
  />
);

/** A hairline track with the progress laid on it. */
const progress = (x: number, y: number, w: number, value: number) => [
  box(x, y, w, 3, 1.5, { color: LINE }),
  box(x, y, Math.max(3, w * value), 3, 1.5, { color: ACCENT }),
];

const stat = (x: number, y: number, name: string, value: string, size = 38) => [
  caption(x, y, name, LABEL, 12, MUTED),
  text(x, y + 38, value, STRONG, size, { color: FG }),
];

export const profile: Mockup = {
  width: 736,
  height: 600,
  async build() {
    const pct = s.xp / s.totalXp;
    return (
      <Group layout={{ width: 736, height: 600 }}>
        {page(736, 600)}
        {avatar(48, 48, 88)}
        {text(160, 74, s.globalName, NAME, 32, { color: FG })}
        {text(160, 108, `@${s.username}`, BODY, 17, { color: MUTED })}
        {caption(688, 58, "Level", LABEL, 12, MUTED, "right")}
        {text(688, 100, String(s.level), NUM, 64, { align: "right", color: FG })}
        {...progress(48, 176, 640, pct)}
        {text(48, 202, `${fmt(s.xp)} / ${fmt(s.totalXp)} XP`, BODY, 15, { color: MUTED })}
        {text(688, 202, `${Math.round(pct * 100)}%`, BODY, 15, { align: "right", color: MUTED })}
        {rule(48, 240, 640, LINE)}
        {...stat(48, 272, "Rank", `#${s.rank}`)}
        {...stat(280, 272, "Messages", fmt(s.messages))}
        {...stat(512, 272, "Voice", duration(s.voiceMs))}
        {rule(48, 352, 640, LINE)}
        {caption(48, 388, "About", LABEL, 12, MUTED)}
        {text(48, 414, clip(s.bio, 120), BODY, 23, { baseline: "top", color: FG, wrap: { width: 352, height: 150, spacing: 1.45 } })}
        {caption(472, 388, "Badges", LABEL, 12, MUTED)}
        {...(["star", "bolt", "heart", "moon", "shield", "trophy"] as const).flatMap((g, i) => {
          const cx = 472 + (i % 3) * 72;
          const cy = 414 + Math.floor(i / 3) * 72;
          const on = i < 4;
          return [
            box(cx, cy, 54, 54, 27, { stroke: { width: 1.5, color: on ? FG : LINE, align: "inside" } }),
            glyph(g, cx + 15, cy + 15, 24, on ? FG : LINE),
          ];
        })}
        {mask(736, 600, 28)}
      </Group>
    );
  },
};

export const rank: Mockup = {
  width: 736,
  height: 232,
  async build() {
    const pct = s.xp / s.totalXp;
    return (
      <Group layout={{ width: 736, height: 232 }}>
        {page(736, 232)}
        {avatar(40, 40, 96)}
        {text(160, 66, s.globalName, NAME, 30, { color: FG })}
        {text(160, 98, `@${s.username}`, BODY, 16, { color: MUTED })}
        {text(160, 138, `Level ${s.level}`, STRONG, 19, { color: FG })}
        {caption(696, 50, "Rank", LABEL, 12, MUTED, "right")}
        {text(696, 92, `#${s.rank}`, NUM, 52, { align: "right", color: FG })}
        {...progress(40, 172, 656, pct)}
        {text(40, 198, `${fmt(s.xp)} / ${fmt(s.totalXp)} XP`, BODY, 14, { color: MUTED })}
        {text(696, 198, `${fmt(s.messages)} messages  ·  ${duration(s.voiceMs)} in voice`, BODY, 14, { align: "right", color: MUTED })}
        {mask(736, 232, 28)}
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
        {box(0, 0, 430, 270, 0, { color: FG })}
        {text(32, 40, "Amelia", NAME, 18, { color: BG })}
        {box(104, 34, 7, 7, 3.5, { color: ACCENT })}
        {caption(32, 100, "Wallet", LABEL, 11, "#8b867b")}
        {text(32, 134, fmt(s.wallet), STRONG, 36, { color: BG })}
        {caption(238, 100, "Bank", LABEL, 11, "#8b867b")}
        {text(238, 134, fmt(s.bank), STRONG, 36, { color: BG })}
        {rule(32, 176, 366, "#3a3834")}
        {text(32, 206, s.cardNumber, "GeistMono400", 19, { color: BG, opacity: 0.85, letterSpacing: 1.5 })}
        {text(32, 238, s.globalName.toUpperCase(), LABEL, 13, { color: "#8b867b", letterSpacing: 1.6 })}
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
        {page(400, 120)}
        {avatar(28, 28, 64)}
        {caption(116, 42, "Level up", LABEL, 12, MUTED)}
        {text(116, 80, String(s.level - 1), NUM, 30, { color: MUTED })}
        {rule(156, 80, 28, MUTED, 1.5)}
        {text(206, 78, String(s.level), STRONG, 52, { color: FG })}
        {mask(400, 120, 28)}
      </Group>
    );
  },
};

export const marriage: Mockup = {
  width: 736,
  height: 280,
  async build() {
    const pct = s.milestone.have / s.milestone.need;
    const person = (cx: number, name: string, user: string) => [
      avatar(cx - 48, 40, 96),
      text(cx, 166, name, NAME, 22, { align: "center", color: FG }),
      text(cx, 192, `@${user}`, BODY, 14, { align: "center", color: MUTED }),
    ];
    return (
      <Group layout={{ width: 736, height: 280 }}>
        {page(736, 280)}
        {...person(120, s.globalName, s.username)}
        {...person(616, s.partner.globalName, s.partner.username)}
        {rule(190, 88, 126, LINE)}
        {rule(420, 88, 126, LINE)}
        {glyph("heart", 356, 76, 24, ACCENT)}
        {caption(368, 128, "Married", LABEL, 12, MUTED, "center")}
        {text(368, 160, s.together, NUM, 34, { align: "center", color: FG })}
        {text(368, 192, `since ${s.since}`, BODY, 14, { align: "center", color: MUTED })}
        {...progress(48, 236, 640, pct)}
        {text(48, 258, s.milestone.label, BODY, 13, { color: MUTED })}
        {text(688, 258, `${s.milestone.have} / ${s.milestone.need}`, BODY, 13, { align: "right", color: MUTED })}
        {mask(736, 280, 28)}
      </Group>
    );
  },
};
