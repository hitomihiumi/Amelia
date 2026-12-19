/** @jsx createElement */
import { Filters, Group, Image as ImageLayer, createElement } from "@nmmty/lazycanvas";
import { acrylic, frostedGlass, glow } from "@nmmty/lazycanvas/effects";
import {
  type Mockup,
  avatarBuffer,
  box,
  clip,
  cover,
  duration,
  fmt,
  glyph,
  linear,
  mask,
  radial,
  sample as s,
  text,
} from "./kit";

/**
 * Style A, "Glass": a blurred, tinted copy of the picture behind frosted panels that take its colours.
 * Built on the 1.3 effects: backdropBlur, tint, noise and a glow around the avatar.
 */
const INK = "Geist700";
const BODY = "Geist500";
const SOFT = "Geist400";
const ACCENT = ["#67e8f9", "#f9a8d4"] as const;

const glassStroke = { width: 1.5, color: "rgba(255,255,255,0.28)", align: "inside" as const };
const glassEffects = (blur = 22) => frostedGlass({ blur, color: "rgba(255,255,255,0.10)", saturate: 140, noise: 0.05 });

/** The picture, blurred and darkened, with two colour clouds so a plain picture still has depth. */
async function backdrop(w: number, h: number, radius: number) {
  const picture = await cover(avatarBuffer, w * 1.4, h * 1.4, 0.25);
  return [
    <ImageLayer
      layout={{ position: "absolute", left: -w * 0.2, top: -h * 0.2, width: w * 1.4, height: h * 1.4 }}
      size={{ width: w * 1.4, height: h * 1.4 }}
      src={picture}
      filter={Filters.blur(28)}
    />,
    box(0, 0, w, h, radius, { color: linear({ x: 0, y: 0 }, { x: w, y: h }, [0, "#1e1b4b"], [0.55, "#6d28d9"], [1, "#be185d"]), opacity: 0.62 }),
    box(0, 0, w, h, radius, { color: radial({ x: w * 0.1, y: h * 0.05 }, w * 0.7, [0, "rgba(124,58,237,0.8)"], [1, "rgba(124,58,237,0)"]) }),
    box(0, 0, w, h, radius, { color: radial({ x: w * 0.95, y: h * 0.95 }, w * 0.7, [0, "rgba(236,72,153,0.7)"], [1, "rgba(236,72,153,0)"]) }),
  ];
}

const panel = (x: number, y: number, w: number, h: number, r = 30, tint = "rgba(255,255,255,0.06)") =>
  box(x, y, w, h, r, { effects: frostedGlass({ blur: 20, color: tint, saturate: 170, noise: 0.04 }), stroke: glassStroke });

const track = (x: number, y: number, w: number, h: number) =>
  box(x, y, w, h, h / 2, { color: "rgba(255,255,255,0.14)", stroke: { width: 1, color: "rgba(255,255,255,0.18)", align: "inside" } });

const fill = (x: number, y: number, w: number, h: number) =>
  box(x, y, Math.max(h, w), h, h / 2, {
    color: linear({ x, y }, { x: x + Math.max(h, w), y }, [0, ACCENT[0]], [1, ACCENT[1]]),
    effects: [glow(ACCENT[1], 14, { strength: 0.6 })],
  });

const ring = (x: number, y: number, size: number) => [
    box(x - 6, y - 6, size + 12, size + 12, (size + 12) / 2, {
      stroke: { width: 3, color: linear({ x, y }, { x: x + size, y: y + size }, [0, ACCENT[0]], [1, ACCENT[1]]) },
      effects: [glow(ACCENT[1], 22, { strength: 0.55 })],
    }),
    <ImageLayer
      layout={{ position: "absolute", left: x, top: y, width: size, height: size }}
      size={{ width: size, height: size, radius: { all: size / 2 } }}
      src={avatarBuffer}
    />,
];

const chip = (x: number, y: number, label: string) => {
  const w = label.length * 11 + 34;
  return [
    box(x, y, w, 36, 18, { color: linear({ x, y }, { x: x + w, y }, [0, ACCENT[0]], [1, ACCENT[1]]) }),
    text(x + w / 2, y + 19, label, INK, 17, { align: "center", color: "#1e1b4b" }),
  ];
};

const stat = (x: number, y: number, w: number, label: string, value: string, icon: "trophy" | "chat" | "mic") => [
  panel(x, y, w, 104, 26),
  glyph(icon, x + 24, y + 22, 22, "rgba(255,255,255,0.75)"),
  text(x + 56, y + 34, label, BODY, 17, { opacity: 0.7 }),
  text(x + 24, y + 72, value, INK, 34),
];

export const profile: Mockup = {
  width: 736,
  height: 736,
  async build() {
    const bg = await backdrop(736, 736, 44);
    return (
      <Group layout={{ width: 736, height: 736 }}>
        {...bg}
        {panel(24, 24, 688, 238, 38)}
        {...ring(58, 58, 150)}
        {text(246, 92, s.globalName, INK, 46)}
        {text(246, 132, `@${s.username}`, SOFT, 22, { opacity: 0.65 })}
        {...chip(246, 152, `LEVEL ${s.level}`)}
        {text(688, 170, `${fmt(s.xp)} / ${fmt(s.totalXp)} XP`, BODY, 18, { align: "right", opacity: 0.75 })}
        {track(246, 206, 442, 18)}
        {fill(246, 206, 442 * (s.xp / s.totalXp), 18)}
        {...stat(24, 282, 216, "Rank", `#${s.rank}`, "trophy")}
        {...stat(260, 282, 216, "Messages", fmt(s.messages), "chat")}
        {...stat(496, 282, 216, "Voice", duration(s.voiceMs), "mic")}
        {panel(24, 410, 440, 302, 34)}
        {text(56, 448, "About", INK, 22, { opacity: 0.9 })}
        {box(56, 468, 44, 3, 1.5, { color: ACCENT[1] })}
        {text(56, 492, clip(s.bio, 140), BODY, 24, { baseline: "top", opacity: 0.9, wrap: { width: 376, height: 190, spacing: 1.25 } })}
        {panel(488, 410, 224, 302, 34)}
        {text(520, 448, "Badges", INK, 22, { opacity: 0.9 })}
        {box(520, 468, 44, 3, 1.5, { color: ACCENT[0] })}
        {...(["star", "bolt", "flame", "heart", "moon", "shield", "trophy", "star", "bolt"] as const).flatMap((g, i) => {
          const bx = 520 + (i % 3) * 62;
          const by = 496 + Math.floor(i / 3) * 62;
          return [
            box(bx, by, 52, 52, 18, { color: i < 6 ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.06)", stroke: { width: 1, color: "rgba(255,255,255,0.2)", align: "inside" } }),
            glyph(g, bx + 13, by + 13, 26, i < 6 ? ACCENT[i % 2] : "rgba(255,255,255,0.25)"),
          ];
        })}
        {mask(736, 736, 44)}
      </Group>
    );
  },
};

export const rank: Mockup = {
  width: 736,
  height: 260,
  async build() {
    const bg = await backdrop(736, 260, 40);
    return (
      <Group layout={{ width: 736, height: 260 }}>
        {...bg}
        {panel(16, 16, 704, 228, 32)}
        {...ring(48, 52, 130)}
        {text(210, 66, s.globalName, INK, 40)}
        {text(210, 102, `@${s.username}`, SOFT, 20, { opacity: 0.65 })}
        {text(690, 62, `#${s.rank}`, INK, 52, { align: "right" })}
        {text(690, 96, "RANK", BODY, 15, { align: "right", opacity: 0.6 })}
        {...chip(210, 124, `LEVEL ${s.level}`)}
        {text(690, 142, `${fmt(s.xp)} / ${fmt(s.totalXp)} XP`, BODY, 18, { align: "right", opacity: 0.75 })}
        {track(210, 178, 480, 20)}
        {fill(210, 178, 480 * (s.xp / s.totalXp), 20)}
        {glyph("chat", 210, 212, 18, "rgba(255,255,255,0.6)")}
        {text(236, 221, fmt(s.messages), BODY, 18, { opacity: 0.8 })}
        {glyph("mic", 340, 212, 18, "rgba(255,255,255,0.6)")}
        {text(366, 221, duration(s.voiceMs), BODY, 18, { opacity: 0.8 })}
        {mask(736, 260, 40)}
      </Group>
    );
  },
};

export const balance: Mockup = {
  width: 430,
  height: 270,
  async build() {
    const bg = await backdrop(430, 270, 34);
    return (
      <Group layout={{ width: 430, height: 270 }}>
        {...bg}
        {panel(12, 12, 406, 246, 28, "rgba(255,255,255,0.12)")}
        {box(34, 40, 56, 42, 9, { color: linear({ x: 34, y: 40 }, { x: 90, y: 82 }, [0, "#fde68a"], [1, "#f59e0b"]), stroke: { width: 1, color: "rgba(0,0,0,0.25)", align: "inside" } })}
        {box(34, 58, 56, 2, 1, { color: "rgba(0,0,0,0.25)" })}
        {box(34, 66, 56, 2, 1, { color: "rgba(0,0,0,0.25)" })}
        {box(55, 40, 2, 42, 1, { color: "rgba(0,0,0,0.25)" })}
        {text(396, 60, "AMELIA BANK", INK, 15, { align: "right", opacity: 0.55 })}
        {text(34, 118, "WALLET", BODY, 13, { opacity: 0.55 })}
        {text(34, 144, fmt(s.wallet), INK, 32)}
        {text(236, 118, "BANK", BODY, 13, { opacity: 0.55 })}
        {text(236, 144, fmt(s.bank), INK, 32)}
        {text(34, 192, s.cardNumber, "GeistMono500", 24, { opacity: 0.9 })}
        {text(34, 232, s.globalName.toUpperCase(), BODY, 17, { opacity: 0.8 })}
        {box(334, 214, 36, 36, 18, { color: "rgba(244,114,182,0.85)" })}
        {box(352, 214, 36, 36, 18, { color: "rgba(167,139,250,0.85)" })}
        {mask(430, 270, 34)}
      </Group>
    );
  },
};

export const levelup: Mockup = {
  width: 400,
  height: 120,
  async build() {
    const bg = await backdrop(400, 120, 34);
    return (
      <Group layout={{ width: 400, height: 120 }}>
        {...bg}
        {panel(8, 8, 384, 104, 28)}
        {...ring(26, 24, 72)}
        {text(122, 40, "LEVEL UP", BODY, 15, { opacity: 0.65 })}
        {text(122, 78, String(s.level - 1), INK, 38, { opacity: 0.45 })}
        {glyph("arrow", 186, 62, 34, ACCENT[0])}
        {text(248, 78, String(s.level), INK, 52, {
          color: linear({ x: 248, y: 50 }, { x: 310, y: 100 }, [0, "#ffffff"], [1, "#f9a8d4"]),
          effects: [glow(ACCENT[1], 18, { strength: 0.7 })],
        })}
        {mask(400, 120, 34)}
      </Group>
    );
  },
};

export const marriage: Mockup = {
  width: 736,
  height: 300,
  async build() {
    const bg = await backdrop(736, 300, 40);
    const person = (cx: number, name: string, user: string) => [
      ring(cx - 55, 28, 110),
      text(cx, 168, name, INK, 26, { align: "center" }),
      text(cx, 198, `@${user}`, SOFT, 16, { align: "center", opacity: 0.6 }),
    ];
    return (
      <Group layout={{ width: 736, height: 300 }}>
        {...bg}
        {panel(14, 14, 708, 272, 34)}
        {...person(120, s.globalName, s.username)}
        {...person(616, s.partner.globalName, s.partner.username)}
        {box(308, 34, 120, 120, 60, { effects: [...frostedGlass({ blur: 10, color: "rgba(244,114,182,0.22)" }), glow("#f472b6", 28, { strength: 0.6 })], stroke: { width: 2, color: "rgba(255,255,255,0.45)", align: "inside" } })}
        {glyph("heart", 340, 66, 56, linear({ x: 340, y: 66 }, { x: 396, y: 122 }, [0, "#fda4af"], [1, "#f472b6"]))}
        {text(368, 178, "Married", INK, 28, { align: "center" })}
        {text(368, 206, `Since ${s.since}`, SOFT, 16, { align: "center", opacity: 0.65 })}
        {box(290, 222, 156, 30, 15, { color: "rgba(255,255,255,0.16)", stroke: { width: 1, color: "rgba(255,255,255,0.3)", align: "inside" } })}
        {text(368, 238, s.together, BODY, 16, { align: "center" })}
        {track(40, 254, 656, 14)}
        {fill(40, 254, 656 * (s.milestone.have / s.milestone.need), 14)}
        {text(40, 242, s.milestone.label, SOFT, 13, { opacity: 0.6 })}
        {text(696, 242, `${s.milestone.have} / ${s.milestone.need}`, BODY, 13, { align: "right", opacity: 0.8 })}
        {mask(736, 300, 40)}
      </Group>
    );
  },
};
