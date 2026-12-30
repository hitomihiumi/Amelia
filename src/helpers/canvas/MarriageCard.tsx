/** @jsx createElement */
import {
  Filters,
  FontWeight,
  Gradient,
  Group,
  Image as ImageLayer,
  Morph as MorphLayer,
  Path2D as Path2DLayer,
  Text as TextLayer,
  createElement,
} from "@nmmty/lazycanvas";
import type { ProfileCardDisplayOptions } from "../../types/helpers";
import { cardBackgroundLayers } from "./cardBackground";
import { Path2D, createScene, renderScene } from "./scene";

const WIDTH = 736;
const HEIGHT = 300;
const AVATAR = 130;
const BAR_WIDTH = 696;

/** The shape of a heart on a 24 × 24 grid. */
const HEART =
  "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z";

/** Cuts a name that would not fit under an avatar. */
export function fitName(name: string, max = 14): string {
  const chars = [...name];
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : name;
}

/**
 * The card of a married couple, drawn like the profile, rank and balance cards: the colours and the
 * picture are the ones the member chose for their profile.
 */
export class MarriageCard {
  data: MarriageCardOptions;

  constructor(data: MarriageCardOptions) {
    this.data = data;
  }

  async render() {
    const { displayOptions: colors, left, right, labels } = this.data;
    const solid = colors.solid;
    const progress = Number.isFinite(this.data.progress)
      ? Math.min(1, Math.max(0, this.data.progress))
      : 0;
    const fill = Math.max(30, Math.round((BAR_WIDTH - 6) * progress));

    const gradient = new Gradient()
      .setType("linear")
      .setPoints({ x: 23, y: 262 }, { x: 20 + BAR_WIDTH - 3, y: 262 })
      .setStops(
        { offset: Number((fill / (BAR_WIDTH - 6)).toFixed(3)), color: "#ffffff" },
        {
          offset: Math.min(1, Number((fill / (BAR_WIDTH - 6)).toFixed(3)) + 0.001),
          color: solid.second_component,
        },
      );

    const blob = (rx: number, ry: number, cx: number, cy: number) => {
      const path = new Path2D();
      path.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      return path;
    };

    const person = (side: "left" | "right", who: MarriageCardPerson) => {
      const x = side === "left" ? 35 : WIDTH - 35 - AVATAR;
      return (
        <Group
          layout={{ position: "absolute", left: x - 25, top: 22, width: AVATAR + 50, height: 230 }}
        >
          <Group layout={{ position: "absolute", left: 25, top: 0, width: AVATAR, height: AVATAR }}>
            <ImageLayer
              size={{ width: AVATAR, height: AVATAR, radius: { all: AVATAR / 2 } }}
              src={who.avatar}
              placeholder={{ color: solid.third_component, stroke: solid.second_component }}
            />
            <MorphLayer
              layout={{ position: "absolute" }}
              size={{ width: AVATAR, height: AVATAR, radius: { all: AVATAR / 2 } }}
              color={solid.second_component}
              stroke={{ width: 3 }}
            />
          </Group>
          <TextLayer
            position={{ x: (AVATAR + 50) / 2, y: AVATAR + 22 }}
            text={fitName(who.name)}
            font={{ family: "WDXL Lubrifont", size: 28, weight: FontWeight.Regular }}
            align={"center"}
            baseline={"middle"}
            color={"#ffffff"}
            shadow={{ color: "#000000", blur: 4 }}
          />
          <TextLayer
            position={{ x: (AVATAR + 50) / 2, y: AVATAR + 52 }}
            text={`@${fitName(who.username, 18)}`}
            font={{ family: "WDXL Lubrifont", size: 18, weight: FontWeight.Regular }}
            align={"center"}
            baseline={"middle"}
            color={"#ffffff"}
            opacity={0.75}
            shadow={{ color: "#000000", blur: 4 }}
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
              path2D={blob(400, 200, WIDTH / 2, HEIGHT * 0.5)}
              color={solid.first_component}
              filter={Filters.blur(50)}
              globalComposite={"source-atop"}
            />
            <Path2DLayer
              path2D={blob(400, 200, WIDTH / 2, HEIGHT * 0.55)}
              color={solid.second_component}
              filter={Filters.blur(40)}
              globalComposite={"source-atop"}
            />
            <Path2DLayer
              path2D={blob(400, 200, WIDTH / 2, HEIGHT * 0.7)}
              color={solid.third_component}
              filter={Filters.blur(80)}
            />
          </Group>
        )}

        {person("left", left)}
        {person("right", right)}

        {/* The heart between the two */}
        <MorphLayer
          layout={{ position: "absolute", left: WIDTH / 2 - 40, top: 30, width: 80, height: 80 }}
          size={{ width: 80, height: 80, radius: { all: 40 } }}
          color={"#ffffff"}
          opacity={0.6}
        />
        <Path2DLayer
          path2D={new Path2D(HEART)}
          transform={{
            scale: { x: 2.5, y: 2.5 },
            translate: { x: WIDTH / 2 - 30, y: 40 },
          }}
          color={solid.second_component}
        />

        <TextLayer
          position={{ x: WIDTH / 2, y: 135 }}
          text={labels.title}
          font={{ family: "WDXL Lubrifont", size: 30, weight: FontWeight.Regular }}
          align={"center"}
          baseline={"middle"}
          color={"#ffffff"}
          shadow={{ color: "#000000", blur: 4 }}
        />
        <TextLayer
          position={{ x: WIDTH / 2, y: 168 }}
          text={`${labels.since}: ${labels.sinceValue}`}
          font={{ family: "WDXL Lubrifont", size: 18, weight: FontWeight.Regular }}
          align={"center"}
          baseline={"middle"}
          color={"#ffffff"}
          opacity={0.85}
          shadow={{ color: "#000000", blur: 4 }}
        />
        <MorphLayer
          layout={{ position: "absolute", left: WIDTH / 2 - 120, top: 192, width: 240, height: 35 }}
          size={{ width: 240, height: 35, radius: { all: 17.5 } }}
          color={"#ffffff"}
        />
        <TextLayer
          position={{ x: WIDTH / 2, y: 192 + 18 }}
          text={labels.togetherValue}
          font={{ family: "WDXL Lubrifont", size: 22, weight: FontWeight.Regular }}
          align={"center"}
          baseline={"middle"}
          color={"#000000"}
        />

        {/* How far it is to the next milestone */}
        <MorphLayer
          layout={{ position: "absolute", left: 20, top: 244, width: BAR_WIDTH, height: 36 }}
          size={{ width: BAR_WIDTH, height: 36, radius: { all: 18 } }}
          color={"#ffffff"}
        />
        <MorphLayer
          layout={{ position: "absolute", left: 23, top: 247 }}
          size={{ width: fill, height: 30, radius: { all: 15 } }}
          color={solid.second_component}
        />
        <TextLayer
          position={{ x: 40, y: 262 }}
          text={labels.next}
          font={{ family: "WDXL Lubrifont", size: 16, weight: FontWeight.Regular }}
          align={"left"}
          baseline={"middle"}
          color={gradient}
        />
        <TextLayer
          position={{ x: 20 + BAR_WIDTH - 20, y: 262 }}
          text={labels.nextValue}
          font={{ family: "WDXL Lubrifont", size: 16, weight: FontWeight.Regular }}
          align={"right"}
          baseline={"middle"}
          color={gradient}
        />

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

export interface MarriageCardPerson {
  avatar: string;
  name: string;
  username: string;
}

export interface MarriageCardOptions {
  left: MarriageCardPerson;
  right: MarriageCardPerson;
  /** Everything written on the card, already in the language of the server. */
  labels: {
    title: string;
    since: string;
    sinceValue: string;
    togetherValue: string;
    next: string;
    nextValue: string;
  };
  /** How far the couple is to the next milestone, from 0 to 1. */
  progress: number;
  displayOptions: ProfileCardDisplayOptions;
  background?: Buffer | null;
}
