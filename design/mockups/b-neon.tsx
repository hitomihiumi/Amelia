/** @jsx createElement */
import {
  Filters,
  Group,
  Image as ImageLayer,
  Path2D as Path2DLayer,
  Polygon as PolygonLayer,
  createElement,
} from "@nmmty/lazycanvas";
import { glow, innerShadow } from "@nmmty/lazycanvas/effects";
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
import { Path2D } from "../../src/helpers/canvas/scene";

/**
 * Style B, "Neon HUD": a dark game interface. Cut corners, thin neon outlines with a glow, corner
 * brackets around the avatar, segmented bars, monospaced numbers over a grid and scan lines.
 */
const HEAD = "RussoOne";
const BODY = "Play";
const BOLD = "PlayBold";
const MONO = "GeistMono700";
const MONO_SOFT = "GeistMono400";
const CYAN = "#22e3ff";
const PINK = "#ff3df2";
const AMBER = "#ffd166";
const INK = "#e8fbff";
const PANEL = "rgba(10,17,34,0.82)";

/** A rectangle with two opposite corners cut (top right and bottom left), as a path in canvas pixels. */
function cutPath(x: number, y: number, w: number, h: number, c: number, both = true) {
  const p = new Path2D();
  p.moveTo(x, y);
  p.lineTo(x + w - c, y);
  p.lineTo(x + w, y + c);
  p.lineTo(x + w, y + h);
  p.lineTo(x + (both ? c : 0), y + h);
  if (both) p.lineTo(x, y + h - c);
  else p.lineTo(x, y + h);
  p.closePath();
  return p;
}

const cut = (x: number, y: number, w: number, h: number, c: number, props: Record<string, any> = {}) => (
  <Path2DLayer path2D={cutPath(x, y, w, h, c)} {...props} />
);

const panel = (x: number, y: number, w: number, h: number, c = 18, edge = CYAN) =>
  cut(x, y, w, h, c, {
    color: PANEL,
    stroke: { width: 1.5, color: edge, align: "inside" },
    effects: [glow(edge, 10, { strength: 0.35 })],
  });

/** A title strip like "// ABOUT" above the content of a panel. */
const label = (x: number, y: number, value: string, color = CYAN) => [
  box(x, y - 8, 4, 16, 1, { color, effects: [glow(color, 8, { strength: 0.8 })] }),
  text(x + 14, y, value, HEAD, 15, { color }),
];

/** The grid, the scan lines and the picture in two colours, with the corners of the card kept. */
async function backdrop(w: number, h: number) {
  const picture = await cover(avatarBuffer, w, h, 0.2);
  const layers: any[] = [
    box(0, 0, w, h, 0, { color: "#05060d" }),
    <ImageLayer
      layout={{ position: "absolute", left: 0, top: 0, width: w, height: h }}
      size={{ width: w, height: h }}
      src={picture}
      filter={`${Filters.grayscale(100)} contrast(130%)`}
      opacity={0.5}
    />,
    box(0, 0, w, h, 0, { color: linear({ x: 0, y: 0 }, { x: w, y: h }, [0, CYAN], [1, PINK]), opacity: 0.55, globalComposite: "overlay" }),
    box(0, 0, w, h, 0, { color: linear({ x: 0, y: 0 }, { x: w * 0.85, y: 0 }, [0, "rgba(5,6,13,1)"], [0.5, "rgba(5,6,13,0.88)"], [1, "rgba(5,6,13,0.25)"]) }),
  ];
  for (let gx = 0; gx <= w; gx += 32) layers.push(box(gx, 0, 1, h, 0, { color: "rgba(34,227,255,0.06)" }));
  for (let gy = 0; gy <= h; gy += 32) layers.push(box(0, gy, w, 1, 0, { color: "rgba(34,227,255,0.06)" }));
  for (let sy = 0; sy < h; sy += 4) layers.push(box(0, sy, w, 1, 0, { color: "#000000", opacity: 0.16 }));
  return layers;
}

/** Corner brackets around a square, the HUD way of framing a picture. */
const brackets = (x: number, y: number, size: number, color = CYAN, arm = 22, pad = 8) => {
  const a = x - pad;
  const b = y - pad;
  const e = size + pad * 2;
  const mk = (px: number, py: number, dx: number, dy: number) => {
    const p = new Path2D();
    p.moveTo(px + dx * arm, py);
    p.lineTo(px, py);
    p.lineTo(px, py + dy * arm);
    return <Path2DLayer path2D={p} stroke={{ width: 3, color }} effects={[glow(color, 8, { strength: 0.8 })]} />;
  };
  return [mk(a, b, 1, 1), mk(a + e, b, -1, 1), mk(a, b + e, 1, -1), mk(a + e, b + e, -1, -1)];
};

const avatar = (x: number, y: number, size: number, edge = CYAN) => [
  <ImageLayer
    layout={{ position: "absolute", left: x, top: y, width: size, height: size }}
    size={{ width: size, height: size, radius: { all: 14 } }}
    src={avatarBuffer}
    stroke={{ width: 2, color: edge, align: "outside" }}
  />,
  ...brackets(x, y, size, edge),
];

/** A bar of lit and unlit segments: the sharper cousin of a progress bar. */
const segments = (x: number, y: number, w: number, h: number, progress: number, count = 26) => {
  const gap = 4;
  const sw = (w - gap * (count - 1)) / count;
  const lit = Math.round(progress * count);
  return Array.from({ length: count }, (_, i) =>
    i < lit
      ? box(x + i * (sw + gap), y, sw, h, 2, {
          color: linear({ x, y }, { x: x + w, y }, [0, CYAN], [1, PINK]),
          effects: [glow(i / count < 0.5 ? CYAN : PINK, 8, { strength: 0.55 })],
        })
      : box(x + i * (sw + gap), y, sw, h, 2, { color: "rgba(255,255,255,0.08)", stroke: { width: 1, color: "rgba(34,227,255,0.18)", align: "inside" } }),
  );
};

const stat = (x: number, y: number, w: number, name: string, value: string, icon: "trophy" | "chat" | "mic", color: string) => [
  panel(x, y, w, 104, 14, "rgba(34,227,255,0.55)"),
  glyph(icon, x + 20, y + 20, 22, color),
  text(x + 52, y + 31, name.toUpperCase(), HEAD, 14, { color: "rgba(232,251,255,0.65)" }),
  text(x + 20, y + 72, value, MONO, 32, { color: INK }),
];

const hex = (cx: number, cy: number, r: number, color: string, fillColor?: string) => (
  <PolygonLayer
    layout={{ position: "absolute", left: cx - r, top: cy - r, width: r * 2, height: r * 2 }}
    size={{ width: r * 2, height: r * 2, radius: 6, count: 6 }}
    color={fillColor}
    stroke={{ width: 2, color }}
    effects={[glow(color, 10, { strength: 0.6 })]}
  />
);

export const profile: Mockup = {
  width: 736,
  height: 736,
  async build() {
    const bg = await backdrop(736, 736);
    return (
      <Group layout={{ width: 736, height: 736 }}>
        {...bg}
        {panel(20, 20, 696, 244, 28)}
        {...avatar(60, 56, 156)}
        {text(256, 86, s.globalName.toUpperCase(), HEAD, 42, { color: INK })}
        {text(256, 124, `@${s.username}`, MONO_SOFT, 19, { color: CYAN })}
        {text(690, 62, "LEVEL", HEAD, 14, { align: "right", color: "rgba(232,251,255,0.6)" })}
        {text(690, 112, String(s.level), HEAD, 62, { align: "right", color: PINK, effects: [glow(PINK, 16, { strength: 0.8 })] })}
        {...segments(256, 162, 434, 20, s.xp / s.totalXp)}
        {text(256, 206, `XP ${fmt(s.xp)} / ${fmt(s.totalXp)}`, MONO_SOFT, 17, { color: "rgba(232,251,255,0.75)" })}
        {text(690, 206, `${Math.round((s.xp / s.totalXp) * 100)}%`, MONO, 17, { align: "right", color: AMBER })}
        {...stat(20, 284, 220, "Rank", `#${s.rank}`, "trophy", AMBER)}
        {...stat(258, 284, 220, "Messages", fmt(s.messages), "chat", CYAN)}
        {...stat(496, 284, 220, "Voice", duration(s.voiceMs), "mic", PINK)}
        {panel(20, 412, 440, 304, 24)}
        {...label(46, 442, "// ABOUT")}
        {text(46, 472, clip(s.bio, 140), BODY, 23, { baseline: "top", color: INK, opacity: 0.92, wrap: { width: 388, height: 200, spacing: 1.3 } })}
        {panel(478, 412, 238, 304, 24, PINK)}
        {...label(504, 442, "// BADGES", PINK)}
        {...(["star", "bolt", "flame", "heart", "moon", "shield", "trophy", "star", "bolt"] as const).flatMap((g, i) => {
          const cx = 530 + (i % 3) * 68;
          const cy = 506 + Math.floor(i / 3) * 76;
          const on = i < 6;
          const color = on ? [CYAN, PINK, AMBER][i % 3] : "rgba(232,251,255,0.2)";
          return [hex(cx, cy, 32, color, on ? "rgba(255,255,255,0.05)" : undefined), glyph(g, cx - 12, cy - 12, 24, color)];
        })}
        {text(46, 704, "AMELIA // PROFILE", MONO_SOFT, 11, { color: "rgba(34,227,255,0.4)", baseline: "middle" })}
        {mask(736, 736, 0)}
      </Group>
    );
  },
};

export const rank: Mockup = {
  width: 736,
  height: 260,
  async build() {
    const bg = await backdrop(736, 260);
    return (
      <Group layout={{ width: 736, height: 260 }}>
        {...bg}
        {panel(14, 14, 708, 232, 26)}
        {...avatar(48, 52, 128)}
        {text(214, 62, s.globalName.toUpperCase(), HEAD, 36, { color: INK })}
        {text(214, 96, `@${s.username}`, MONO_SOFT, 17, { color: CYAN })}
        {text(692, 50, "RANK", HEAD, 13, { align: "right", color: "rgba(232,251,255,0.6)" })}
        {text(692, 92, `#${s.rank}`, HEAD, 48, { align: "right", color: AMBER, effects: [glow(AMBER, 14, { strength: 0.7 })] })}
        {box(214, 120, 96, 30, 4, { color: "rgba(255,61,242,0.16)", stroke: { width: 1.5, color: PINK, align: "inside" } })}
        {text(262, 135, `LVL ${s.level}`, HEAD, 16, { align: "center", color: PINK })}
        {text(692, 135, `${fmt(s.xp)} / ${fmt(s.totalXp)} XP`, MONO_SOFT, 16, { align: "right", color: "rgba(232,251,255,0.8)" })}
        {...segments(214, 166, 478, 18, s.xp / s.totalXp, 28)}
        {glyph("chat", 214, 200, 18, CYAN)}
        {text(240, 209, fmt(s.messages), MONO, 16, { color: INK })}
        {glyph("mic", 350, 200, 18, PINK)}
        {text(376, 209, duration(s.voiceMs), MONO, 16, { color: INK })}
        {mask(736, 260, 0)}
      </Group>
    );
  },
};

export const balance: Mockup = {
  width: 430,
  height: 270,
  async build() {
    const bg = await backdrop(430, 270);
    return (
      <Group layout={{ width: 430, height: 270 }}>
        {...bg}
        {panel(10, 10, 410, 250, 30)}
        {box(32, 34, 58, 44, 8, { color: linear({ x: 32, y: 34 }, { x: 90, y: 78 }, [0, "#fff3b0"], [1, AMBER]), stroke: { width: 1, color: "rgba(0,0,0,0.4)", align: "inside" } })}
        {box(32, 52, 58, 2, 1, { color: "rgba(0,0,0,0.35)" })}
        {box(32, 60, 58, 2, 1, { color: "rgba(0,0,0,0.35)" })}
        {box(53, 34, 2, 44, 1, { color: "rgba(0,0,0,0.35)" })}
        {text(398, 46, "AMELIA//BANK", HEAD, 14, { align: "right", color: CYAN })}
        {box(300, 60, 98, 3, 1.5, { color: linear({ x: 300, y: 60 }, { x: 398, y: 60 }, [0, CYAN], [1, PINK]), effects: [glow(PINK, 8, { strength: 0.6 })] })}
        {text(32, 112, "WALLET", HEAD, 13, { color: "rgba(232,251,255,0.55)" })}
        {glyph("coin", 32, 124, 26, AMBER)}
        {text(66, 138, fmt(s.wallet), MONO, 28, { color: INK })}
        {text(232, 112, "BANK", HEAD, 13, { color: "rgba(232,251,255,0.55)" })}
        {glyph("coin", 232, 124, 26, CYAN)}
        {text(266, 138, fmt(s.bank), MONO, 28, { color: INK })}
        {box(32, 166, 366, 1, 0, { color: "rgba(34,227,255,0.35)" })}
        {text(32, 194, s.cardNumber, MONO, 23, { color: INK, effects: [glow(CYAN, 6, { strength: 0.4 })] })}
        {text(32, 232, s.globalName.toUpperCase(), HEAD, 16, { color: "rgba(232,251,255,0.8)" })}
        {box(338, 212, 34, 34, 17, { color: "rgba(255,61,242,0.75)" })}
        {box(356, 212, 34, 34, 17, { color: "rgba(34,227,255,0.75)" })}
        {mask(430, 270, 0)}
      </Group>
    );
  },
};

export const levelup: Mockup = {
  width: 400,
  height: 120,
  async build() {
    const bg = await backdrop(400, 120);
    return (
      <Group layout={{ width: 400, height: 120 }}>
        {...bg}
        {panel(8, 8, 384, 104, 22)}
        {...avatar(310, 30, 60)}
        {hex(60, 62, 34, "rgba(232,251,255,0.45)")}
        {text(60, 62, String(s.level - 1), MONO, 30, { align: "center", color: "rgba(232,251,255,0.55)" })}
        {glyph("arrow", 108, 48, 28, CYAN)}
        {hex(184, 62, 40, PINK, "rgba(255,61,242,0.12)")}
        {text(184, 63, String(s.level), HEAD, 40, { align: "center", color: "#ffffff", effects: [glow(PINK, 14, { strength: 0.9 })] })}
        {text(238, 46, "LEVEL", HEAD, 14, { color: CYAN })}
        {text(238, 76, "UP!", HEAD, 30, { color: INK })}
        {mask(400, 120, 0)}
      </Group>
    );
  },
};

export const marriage: Mockup = {
  width: 736,
  height: 300,
  async build() {
    const bg = await backdrop(736, 300);
    const person = (x: number, name: string, user: string, edge: string) => [
      ...avatar(x, 44, 110, edge),
      text(x + 55, 196, name.toUpperCase(), HEAD, 22, { align: "center", color: INK }),
      text(x + 55, 222, `@${user}`, MONO_SOFT, 14, { align: "center", color: edge }),
    ];
    return (
      <Group layout={{ width: 736, height: 300 }}>
        {...bg}
        {panel(14, 14, 708, 272, 30)}
        {...person(60, s.globalName, s.username, CYAN)}
        {...person(566, s.partner.globalName, s.partner.username, PINK)}
        {box(190, 98, 120, 2, 1, { color: linear({ x: 190, y: 0 }, { x: 310, y: 0 }, [0, CYAN], [1, "rgba(255,61,242,0.9)"]) })}
        {box(426, 98, 120, 2, 1, { color: linear({ x: 426, y: 0 }, { x: 546, y: 0 }, [0, "rgba(255,61,242,0.9)"], [1, PINK]) })}
        {hex(368, 99, 50, PINK, "rgba(255,61,242,0.12)")}
        {glyph("heart", 342, 73, 52, PINK)}
        {text(368, 178, "MARRIED", HEAD, 26, { align: "center", color: INK })}
        {text(368, 204, `SINCE ${s.since.toUpperCase()}`, MONO_SOFT, 13, { align: "center", color: "rgba(232,251,255,0.6)" })}
        {box(296, 216, 144, 26, 4, { color: "rgba(255,209,102,0.14)", stroke: { width: 1.5, color: AMBER, align: "inside" } })}
        {text(368, 229, s.together, MONO, 14, { align: "center", color: AMBER })}
        {...segments(40, 258, 656, 14, s.milestone.have / s.milestone.need, 44)}
        {text(40, 248, s.milestone.label.toUpperCase(), HEAD, 11, { color: "rgba(232,251,255,0.6)" })}
        {text(696, 248, `${s.milestone.have} / ${s.milestone.need}`, MONO, 12, { align: "right", color: AMBER })}
        {mask(736, 300, 0)}
      </Group>
    );
  },
};
