/** @jsx createElement */
import {
  Filters,
  FontWeight,
  ImageLayer,
  MorphLayer,
  Path2DLayer,
  TextLayer,
  createElement,
} from "@nmmty/lazycanvas";
import type { BossTier } from "../../types/helpers/BossSchema";
import { fitName } from "./MarriageCard";
import { Path2D, createScene, renderScene } from "./scene";

const WIDTH = 736;
const HEIGHT = 300;
const ART = 220;
const BAR_X = 276;
const BAR_WIDTH = 430;

/** The colours of a card by the tier of the boss. */
export const TIER_COLORS: Record<
  BossTier,
  { bg: string; a: string; b: string; c: string; accent: string }
> = {
  light: { bg: "#10281b", a: "#1f7a4d", b: "#2fbf71", c: "#0a1f14", accent: "#6bff97" },
  medium: { bg: "#2d1c0a", a: "#8a5412", b: "#ffb02e", c: "#1f1206", accent: "#ffc65c" },
  heavy: { bg: "#2d0e16", a: "#8a1f33", b: "#ff5c6c", c: "#1f0810", accent: "#ff7d8b" },
};

/** The bodies of the built-in bosses on a 24 × 24 grid: a slime, a golem and a dragon. */
const EMBLEMS: Record<string, string> = {
  slime:
    "M3 19 C3 9 7.5 4 12 4 C16.5 4 21 9 21 19 C18 21 15 18.5 12 20 C9 18.5 6 21 3 19 Z M8.5 12 m-1.2 0 a1.2 1.6 0 1 0 2.4 0 a1.2 1.6 0 1 0 -2.4 0 M15.5 12 m-1.2 0 a1.2 1.6 0 1 0 2.4 0 a1.2 1.6 0 1 0 -2.4 0",
  golem:
    "M7 3 L17 3 L21 9 L18 21 L6 21 L3 9 Z M8 11 L11 11 M13 11 L16 11 M9 16 L15 16 M7 3 L9 8 M17 3 L15 8",
  dragon:
    "M2 5 L8 8.5 L12 6 L16 8.5 L22 5 L19.5 13 C19.5 18 16 21.5 12 21.5 C8 21.5 4.5 18 4.5 13 Z M8.5 13 L10.5 14 M15.5 13 L13.5 14 M10 18 L14 18",
};

export interface BossCardOptions {
  tier: BossTier;
  /** A built-in key, for the emblem; ignored when `image` is given. */
  emblem: string;
  image?: Buffer | null;
  name: string;
  tierLabel: string;
  hp: number;
  maxHp: number;
  hpText: string;
  /** `Fled in 3h`, `Defeated`... */
  statusText: string;
  top: Array<{ name: string; damage: string }>;
  /** Shown instead of the list when nobody has hit yet. */
  emptyText: string;
}

/** The card of a boss fight: its picture, name, HP bar and the best fighters. */
export class BossCard {
  data: BossCardOptions;

  constructor(data: BossCardOptions) {
    this.data = data;
  }

  async render() {
    const { tier, top } = this.data;
    const colors = TIER_COLORS[tier];
    const ratio =
      this.data.maxHp > 0 && Number.isFinite(this.data.hp) ? this.data.hp / this.data.maxHp : 0;
    const share = Math.min(1, Math.max(0, ratio));
    const fill = this.data.hp > 0 ? Math.max(24, Math.round((BAR_WIDTH - 6) * share)) : 0;

    const blob = (cx: number, cy: number) => {
      const path = new Path2D();
      path.ellipse(cx, cy, 420, 200, 0, 0, Math.PI * 2);
      return path;
    };

    const body = EMBLEMS[this.data.emblem] ?? EMBLEMS.golem;
    const scene = createScene(WIDTH, HEIGHT);

    scene.load(
      <MorphLayer
        layout={{ width: WIDTH, height: HEIGHT, padding: 0 }}
        size={{ width: WIDTH, height: HEIGHT, radius: { all: 30 } }}
        color={colors.bg}
      >
        <Path2DLayer
          path2D={blob(WIDTH / 2, HEIGHT * 0.5)}
          color={colors.a}
          filter={Filters.blur(50)}
          globalComposite={"source-atop"}
        />
        <Path2DLayer
          path2D={blob(WIDTH * 0.7, HEIGHT * 0.55)}
          color={colors.b}
          opacity={0.6}
          filter={Filters.blur(60)}
          globalComposite={"source-atop"}
        />
        <Path2DLayer
          path2D={blob(WIDTH / 2, HEIGHT * 0.85)}
          color={colors.c}
          filter={Filters.blur(80)}
        />

        {/* Picture */}
        <MorphLayer
          layout={{ position: "absolute", left: 30, top: 40 }}
          size={{ width: ART, height: ART, radius: { all: 28 } }}
          color={"#000000"}
          opacity={0.4}
        />
        {this.data.image ? (
          <ImageLayer
            layout={{ position: "absolute", left: 30, top: 40 }}
            size={{ width: ART, height: ART, radius: { all: 28 } }}
            src={this.data.image}
            placeholder={false}
          />
        ) : (
          <Path2DLayer
            path2D={new Path2D(body)}
            transform={{ scale: { x: 8, y: 8 }, translate: { x: 30 + 14, y: 40 + 14 } }}
            stroke={{ width: 0.7, join: "round", cap: "round" }}
            color={colors.accent}
          />
        )}
        <MorphLayer
          layout={{ position: "absolute", left: 30, top: 40 }}
          size={{ width: ART, height: ART, radius: { all: 28 } }}
          color={colors.accent}
          stroke={{ width: 3 }}
        />

        {/* Name and state */}
        <TextLayer
          position={{ x: BAR_X, y: 56 }}
          text={fitName(this.data.name, 24)}
          font={{ family: "WDXL Lubrifont", size: 38, weight: FontWeight.Regular }}
          align={"left"}
          baseline={"middle"}
          color={"#ffffff"}
          shadow={{ color: "#000000", blur: 4 }}
        />
        <TextLayer
          position={{ x: BAR_X, y: 92 }}
          text={`${this.data.tierLabel} · ${this.data.statusText}`}
          font={{ family: "WDXL Lubrifont", size: 20, weight: FontWeight.Regular }}
          align={"left"}
          baseline={"middle"}
          color={colors.accent}
          shadow={{ color: "#000000", blur: 4 }}
        />

        {/* HP */}
        <MorphLayer
          layout={{ position: "absolute", left: BAR_X, top: 112 }}
          size={{ width: BAR_WIDTH, height: 38, radius: { all: 19 } }}
          color={"#ffffff"}
          opacity={0.9}
        />
        {fill > 0 ? (
          <MorphLayer
            layout={{ position: "absolute", left: BAR_X + 3, top: 115 }}
            size={{ width: fill, height: 32, radius: { all: 16 } }}
            color={colors.b}
          />
        ) : null}
        <TextLayer
          position={{ x: BAR_X + BAR_WIDTH / 2, y: 132 }}
          text={this.data.hpText}
          font={{ family: "WDXL Lubrifont", size: 20, weight: FontWeight.Regular }}
          align={"center"}
          baseline={"middle"}
          color={"#000000"}
        />

        {/* Fighters */}
        {top.length === 0 ? (
          <TextLayer
            position={{ x: BAR_X, y: 200 }}
            text={this.data.emptyText}
            font={{ family: "WDXL Lubrifont", size: 22, weight: FontWeight.Regular }}
            align={"left"}
            baseline={"middle"}
            color={"#ffffff"}
            opacity={0.7}
            shadow={{ color: "#000000", blur: 4 }}
          />
        ) : (
          top
            .slice(0, 3)
            .map((entry, i) => (
              <TextLayer
                position={{ x: BAR_X, y: 176 + i * 36 }}
                text={`${i + 1}. ${fitName(entry.name, 18)}`}
                font={{ family: "WDXL Lubrifont", size: 24, weight: FontWeight.Regular }}
                align={"left"}
                baseline={"middle"}
                color={"#ffffff"}
                shadow={{ color: "#000000", blur: 4 }}
              />
            ))
        )}
        {top.slice(0, 3).map((entry, i) => (
          <TextLayer
            position={{ x: BAR_X + BAR_WIDTH, y: 176 + i * 36 }}
            text={entry.damage}
            font={{ family: "WDXL Lubrifont", size: 24, weight: FontWeight.Regular }}
            align={"right"}
            baseline={"middle"}
            color={colors.accent}
            shadow={{ color: "#000000", blur: 4 }}
          />
        ))}

        {/* Border overlay */}
        <MorphLayer
          layout={{ position: "absolute", width: WIDTH - 3, height: HEIGHT - 3, top: 1, left: 1 }}
          size={{ width: WIDTH - 3, height: HEIGHT - 3, radius: { all: 28 } }}
          color={colors.b}
          stroke={{ width: 3 }}
        />
      </MorphLayer>,
    );

    return renderScene(scene);
  }
}
