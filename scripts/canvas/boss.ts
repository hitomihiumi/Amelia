import { BossCard } from "../../src/helpers/canvas/BossCard";

const out = process.argv[2] ?? "bossCard.png";
const tier = (process.argv[3] ?? "heavy") as "light" | "medium" | "heavy";
const emblem = process.argv[4] ?? "dragon";

new BossCard({
  tier,
  emblem,
  name: "Ancient Dragon",
  tierLabel: "Heavy",
  hp: 18420,
  maxHp: 30000,
  hpText: "18,420 / 30,000 · 61%",
  statusText: "leaves in 17h 20m",
  top: [
    { name: "Dispersion", damage: "4,210" },
    { name: "Mayari", damage: "3,890" },
    { name: "Amelia Fan", damage: "2,115" },
  ],
  emptyText: "No hits yet",
})
  .render()
  .then((buffer) => {
    require("fs").writeFileSync(out, buffer);
    process.exit(0);
  });
