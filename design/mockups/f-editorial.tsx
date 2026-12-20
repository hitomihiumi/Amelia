/** @jsx createElement */
import { Group, Image as ImageLayer, createElement } from "@nmmty/lazycanvas";
import {
  type Mockup,
  box,
  caption,
  clip,
  cropped,
  avatarBuffer,
  duration,
  fmt,
  glyph,
  mask,
  rule,
  sample as s,
  text,
} from "./kit";

/**
 * Style F, "Editorial": the picture is a block of the layout instead of a badge, names and big figures
 * are set in a serif, rules are black and the only colour is a small red mark. Square and sober.
 */
const BG = "#fafaf8";
const INK = "#111111";
const MUTED = "#6f6f6b";
const FAINT = "#dcdcd6";
const RED = "#d92b1f";
const SERIF = "Serif";
const SERIF_BOLD = "SerifBold";
const SERIF_ITALIC = "SerifItalic";
const BODY = "Geist400";
const LABEL = "Geist500";
const STRONG = "Geist600";

const page = (w: number, h: number) => box(0, 0, w, h, 0, { color: BG });

/** The picture as a full-height block, cut to the block. */
const photo = (x: number, w: number, h: number, focus = 0.12) => async () =>
  (
    <ImageLayer
      layout={{ position: "absolute", left: x, top: 0, width: w, height: h }}
      size={{ width: w, height: h }}
      src={await cropped(avatarBuffer, w, h, focus)}
    />
  );

const progress = (x: number, y: number, w: number, value: number) => [
  box(x, y, w, 3, 0, { color: FAINT }),
  box(x, y, Math.max(3, w * value), 3, 0, { color: INK }),
  box(x + Math.max(3, w * value) - 3, y - 4, 6, 11, 0, { color: RED }),
];

export const profile: Mockup = {
  width: 736,
  height: 600,
  async build() {
    const pct = s.xp / s.totalXp;
    const X = 272;
    const stat = (x: number, name: string, value: string) => [
      caption(x, 322, name, LABEL, 12, MUTED),
      text(x, 362, value, SERIF, 32, { color: INK }),
    ];
    return (
      <Group layout={{ width: 736, height: 600 }}>
        {page(736, 600)}
        {await photo(0, 232, 600)()}
        {text(X, 76, s.globalName, SERIF_BOLD, 42, { color: INK })}
        {text(X, 112, `@${s.username}`, BODY, 17, { color: MUTED })}
        {rule(X, 140, 432, INK, 3)}
        {caption(X, 172, "Level", LABEL, 12, MUTED)}
        {text(X - 4, 238, String(s.level), SERIF, 108, { color: INK })}
        {caption(468, 172, "Experience", LABEL, 12, MUTED)}
        {text(468, 204, `${fmt(s.xp)} / ${fmt(s.totalXp)}`, STRONG, 24, { color: INK })}
        {...progress(468, 240, 236, pct)}
        {text(468, 264, `${Math.round(pct * 100)}% to level ${s.level + 1}`, BODY, 14, { color: MUTED })}
        {rule(X, 300, 432, FAINT)}
        {...stat(X, "Rank", `#${s.rank}`)}
        {...stat(410, "Messages", fmt(s.messages))}
        {...stat(554, "Voice", duration(s.voiceMs))}
        {rule(X, 396, 432, FAINT)}
        {caption(X, 424, "About", LABEL, 12, MUTED)}
        {text(X, 446, clip(s.bio, 120), SERIF_ITALIC, 21, { baseline: "top", color: INK, wrap: { width: 432, height: 80, spacing: 1.45 } })}
        {caption(X, 520, "Badges", LABEL, 12, MUTED)}
        {...(["star", "bolt", "heart", "moon", "shield", "trophy"] as const).flatMap((g, i) => {
          const bx = X + i * 50;
          const on = i < 4;
          return [
            box(bx, 540, 38, 38, 19, on ? { color: INK } : { stroke: { width: 1.2, color: FAINT, align: "inside" } }),
            glyph(g, bx + 10, 550, 18, on ? BG : FAINT),
          ];
        })}
        {mask(736, 600, 6)}
      </Group>
    );
  },
};

export const rank: Mockup = {
  width: 736,
  height: 204,
  async build() {
    const pct = s.xp / s.totalXp;
    const X = 204;
    const col = (x: number, name: string, value: string) => [
      caption(x, 118, name, LABEL, 11, MUTED),
      text(x, 148, value, SERIF, 30, { color: INK }),
    ];
    return (
      <Group layout={{ width: 736, height: 204 }}>
        {page(736, 204)}
        {await photo(0, 168, 204)()}
        {text(X, 52, s.globalName, SERIF_BOLD, 30, { color: INK })}
        {text(X, 84, `@${s.username}`, BODY, 15, { color: MUTED })}
        {text(704, 52, `${fmt(s.xp)} / ${fmt(s.totalXp)} XP`, STRONG, 16, { align: "right", color: INK })}
        {text(704, 80, `${Math.round(pct * 100)}%`, BODY, 14, { align: "right", color: MUTED })}
        {rule(X, 100, 500, INK, 2)}
        {...col(X, "Level", String(s.level))}
        {...col(310, "Rank", `#${s.rank}`)}
        {...col(420, "Messages", fmt(s.messages))}
        {...col(560, "Voice", duration(s.voiceMs))}
        {...progress(X, 182, 500, pct)}
        {mask(736, 204, 6)}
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
        {page(430, 270)}
        {box(0, 0, 430, 270, 0, { stroke: { width: 2, color: INK, align: "inside" } })}
        {text(32, 46, "Amelia", SERIF_BOLD, 22, { color: INK })}
        {rule(32, 70, 366, INK, 2)}
        {caption(32, 104, "Wallet", LABEL, 11, MUTED)}
        {text(32, 140, fmt(s.wallet), SERIF, 40, { color: INK })}
        {caption(228, 104, "Bank", LABEL, 11, MUTED)}
        {text(228, 140, fmt(s.bank), SERIF, 40, { color: INK })}
        {rule(32, 180, 366, FAINT)}
        {text(32, 208, s.cardNumber, "GeistMono500", 18, { color: INK, letterSpacing: 1.5 })}
        {text(32, 238, s.globalName.toUpperCase(), LABEL, 12, { color: MUTED, letterSpacing: 1.6 })}
        {mask(430, 270, 6)}
      </Group>
    );
  },
};

export const levelup: Mockup = {
  width: 400,
  height: 112,
  async build() {
    return (
      <Group layout={{ width: 400, height: 112 }}>
        {page(400, 112)}
        {await photo(0, 112, 112)()}
        {caption(140, 34, "Level up", LABEL, 12, MUTED)}
        {text(140, 78, String(s.level), SERIF, 64, { color: INK })}
        {text(222, 82, `from ${s.level - 1}`, BODY, 16, { color: MUTED })}
        {mask(400, 112, 6)}
      </Group>
    );
  },
};

export const marriage: Mockup = {
  width: 736,
  height: 272,
  async build() {
    const pct = s.milestone.have / s.milestone.need;
    return (
      <Group layout={{ width: 736, height: 272 }}>
        {page(736, 272)}
        {await photo(0, 150, 272, 0.1)()}
        {await photo(586, 150, 272, 0.22)()}
        {caption(368, 34, "Married", LABEL, 12, MUTED, "center")}
        {text(368, 74, `${s.globalName} & ${s.partner.globalName}`, SERIF_BOLD, 26, { align: "center", color: INK })}
        {text(368, 104, `@${s.username}  ·  @${s.partner.username}`, BODY, 14, { align: "center", color: MUTED })}
        {rule(182, 128, 372, INK, 2)}
        {text(368, 172, s.together, SERIF, 50, { align: "center", color: INK })}
        {text(368, 206, `since ${s.since}`, BODY, 14, { align: "center", color: MUTED })}
        {...progress(182, 232, 372, pct)}
        {text(182, 254, s.milestone.label, BODY, 12, { color: MUTED })}
        {text(554, 254, `${s.milestone.have} / ${s.milestone.need}`, BODY, 12, { align: "right", color: MUTED })}
        {mask(736, 272, 6)}
      </Group>
    );
  },
};
