import { CharacterCard } from "../../src/helpers/canvas/CharacterCard";
import { defaultDisplayOptions } from "../../src/types/helpers";

const out = process.argv[2] ?? "characterCard.png";
const avatar =
  process.argv[3] ?? "https://i.pinimg.com/736x/2d/d4/46/2dd446aad6d78e6f549a8d6572f0aa1d.jpg";

new CharacterCard({
  avatar,
  name: "Dispersion",
  username: "hitomihiumi",
  level: 12,
  xp: 640,
  xpNeeded: 2000,
  labels: { level: "Level 12", xp: "640 / 2000 XP", cap: "Highest level now: 18", empty: "empty" },
  slots: [
    {
      slot: "weapon",
      slotLabel: "Weapon",
      item: { name: "Stormcaller Blade", rarity: "epic", upgrade: 4, stat: "+35 attack" },
    },
    {
      slot: "amulet",
      slotLabel: "Amulet",
      item: { name: "Silver Locket", rarity: "rare", upgrade: 0, stat: "+4% crit chance" },
    },
    { slot: "ring", slotLabel: "Ring", item: null },
  ],
  stats: [
    { label: "Attack", value: "35" },
    { label: "Crit chance", value: "9%" },
    { label: "Luck", value: "0%" },
    { label: "Per message", value: "63" },
  ],
  displayOptions: { ...defaultDisplayOptions.profile, color: null, bio: null, icons: [] },
})
  .render()
  .then((buffer) => {
    require("fs").writeFileSync(out, buffer);
    process.exit(0);
  });
