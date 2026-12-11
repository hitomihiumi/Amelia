/** @jsx createElement */
import {
  Filters,
  FontWeight,
  Gradient,
  Group,
  ImageLayer,
  MorphLayer,
  Path2DLayer,
  TextLayer,
  createElement,
} from "@nmmty/lazycanvas";
import type { ProfileCardDisplayOptions } from "../../types/helpers";
import type { Rarity, Slot } from "../rpg/catalog";
import { cardBackgroundLayers } from "./cardBackground";
import { fitName } from "./MarriageCard";
import { Path2D, createScene, renderScene } from "./scene";

const WIDTH = 736;
const HEIGHT = 400;
const BAR_X = 170;
const BAR_WIDTH = 536;

export const RARITY_COLOR: Record<Rarity, string> = {
  common: "#aeb4bb",
  rare: "#4f9dff",
  epic: "#b66dff",
  legendary: "#ffb02e",
};

/** Simple line icons on a 24 × 24 grid, one per slot. Drawn here, so there is nothing to license. */
const ICONS: Record<Slot, string> = {
  weapon:
    "M20 4 L10 14 M7.5 11.5 L12.5 16.5 M10 14 L6 18 M5 19 m-1 0 a1 1 0 1 0 2 0 a1 1 0 1 0 -2 0 M20 4 L20 8 M20 4 L16 4",
  amulet: "M6 3 C6 9 9 11 12 11 C15 11 18 9 18 3 M12 11 L16 15 L12 21 L8 15 Z M8 15 L16 15",
  ring: "M5 15 a7 5.5 0 1 0 14 0 a7 5.5 0 1 0 -14 0 M9.5 9.5 L8 6.5 L10 4 L14 4 L16 6.5 L14.5 9.5",
};

/** A name split into at most two lines of about `width` characters. */
export function wrapName(name: string, width = 16): string[] {
  if (name.length <= width) return [name];
  const words = name.split(" ");
  const lines: string[] = [""];
  for (const word of words) {
    const last = lines[lines.length - 1];
    if (last && `${last} ${word}`.length > width && lines.length < 2) lines.push(word);
    else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  }
  return lines.map((line) => fitName(line, width + 2));
}

export interface CharacterCardSlot {
  slot: Slot;
  slotLabel: string;
  item: null | { name: string; rarity: Rarity; upgrade: number; stat: string };
}

export interface CharacterCardOptions {
  avatar: string;
  name: string;
  username: string;
  level: number;
  xp: number;
  xpNeeded: number;
  labels: { level: string; xp: string; cap: string; empty: string };
  slots: CharacterCardSlot[];
  /** Label and value of every chip at the bottom. */
  stats: Array<{ label: string; value: string }>;
  displayOptions: ProfileCardDisplayOptions;
  background?: Buffer | null;
}

/** The card of a character, drawn like the profile, rank and balance cards. */
export class CharacterCard {
  data: CharacterCardOptions;

  constructor(data: CharacterCardOptions) {
    this.data = data;
  }

  async render() {
    const { displayOptions: colors, labels } = this.data;
    const solid = colors.solid;
    const ratio = this.data.xpNeeded > 0 ? this.data.xp / this.data.xpNeeded : 0;
    const fill = Math.max(
      30,
      Math.round((BAR_WIDTH - 6) * Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0))),
    );

    const barGradient = new Gradient()
      .setType("linear")
      .setPoints({ x: BAR_X + 3, y: 120 }, { x: BAR_X + BAR_WIDTH - 3, y: 120 })
      .setStops(
        { offset: Number((fill / (BAR_WIDTH - 6)).toFixed(3)), color: "#ffffff" },
        {
          offset: Number((fill / (BAR_WIDTH - 6)).toFixed(3)) + 0.001,
          color: solid.second_component,
        },
      );

    const blob = (cx: number, cy: number) => {
      const path = new Path2D();
      path.ellipse(cx, cy, 420, 230, 0, 0, Math.PI * 2);
      return path;
    };

    const tileWidth = 216;
    const tileGap = 20;
    const tileTop = 170;
    const tileHeight = 150;

    const tile = (entry: CharacterCardSlot, index: number) => {
      const x = 30 + index * (tileWidth + tileGap);
      const color = entry.item ? RARITY_COLOR[entry.item.rarity] : "#6b7280";
      const lines = entry.item ? wrapName(entry.item.name) : [labels.empty];
      return (
        <Group layout={{ position: "absolute", left: 0, top: 0, width: WIDTH, height: HEIGHT }}>
          {entry.item ? (
            <MorphLayer
              layout={{ position: "absolute", left: x + 10, top: tileTop + 10 }}
              size={{ width: tileWidth - 20, height: tileHeight - 20, radius: { all: 20 } }}
              color={color}
              opacity={0.35}
              filter={Filters.blur(18)}
            />
          ) : null}
          <MorphLayer
            layout={{ position: "absolute", left: x, top: tileTop }}
            size={{ width: tileWidth, height: tileHeight, radius: { all: 22 } }}
            color={"#000000"}
            opacity={0.45}
          />
          <MorphLayer
            layout={{ position: "absolute", left: x, top: tileTop }}
            size={{ width: tileWidth, height: tileHeight, radius: { all: 22 } }}
            color={color}
            stroke={{ width: 3 }}
          />
          <Path2DLayer
            path2D={new Path2D(ICONS[entry.slot])}
            transform={{ scale: { x: 2, y: 2 }, translate: { x: x + 16, y: tileTop + 14 } }}
            stroke={{ width: 1.6, join: "round", cap: "round" }}
            color={color}
          />
          <TextLayer
            position={{ x: x + 74, y: tileTop + 38 }}
            text={entry.slotLabel}
            font={{ family: "WDXL Lubrifont", size: 18, weight: FontWeight.Regular }}
            align={"left"}
            baseline={"middle"}
            color={"#ffffff"}
            opacity={0.75}
            shadow={{ color: "#000000", blur: 4 }}
          />
          {entry.item && entry.item.upgrade > 0 ? (
            <TextLayer
              position={{ x: x + tileWidth - 14, y: tileTop + 38 }}
              text={`+${entry.item.upgrade}`}
              font={{ family: "WDXL Lubrifont", size: 24, weight: FontWeight.Regular }}
              align={"right"}
              baseline={"middle"}
              color={color}
              shadow={{ color: "#000000", blur: 4 }}
            />
          ) : null}
          {lines.map((line, i) => (
            <TextLayer
              position={{ x: x + 16, y: tileTop + 80 + i * 24 }}
              text={line}
              font={{ family: "WDXL Lubrifont", size: 21, weight: FontWeight.Regular }}
              align={"left"}
              baseline={"middle"}
              color={entry.item ? "#ffffff" : "#9ca3af"}
              shadow={{ color: "#000000", blur: 4 }}
            />
          ))}
          {entry.item ? (
            <TextLayer
              position={{ x: x + 16, y: tileTop + tileHeight - 20 }}
              text={entry.item.stat}
              font={{ family: "WDXL Lubrifont", size: 16, weight: FontWeight.Regular }}
              align={"left"}
              baseline={"middle"}
              color={color}
              shadow={{ color: "#000000", blur: 4 }}
            />
          ) : null}
        </Group>
      );
    };

    const chipWidth = 160;
    const chipGap = 18;
    const chip = (entry: { label: string; value: string }, index: number) => {
      const x = 30 + index * (chipWidth + chipGap);
      return (
        <Group layout={{ position: "absolute", left: 0, top: 0, width: WIDTH, height: HEIGHT }}>
          <MorphLayer
            layout={{ position: "absolute", left: x, top: 340 }}
            size={{ width: chipWidth, height: 40, radius: { all: 20 } }}
            color={"#ffffff"}
          />
          <TextLayer
            position={{ x: x + 16, y: 360 }}
            text={entry.label}
            font={{ family: "WDXL Lubrifont", size: 15, weight: FontWeight.Regular }}
            align={"left"}
            baseline={"middle"}
            color={solid.second_component}
          />
          <TextLayer
            position={{ x: x + chipWidth - 16, y: 360 }}
            text={entry.value}
            font={{ family: "WDXL Lubrifont", size: 19, weight: FontWeight.Regular }}
            align={"right"}
            baseline={"middle"}
            color={"#000000"}
          />
        </Group>
      );
    };

    const scene = createScene(WIDTH, HEIGHT);

    scene.load(
      <MorphLayer
        layout={{ width: WIDTH, height: HEIGHT, padding: 0 }}
        size={{ width: WIDTH, height: HEIGHT, radius: { all: 30 } }}
        color={solid.bg_color}
      >
        {this.data.background ? (
          cardBackgroundLayers(this.data.background, colors.dim ?? 30, WIDTH, HEIGHT, 30)
        ) : (
          <Group layout={{ position: "absolute", width: "100%", height: "100%" }}>
            <Path2DLayer
              path2D={blob(WIDTH / 2, HEIGHT * 0.5)}
              color={solid.first_component}
              filter={Filters.blur(50)}
              globalComposite={"source-atop"}
            />
            <Path2DLayer
              path2D={blob(WIDTH / 2, HEIGHT * 0.55)}
              color={solid.second_component}
              filter={Filters.blur(40)}
              globalComposite={"source-atop"}
            />
            <Path2DLayer
              path2D={blob(WIDTH / 2, HEIGHT * 0.72)}
              color={solid.third_component}
              filter={Filters.blur(80)}
            />
          </Group>
        )}

        {/* Avatar */}
        <Group layout={{ position: "absolute", left: 30, top: 28, width: 120, height: 120 }}>
          <ImageLayer
            size={{ width: 120, height: 120, radius: { all: 60 } }}
            src={this.data.avatar}
            placeholder={{ color: solid.third_component, stroke: solid.second_component }}
          />
          <MorphLayer
            layout={{ position: "absolute" }}
            size={{ width: 120, height: 120, radius: { all: 60 } }}
            color={solid.second_component}
            stroke={{ width: 3 }}
          />
        </Group>

        <TextLayer
          position={{ x: BAR_X, y: 52 }}
          text={fitName(this.data.name, 22)}
          font={{ family: "WDXL Lubrifont", size: 38, weight: FontWeight.Regular }}
          align={"left"}
          baseline={"middle"}
          color={"#ffffff"}
          shadow={{ color: "#000000", blur: 4 }}
        />
        <TextLayer
          position={{ x: BAR_X, y: 84 }}
          text={`@${fitName(this.data.username, 26)}`}
          font={{ family: "WDXL Lubrifont", size: 20, weight: FontWeight.Regular }}
          align={"left"}
          baseline={"middle"}
          color={"#ffffff"}
          opacity={0.75}
          shadow={{ color: "#000000", blur: 4 }}
        />

        {/* Level and experience */}
        <MorphLayer
          layout={{ position: "absolute", left: BAR_X, top: 102 }}
          size={{ width: BAR_WIDTH, height: 36, radius: { all: 18 } }}
          color={"#ffffff"}
        />
        <MorphLayer
          layout={{ position: "absolute", left: BAR_X + 3, top: 105 }}
          size={{ width: fill, height: 30, radius: { all: 15 } }}
          color={solid.second_component}
        />
        <TextLayer
          position={{ x: BAR_X + 20, y: 120 }}
          text={labels.level}
          font={{ family: "WDXL Lubrifont", size: 17, weight: FontWeight.Regular }}
          align={"left"}
          baseline={"middle"}
          color={barGradient}
        />
        <TextLayer
          position={{ x: BAR_X + BAR_WIDTH - 20, y: 120 }}
          text={labels.xp}
          font={{ family: "WDXL Lubrifont", size: 17, weight: FontWeight.Regular }}
          align={"right"}
          baseline={"middle"}
          color={barGradient}
        />
        <TextLayer
          position={{ x: BAR_X + BAR_WIDTH, y: 152 }}
          text={labels.cap}
          font={{ family: "WDXL Lubrifont", size: 16, weight: FontWeight.Regular }}
          align={"right"}
          baseline={"middle"}
          color={"#ffffff"}
          opacity={0.75}
          shadow={{ color: "#000000", blur: 4 }}
        />

        {this.data.slots.map(tile)}
        {this.data.stats.map(chip)}

        {/* Border Overlay */}
        <MorphLayer
          layout={{ position: "absolute", width: WIDTH - 3, height: HEIGHT - 3, top: 1, left: 1 }}
          size={{ width: WIDTH - 3, height: HEIGHT - 3, radius: { all: 28 } }}
          color={solid.second_component}
          stroke={{ width: 3 }}
        />
      </MorphLayer>,
    );

    return renderScene(scene);
  }
}
