import fs from "node:fs";
import path from "node:path";
import { createScene, renderScene } from "../../src/helpers/canvas/scene";

const OUT = process.env.OUT ?? "/tmp/claude-0/s/078793543617/scratchpad/redesign/out";
const styles: Record<string, string> = { d: "./d-paper", e: "./e-ink", f: "./f-editorial" };

async function main() {
  const only = process.argv.slice(2);
  fs.mkdirSync(OUT, { recursive: true });
  for (const [key, file] of Object.entries(styles)) {
    if (only.length && !only.includes(key)) continue;
    if (!fs.existsSync(path.join(__dirname, `${file.slice(2)}.tsx`))) continue;
    const mod = await import(file);
    for (const card of ["rank", "profile", "balance", "levelup", "marriage"]) {
      const m = mod[card];
      const scene = createScene(m.width, m.height);
      scene.load(await m.build());
      const started = Date.now();
      const png = await renderScene(scene);
      fs.writeFileSync(path.join(OUT, `${key}-${card}.png`), png);
      console.log(`${key}-${card} ${m.width}x${m.height} ${Date.now() - started}ms ${png.length}b`);
    }
  }
}
main();
