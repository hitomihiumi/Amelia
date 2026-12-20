import fs from "node:fs";
import path from "node:path";
import { createScene, renderScene } from "../../src/helpers/canvas/scene";
import { defaultDisplayOptions } from "../../src/types/helpers";
import { avatarBuffer } from "./kit";
import { cards } from "./g-base";
import { type CardOptions, makeTheme } from "./theme";

const OUT = process.env.OUT ?? "/tmp/claude-0/s/078793543617/scratchpad/redesign/out";

/** What members might plausibly set, from the untouched defaults to colours that are a bad idea. */
const themes: Record<string, { options: CardOptions; picture?: boolean }> = {
  default: { options: { ...defaultDisplayOptions.rank } },
  paper: { options: { solid: { bg_color: "#f4f1ea", first_component: "#1b1a18", second_component: "#2f6f4e", third_component: "#e6e1d4" } } },
  slate: { options: { solid: { bg_color: "#111827", first_component: "#e5e7eb", second_component: "#38bdf8", third_component: "#1f2937" } } },
  rose: { options: { solid: { bg_color: "#2a1620", first_component: "#fbe9ef", second_component: "#ff7aa8", third_component: "#43212f" } } },
  chaos: { options: { solid: { bg_color: "#ff5ca8", first_component: "#fff200", second_component: "#ffe6f1", third_component: "#ff5ca8" } } },
  picture: { options: { ...defaultDisplayOptions.rank, dim: 40 }, picture: true },
};

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, { options, picture }] of Object.entries(themes)) {
    const set = cards(makeTheme(options, picture ? avatarBuffer : null, process.env.MATERIAL === "flat" ? "flat" : "acrylic"));
    for (const [card, m] of Object.entries(set)) {
      const scene = createScene(m.width, m.height);
      scene.load(await m.build());
      fs.writeFileSync(path.join(OUT, `${process.env.MATERIAL === "flat" ? "f" : "t"}-${name}-${card}.png`), await renderScene(scene));
    }
    console.log(name, "ok");
  }
}
main();
