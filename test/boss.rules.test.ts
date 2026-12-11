import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  BOSS,
  contributionCap,
  customBossLimit,
  duplicateKey,
  hitDamage,
  hpBar,
  messageAllowed,
  messageLength,
  participationThreshold,
  pickItemKey,
  pickRarity,
  planCoins,
  planLoot,
  scaledHp,
  scheduleSlot,
} from "../src/helpers/boss/rules";
import { itemDef } from "../src/helpers/rpg/catalog";
import { DEFAULT_BOSS_SETTINGS, normalizeBossSettings } from "../src/types/helpers/BossSchema";

const settings = DEFAULT_BOSS_SETTINGS;
const stats = { attack: 35, critChance: 9, critMultiplier: 1.5, luck: 0 };

describe("boss HP", () => {
  test("is scaled by the active members, between half and five times", () => {
    assert.equal(scaledHp(12_000, 20), 12_000);
    assert.equal(scaledHp(12_000, 40), 24_000);
    assert.equal(scaledHp(12_000, 1), 6_000);
    assert.equal(scaledHp(12_000, 0), 6_000);
    assert.equal(scaledHp(12_000, 10_000), 60_000);
    assert.equal(scaledHp(12_000, Number.NaN), 12_000, "unknown activity means the default server");
    assert.ok(scaledHp(1, 20) >= 1);
  });
});

describe("what counts as a hit", () => {
  test("links, mentions, custom emoji and spaces do not count towards the length", () => {
    assert.equal(messageLength("hello"), 5);
    assert.equal(messageLength("hi   there"), 7);
    assert.equal(messageLength("https://example.com/very/long/link/here"), 0);
    assert.equal(messageLength("<@123456789012345678> <a:wave:123456789012345678> ok"), 2);
    assert.equal(messageLength("😀".repeat(8)), 8, "counts characters, not code units");
  });

  test("two messages that differ in case or spaces are the same one", () => {
    assert.equal(duplicateKey("Hello   World"), duplicateKey("  hello world "));
    assert.notEqual(duplicateKey("hello world"), duplicateKey("hello worlds"));
  });

  test("channel lists, role blacklist and the minimum length", () => {
    const base = { ...settings, min_length: 8 };
    const ok = (s: typeof base, channel: string, roles: string[], text = "a long enough text") =>
      messageAllowed(s, channel, roles, text);

    assert.equal(ok(base, "1", []), true);
    assert.equal(ok(base, "1", [], "short"), false);
    assert.equal(ok({ ...base, channels_blacklist: ["1"] }, "1", []), false);
    assert.equal(ok({ ...base, channels_blacklist: ["1"] }, "2", []), true);
    assert.equal(ok({ ...base, channels_whitelist: ["2"] }, "1", []), false);
    assert.equal(ok({ ...base, channels_whitelist: ["2"] }, "2", []), true);
    assert.equal(ok({ ...base, roles_blacklist: ["r"] }, "1", ["x", "r"]), false);
    assert.equal(ok({ ...base, roles_blacklist: ["r"] }, "1", ["x"]), true);
  });
});

describe("damage", () => {
  test("is 10 + attack + level, a critical hit does 1.5 times that, and the text does not matter", () => {
    assert.deepEqual(
      hitDamage(12, stats, () => 0.99),
      { damage: 57, crit: false },
    );
    assert.deepEqual(
      hitDamage(12, stats, () => 0.05),
      { damage: 85, crit: true },
    );
    assert.deepEqual(
      hitDamage(1, { ...stats, attack: 0, critChance: 0 }, () => 0),
      {
        damage: 11,
        crit: false,
      },
    );
  });

  test("the cap and the threshold follow the HP of the boss", () => {
    assert.equal(contributionCap(12_000, settings), 3_000);
    assert.equal(participationThreshold(12_000, settings), 60);
    assert.equal(participationThreshold(100, settings), 1, "at least one point of damage");
    assert.equal(participationThreshold(12_000, { participation_permille: 0 }), 1);
  });
});

describe("coins", () => {
  const fighters = [
    { userId: "a", damage: 6_000 },
    { userId: "b", damage: 3_000 },
    { userId: "c", damage: 2_000 },
    { userId: "d", damage: 900 },
    { userId: "e", damage: 100 },
    { userId: "f", damage: 20 }, // under 0.5 % of 12000 = 60
  ];
  const plan = (over = {}) =>
    planCoins({
      outcome: "won",
      pool: 5_000,
      maxHp: 12_000,
      fighters,
      lastHitUserId: "d",
      settings,
      ...over,
    });

  test("a won fight never pays more than the pool, and nobody gets more than 30 % of it", () => {
    const result = plan();
    assert.ok(result.paid <= 5_000);
    for (const coins of result.coins.values()) assert.ok(coins <= 1_500);
    assert.equal(result.coins.get("a"), 1_500, "the biggest share is cut to the cap");
  });

  test("somebody under the threshold gets nothing", () => {
    const result = plan();
    assert.equal(result.coins.has("f"), false);
    assert.deepEqual(
      result.eligible.map((f) => f.userId),
      ["a", "b", "c", "d", "e"],
    );
  });

  test("the top three and the last hit are paid extra", () => {
    const withBonuses = plan();
    const noBonuses = plan({
      settings: {
        ...settings,
        share_top3: 0,
        share_last_hit: 0,
        share_equal: 0,
        share_proportional: 100,
      },
    });
    assert.ok(withBonuses.coins.get("b")! > 0);
    // d is fourth: no top-three money, but the last hit and the equal part
    assert.ok(withBonuses.coins.get("d")! > noBonuses.coins.get("d")!);
    assert.ok(
      withBonuses.coins.get("e")! > noBonuses.coins.get("e")!,
      "the equal part reaches the weakest participant",
    );
    // d: 70 % of the pool by its share (900 of 12020), 5 % for the last hit, a fifth of the 10 % equal part
    assert.equal(withBonuses.coins.get("d"), Math.floor((3_500 * 900) / 12_020) + 250 + 100);
  });

  test("the last hit pays nothing to somebody who is not a participant", () => {
    const result = plan({ lastHitUserId: "f" });
    assert.equal(result.coins.has("f"), false);
  });

  test("a boss that fled pays 40 % of the pool, proportionally, with no bonuses", () => {
    const result = plan({ outcome: "escaped" });
    assert.ok(result.paid <= 2_000);
    assert.ok(result.paid > 1_800, "rounding only costs a few coins");
    const a = result.coins.get("a")!;
    const b = result.coins.get("b")!;
    assert.ok(Math.abs(a / b - 2) < 0.01, "paid by damage");
  });

  test("an empty fight or an empty pool pays nobody", () => {
    assert.equal(plan({ fighters: [] }).paid, 0);
    assert.equal(plan({ pool: 0 }).paid, 0);
    assert.equal(plan({ fighters: [{ userId: "a", damage: 0 }] }).paid, 0);
  });

  test("a lone fighter is capped as well", () => {
    const result = plan({ fighters: [{ userId: "a", damage: 12_000 }], lastHitUserId: "a" });
    assert.equal(result.coins.get("a"), 1_500);
  });
});

describe("loot", () => {
  const always = () => 0;
  const never = () => 0.999;

  test("a fled boss gives half the shards and experience, and no cores or items", () => {
    const won = planLoot({ outcome: "won", tier: "heavy", share: 0.2, luck: 0, roll: never });
    const fled = planLoot({ outcome: "escaped", tier: "heavy", share: 0.2, luck: 0, roll: always });
    assert.equal(fled.cores, 0);
    assert.equal(fled.itemRarity, null);
    assert.equal(fled.shards, Math.floor(won.shards / 2));
    assert.equal(fled.xp, Math.round((won.xp / BOSS.winXpFactor) * BOSS.escapeXpFactor));
  });

  test("experience grows with the share and is capped by the boss", () => {
    const small = planLoot({ outcome: "won", tier: "medium", share: 0.001, luck: 0, roll: never });
    const big = planLoot({ outcome: "won", tier: "medium", share: 0.5, luck: 0, roll: never });
    assert.ok(small.xp < big.xp);
    assert.equal(big.xp, Math.round(250 * 1 * 1.5));
    assert.equal(small.xp, Math.round(250 * (0.25 + 0.075 * 0.1) * 1.5));
  });

  test("shards: 3 plus the share of the pool of the tier", () => {
    assert.equal(
      planLoot({ outcome: "won", tier: "light", share: 0, luck: 0, roll: never }).shards,
      3,
    );
    assert.equal(
      planLoot({ outcome: "won", tier: "light", share: 1, luck: 0, roll: never }).shards,
      23,
    );
  });

  test("only a heavy boss drops cores", () => {
    assert.equal(
      planLoot({ outcome: "won", tier: "medium", share: 1, luck: 0, roll: always }).cores,
      0,
    );
    assert.equal(
      planLoot({ outcome: "won", tier: "heavy", share: 0.1, luck: 0, roll: always }).cores,
      1,
    );
    assert.equal(
      planLoot({ outcome: "won", tier: "heavy", share: 0.1, luck: 0, roll: never }).cores,
      0,
    );
  });

  test("luck makes an item more likely; the chance never reaches certainty", () => {
    const rolls = (point: number) =>
      planLoot({ outcome: "won", tier: "light", share: 0.05, luck: 0, roll: () => point })
        .itemRarity;
    const lucky = (point: number) =>
      planLoot({ outcome: "won", tier: "light", share: 0.05, luck: 100, roll: () => point })
        .itemRarity;
    // chance = 0.2 * 1.0 * 0.75 * 1.5 = 0.225 without luck, 0.45 with +100 %
    assert.equal(rolls(0.3), null);
    assert.equal(lucky(0.3) !== null, true);
    assert.equal(
      planLoot({ outcome: "won", tier: "light", share: 1, luck: 10_000, roll: () => 0.96 })
        .itemRarity,
      null,
    );
  });

  test("the rarity follows the weights of the tier; a light boss never drops a legendary", () => {
    const light = BOSS.tiers.light.rarity;
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) seen.add(pickRarity(light, i / 1000));
    assert.deepEqual([...seen].sort(), ["common", "epic", "rare"]);
    assert.equal(pickRarity(BOSS.tiers.heavy.rarity, 0.999), "legendary");
    assert.equal(pickRarity(BOSS.tiers.heavy.rarity, 0), "common");
  });

  test("an item key is always one of the catalog", () => {
    for (const roll of [0, 0.34, 0.5, 0.99, 0.999999]) {
      assert.ok(itemDef(pickItemKey("epic", () => roll)));
    }
  });
});

describe("schedule and bar", () => {
  test("a slot is the hour of the day in the time of the server, only on the chosen days", () => {
    const s = { schedule_days: [1, 4], schedule_hour: 18, utc_offset: 3 };
    const monday = Date.UTC(2026, 11, 14, 15, 30); // 2026-12-14 is a Monday; 18:30 at UTC+3
    assert.equal(scheduleSlot(monday, s), "2026-12-14T18");
    assert.equal(scheduleSlot(monday + 3_600_000, s), null, "another hour");
    assert.equal(scheduleSlot(Date.UTC(2026, 11, 15, 15, 30), s), null, "a Tuesday");
    assert.equal(scheduleSlot(monday, { ...s, schedule_days: [] }), null, "no schedule");
    // the day changes with the offset: 22:00 UTC on Sunday is Monday 01:00 at UTC+3
    assert.equal(
      scheduleSlot(Date.UTC(2026, 11, 13, 22, 10), { ...s, schedule_hour: 1 }),
      "2026-12-14T01",
    );
  });

  test("the HP bar keeps one cell for a living boss and none for a dead one", () => {
    assert.equal(hpBar(100, 100, 10), "██████████");
    assert.equal(hpBar(50, 100, 10), "█████░░░░░");
    assert.equal(hpBar(1, 1000, 10), "█░░░░░░░░░");
    assert.equal(hpBar(0, 100, 10), "░░░░░░░░░░");
    assert.equal([...hpBar(5, 0, 4)].length, 4, "a broken maximum still gives a bar");
  });

  test("a premium server may have more bosses of its own", () => {
    assert.equal(customBossLimit(false), 3);
    assert.equal(customBossLimit(true), 10);
  });
});

describe("boss settings", () => {
  test("empty or broken values become the defaults", () => {
    assert.deepEqual(normalizeBossSettings(null), DEFAULT_BOSS_SETTINGS);
    assert.deepEqual(normalizeBossSettings({}), DEFAULT_BOSS_SETTINGS);
  });

  test("numbers are kept in range and lists are cleaned", () => {
    const s = normalizeBossSettings({
      enabled: true,
      cooldown_s: 0,
      min_length: 99_999,
      contribution_cap_percent: 1,
      schedule_days: [1, 1, 9, -1, "x", 5],
      channels_whitelist: ["123456789012345678", "nope", "123456789012345678"],
      builtin: ["dragon", "nonsense"],
      role_days: 1000,
    });
    assert.equal(s.cooldown_s, 1);
    assert.equal(s.min_length, 200);
    assert.equal(s.contribution_cap_percent, 5);
    assert.deepEqual(s.schedule_days, [1, 5]);
    assert.deepEqual(s.channels_whitelist, ["123456789012345678"]);
    assert.deepEqual(s.builtin, ["dragon"]);
    assert.equal(s.role_days, 90);
  });

  test("the shares of the pool must add up to a hundred, otherwise the defaults are used", () => {
    const bad = normalizeBossSettings({ share_proportional: 90, share_top3: 90 });
    assert.deepEqual(
      [bad.share_proportional, bad.share_top3, bad.share_last_hit, bad.share_equal],
      [70, 15, 5, 10],
    );
    const good = normalizeBossSettings({
      share_proportional: 50,
      share_top3: 20,
      share_last_hit: 10,
      share_equal: 20,
    });
    assert.deepEqual(
      [good.share_proportional, good.share_top3, good.share_last_hit, good.share_equal],
      [50, 20, 10, 20],
    );
  });
});
