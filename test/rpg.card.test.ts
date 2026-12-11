import { test } from "node:test";
import assert from "node:assert/strict";
import { CharacterCard, wrapName } from "../src/helpers/canvas/CharacterCard";
import { defaultDisplayOptions } from "../src/types/helpers/UserSchema";

test("a long item name is split into two lines at most", () => {
  assert.deepEqual(wrapName("Rusty Blade"), ["Rusty Blade"]);
  const lines = wrapName("Gilded Ring of Everlasting Fortune");
  assert.equal(lines.length, 2);
  assert.ok(lines.every((line) => [...line].length <= 18));
  assert.deepEqual(wrapName("Supercalifragilisticexpialidocious Word"), [
    "Supercalifragilis…",
    "Word",
  ]);
});

test("the card is drawn as a PNG with every slot filled or empty, at any experience", async () => {
  const options = {
    avatar: "",
    name: "Dispersion",
    username: "hitomihiumi",
    level: 12,
    xp: 640,
    xpNeeded: 2000,
    labels: {
      level: "Level 12",
      xp: "640 / 2000 XP",
      cap: "Highest level now: 18",
      empty: "empty",
    },
    slots: [
      {
        slot: "weapon" as const,
        slotLabel: "Weapon",
        item: {
          name: "Dawnbreaker",
          rarity: "legendary" as const,
          upgrade: 10,
          stat: "+90 attack",
        },
      },
      { slot: "amulet" as const, slotLabel: "Amulet", item: null },
      {
        slot: "ring" as const,
        slotLabel: "Ring",
        item: { name: "Iron Ring", rarity: "common" as const, upgrade: 0, stat: "+5% luck" },
      },
    ],
    stats: [
      { label: "Attack", value: "90" },
      { label: "Crit chance", value: "5%" },
    ],
    displayOptions: { ...defaultDisplayOptions.profile, color: null, bio: null, icons: [] },
  };

  const png = await new CharacterCard(options).render();
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], "PNG signature");

  for (const xp of [0, 2000, 99_999, -5, Number.NaN]) {
    await new CharacterCard({ ...options, xp }).render();
  }
  await new CharacterCard({ ...options, xpNeeded: 0 }).render();
  await new CharacterCard({
    ...options,
    slots: options.slots.map((s) => ({ ...s, item: null })),
    stats: [],
  }).render();
});
