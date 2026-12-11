import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG, itemDef, RARITIES, SLOTS, STARTER_ITEMS } from "../src/helpers/rpg/catalog";
import {
  applyXp,
  averageHitDamage,
  baseHitDamage,
  characterStats,
  itemStat,
  levelCap,
  requiredLevel,
  sellPrice,
  upgradeCost,
  xpToNext,
} from "../src/helpers/rpg/rules";
import { DEFAULT_RPG_SETTINGS, normalizeRpgSettings } from "../src/types/helpers/RpgSchema";

describe("RPG catalog", () => {
  test("has three names for every slot and rarity, all with unique keys", () => {
    assert.equal(CATALOG.length, SLOTS.length * RARITIES.length * 3);
    assert.equal(new Set(CATALOG.map((item) => item.key)).size, CATALOG.length);
    assert.equal(itemDef("ring_epic_2")?.slot, "ring");
    assert.equal(itemDef("ring_epic_2")?.rarity, "epic");
    assert.equal(itemDef("nope"), undefined);
  });

  test("the armory sells common gear only", () => {
    assert.equal(STARTER_ITEMS.length, 9);
    assert.ok(STARTER_ITEMS.every((item) => item.rarity === "common"));
  });
});

describe("RPG rules", () => {
  test("stats follow the table and grow by a tenth of the base per upgrade", () => {
    assert.equal(itemStat("weapon", "common", 0), 5);
    assert.equal(itemStat("weapon", "legendary", 0), 45);
    assert.equal(itemStat("weapon", "common", 10), 10);
    assert.equal(itemStat("amulet", "epic", 0), 7);
    assert.equal(itemStat("amulet", "epic", 7), 11.9);
    assert.equal(itemStat("ring", "rare", 3), 13);
  });

  test("the level an item needs rises by two for every upgrade", () => {
    assert.equal(requiredLevel("common", 0), 1);
    assert.equal(requiredLevel("rare", 0), 5);
    assert.equal(requiredLevel("epic", 0), 10);
    assert.equal(requiredLevel("legendary", 0), 20);
    assert.equal(requiredLevel("rare", 3), 11);
  });

  test("upgrade costs rise with the target level and the rarity; cores start at +6", () => {
    assert.deepEqual(upgradeCost("common", 0), { shards: 2, cores: 0, coins: 100, level: 3 });
    assert.deepEqual(upgradeCost("epic", 4), { shards: 20, cores: 0, coins: 1500, level: 20 });
    assert.deepEqual(upgradeCost("epic", 5), { shards: 24, cores: 1, coins: 1800, level: 22 });
    assert.equal(upgradeCost("legendary", 9).cores, 5);
  });

  test("an item is sold for 40 % of its price", () => {
    assert.equal(sellPrice("common"), 120);
    assert.equal(sellPrice("legendary"), 8000);
  });

  test("the level cap is twice the level of the chat, at least five; fixed without the level system", () => {
    assert.equal(levelCap(1, true, 20), 5);
    assert.equal(levelCap(2, true, 20), 5);
    assert.equal(levelCap(7, true, 20), 14);
    assert.equal(levelCap(50, false, 20), 20);
  });

  test("experience levels the character up to the cap and keeps adding up there", () => {
    assert.equal(xpToNext(1), 350);
    assert.deepEqual(applyXp(1, 0, 349, 5), { level: 1, xp: 349, levelsGained: 0 });
    assert.deepEqual(applyXp(1, 0, 350, 5), { level: 2, xp: 0, levelsGained: 1 });
    // 350 + 500 gets from level 1 to 3 with 10 left over
    assert.deepEqual(applyXp(1, 0, 860, 5), { level: 3, xp: 10, levelsGained: 2 });
    const capped = applyXp(5, 100, 100_000, 5);
    assert.equal(capped.level, 5);
    assert.equal(capped.xp, 100_100);
    // the cap rises: the experience that waited pays off
    assert.ok(applyXp(5, capped.xp, 0, 8).level > 5);
    // a lower cap never takes a level away
    assert.equal(applyXp(9, 0, 10, 5).level, 9);
    // the column is a 32-bit integer
    assert.equal(applyXp(5, 1_999_999_999, 500, 5).xp, 2_000_000_000);
  });

  test("worn gear adds up; a message hits for 10 + attack + level, critical hits counted on average", () => {
    const none = characterStats([]);
    assert.deepEqual(none, { attack: 0, critChance: 5, critMultiplier: 1.5, luck: 0 });

    const stats = characterStats([
      { slot: "weapon", rarity: "epic", upgrade: 4 },
      { slot: "amulet", rarity: "rare", upgrade: 0 },
      { slot: "ring", rarity: "legendary", upgrade: 0 },
    ]);
    assert.equal(stats.attack, 35);
    assert.equal(stats.critChance, 9);
    assert.equal(stats.luck, 30);

    assert.equal(baseHitDamage(12, 35), 57);
    assert.equal(averageHitDamage(12, stats), Math.round(57 * (1 + 0.09 * 0.5)));
    assert.equal(
      characterStats([{ slot: "amulet", rarity: "legendary", upgrade: 10 }]).critChance,
      25,
    );
  });
});

describe("RPG settings", () => {
  test("fill the gaps and keep the numbers in range", () => {
    assert.deepEqual(normalizeRpgSettings(null), DEFAULT_RPG_SETTINGS);
    assert.deepEqual(
      normalizeRpgSettings({ enabled: true, fallback_cap: 9999, starter_price: -5 }),
      {
        enabled: true,
        fallback_cap: 200,
        starter_price: 1,
      },
    );
    assert.equal(normalizeRpgSettings({ enabled: "yes" }).enabled, false);
  });
});
