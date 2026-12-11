import { test } from "node:test";
import assert from "node:assert/strict";
import { BossCard } from "../src/helpers/canvas/BossCard";

test("the boss card is drawn as a PNG for every tier, with any HP", async () => {
  const base = {
    tier: "heavy" as const,
    emblem: "dragon",
    name: "Ancient Dragon",
    tierLabel: "Heavy",
    hp: 18_420,
    maxHp: 30_000,
    hpText: "18,420 / 30,000 · 61%",
    statusText: "leaves in 17h 20m",
    top: [{ name: "Dispersion", damage: "4,210" }],
    emptyText: "No hits yet",
  };
  const png = await new BossCard(base).render();
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], "PNG signature");

  for (const tier of ["light", "medium", "heavy"] as const)
    await new BossCard({ ...base, tier }).render();
  for (const hp of [0, 1, 30_000, -5, 99_999, Number.NaN])
    await new BossCard({ ...base, hp }).render();
  await new BossCard({ ...base, maxHp: 0 }).render();
  await new BossCard({ ...base, top: [], emblem: "unknown-key", name: "x".repeat(200) }).render();
});
