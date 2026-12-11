/**
 * The RPG core against a real PostgreSQL: gear, upgrades, materials and experience are changed
 * with conditional SQL and advisory locks, which only a real database can prove.
 * Skipped unless `AMELIA_TEST_DATABASE_URL` points at a database with the migrations applied.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";

const url = process.env.AMELIA_TEST_DATABASE_URL;
const GUILD = "990000000000000101";
const LEVELS_GUILD = "990000000000000102";
const ALL = [GUILD, LEVELS_GUILD];
const user = (n: number) => `99200000000000${String(n).padStart(4, "0")}`;

describe("RPG on PostgreSQL", { skip: url ? false : "AMELIA_TEST_DATABASE_URL not set" }, () => {
  let prisma: typeof import("../src/database/prisma").prisma;
  let rpg: typeof import("../src/helpers/rpg/service");
  let wallet: typeof import("../src/helpers/wallet");

  const fund = async (userId: string, amount: number, guildId = GUILD) => {
    await wallet.ensureUserRow(prisma, guildId, userId);
    await prisma.user.update({
      where: { userId_guildId: { userId, guildId } },
      data: { wallet: amount },
    });
  };
  const walletOf = async (userId: string, guildId = GUILD) =>
    (await prisma.user.findUnique({ where: { userId_guildId: { userId, guildId } } }))?.wallet ?? 0;
  const materialsOf = async (userId: string) => (await rpg.getSheet(GUILD, userId)).materials;
  const give = (userId: string, key: string) =>
    prisma.$transaction(async (tx) => {
      const result = await rpg.grantItem(tx, GUILD, userId, key);
      assert.ok(result.ok);
      return result.itemId;
    });
  const stock = (userId: string, shards: number, cores = 0) =>
    prisma.$transaction(async (tx) => {
      await rpg.grantMaterial(tx, GUILD, userId, "shards", shards);
      if (cores) await rpg.grantMaterial(tx, GUILD, userId, "cores", cores);
    });
  const setLevel = async (userId: string, level: number) => {
    await rpg.ensureCharacter(prisma, GUILD, userId);
    await prisma.rpgCharacter.update({
      where: { guildId_userId: { guildId: GUILD, userId } },
      data: { level },
    });
  };

  before(async () => {
    process.env.DATABASE_URL = url;
    ({ prisma } = await import("../src/database/prisma"));
    rpg = await import("../src/helpers/rpg/service");
    wallet = await import("../src/helpers/wallet");
    for (const id of ALL) await prisma.guild.upsert({ where: { id }, update: {}, create: { id } });
  });

  after(async () => {
    if (!prisma) return;
    await prisma.rpgItem.deleteMany({ where: { guildId: { in: ALL } } });
    await prisma.rpgMaterial.deleteMany({ where: { guildId: { in: ALL } } });
    await prisma.rpgCharacter.deleteMany({ where: { guildId: { in: ALL } } });
    await prisma.user.deleteMany({ where: { guildId: { in: ALL } } });
    await prisma.guild.deleteMany({ where: { id: { in: ALL } } });
    await prisma.$disconnect();
  });

  test("settings are read with defaults and saved normalised", async () => {
    assert.equal((await rpg.readRpgSettings(GUILD)).enabled, false);
    await rpg.writeRpgSettings(GUILD, { enabled: true, fallback_cap: 30, starter_price: 250 });
    assert.deepEqual(await rpg.readRpgSettings(GUILD), {
      enabled: true,
      fallback_cap: 30,
      starter_price: 250,
    });
  });

  describe("armory", () => {
    test("a purchase takes the coins and gives the item; a poor member gets nothing", async () => {
      const [a, b] = [user(1), user(2)];
      await fund(a, 500);
      const bought = await rpg.buyStarter(GUILD, a, "weapon_common_1", 300);
      assert.ok(bought.ok);
      assert.equal(await walletOf(a), 200);
      assert.equal((await rpg.getSheet(GUILD, a)).items.length, 1);

      const refused = await rpg.buyStarter(GUILD, a, "weapon_common_2", 300);
      assert.deepEqual(refused, { ok: false, error: "insufficient", price: 300 });
      assert.equal((await rpg.getSheet(GUILD, a)).items.length, 1);

      assert.equal((await rpg.buyStarter(GUILD, b, "weapon_rare_1", 1)).ok, false);
      assert.equal((await rpg.buyStarter(GUILD, b, "weapon_common_1", 1)).ok, false);
    });

    test("purchases made together cannot spend more than the wallet holds", async () => {
      const a = user(3);
      await fund(a, 600);
      const results = await Promise.all(
        Array.from({ length: 10 }, () => rpg.buyStarter(GUILD, a, "ring_common_1", 300)),
      );
      assert.equal(results.filter((r) => r.ok).length, 2);
      assert.equal(await walletOf(a), 0);
      assert.equal((await rpg.getSheet(GUILD, a)).items.length, 2);
    });

    test("the inventory holds sixty items", async () => {
      const a = user(4);
      await prisma.rpgCharacter.upsert({
        where: { guildId_userId: { guildId: GUILD, userId: a } },
        update: {},
        create: { guildId: GUILD, userId: a },
      });
      await prisma.rpgItem.createMany({
        data: Array.from({ length: 60 }, () => ({
          guildId: GUILD,
          userId: a,
          key: "ring_common_1",
        })),
      });
      await fund(a, 1000);

      assert.deepEqual(await rpg.buyStarter(GUILD, a, "ring_common_1", 100), {
        ok: false,
        error: "full",
      });
      assert.equal(await walletOf(a), 1000, "nothing was charged");
      await prisma.$transaction(async (tx) => {
        assert.deepEqual(await rpg.grantItem(tx, GUILD, a, "ring_common_1"), {
          ok: false,
          error: "full",
        });
      });
    });
  });

  describe("wearing gear", () => {
    test("one item per slot: wearing another takes the first one off", async () => {
      const a = user(10);
      const first = await give(a, "weapon_common_1");
      const second = await give(a, "weapon_common_2");
      assert.deepEqual(await rpg.equipItem(GUILD, a, first), { ok: true });
      assert.deepEqual(await rpg.equipItem(GUILD, a, second), { ok: true });

      const sheet = await rpg.getSheet(GUILD, a);
      assert.deepEqual(
        sheet.worn.map((item) => item.id),
        [second],
      );
      assert.equal(sheet.stats.attack, 5);

      assert.equal(await rpg.unequipItem(GUILD, a, second), true);
      assert.equal(await rpg.unequipItem(GUILD, a, second), false);
      assert.equal((await rpg.getSheet(GUILD, a)).worn.length, 0);
    });

    test("an item needs the level of its rarity", async () => {
      const a = user(11);
      const item = await give(a, "amulet_rare_1");
      assert.deepEqual(await rpg.equipItem(GUILD, a, item), {
        ok: false,
        error: "level_too_low",
        required: 5,
      });
      await setLevel(a, 5);
      assert.deepEqual(await rpg.equipItem(GUILD, a, item), { ok: true });
    });

    test("somebody else's item cannot be worn", async () => {
      const [a, b] = [user(12), user(13)];
      const item = await give(a, "ring_common_1");
      assert.deepEqual(await rpg.equipItem(GUILD, b, item), { ok: false, error: "not_found" });
    });

    test("equipping different items of one slot at the same time leaves exactly one worn", async () => {
      const a = user(14);
      const ids = await Promise.all(Array.from({ length: 6 }, () => give(a, "weapon_common_1")));
      const results = await Promise.all(ids.map((id) => rpg.equipItem(GUILD, a, id)));
      assert.ok(results.every((r) => r.ok || r.error === "busy"));
      assert.equal((await rpg.getSheet(GUILD, a)).worn.length, 1);
    });
  });

  describe("upgrades", () => {
    test("an upgrade spends coins and shards and raises the level by one", async () => {
      const a = user(20);
      await setLevel(a, 3); // +1 of a common item needs level 3
      const item = await give(a, "weapon_common_1");
      await fund(a, 1000);
      await stock(a, 10);

      const result = await rpg.upgradeItem(GUILD, a, item);
      assert.ok(result.ok);
      assert.equal(result.ok && result.upgrade, 1);
      assert.equal(await walletOf(a), 900);
      assert.equal((await materialsOf(a)).shards, 8);
    });

    test("without enough coins or materials nothing is taken and the item stays as it was", async () => {
      const a = user(21);
      await setLevel(a, 3);
      const item = await give(a, "weapon_common_1");
      await fund(a, 50);
      await stock(a, 10);
      const poor = await rpg.upgradeItem(GUILD, a, item);
      assert.equal(!poor.ok && poor.error, "insufficient_coins");

      await fund(a, 1000);
      await prisma.rpgMaterial.updateMany({
        where: { guildId: GUILD, userId: a },
        data: { qty: 1 },
      });
      const short = await rpg.upgradeItem(GUILD, a, item);
      assert.equal(!short.ok && short.error, "insufficient_materials");

      assert.equal(await walletOf(a), 1000, "the coins taken first were returned");
      assert.equal((await materialsOf(a)).shards, 1);
      assert.equal((await prisma.rpgItem.findUniqueOrThrow({ where: { id: item } })).upgrade, 0);
    });

    test("an upgrade is refused while the level of the character is too low", async () => {
      const a = user(22);
      const item = await give(a, "weapon_common_1");
      await fund(a, 100_000);
      await stock(a, 1000, 100);
      await prisma.rpgItem.update({ where: { id: item }, data: { upgrade: 1 } });
      // +1 → +2 needs level 1 + 2 * 2 = 5; a new character is level 1
      const result = await rpg.upgradeItem(GUILD, a, item);
      assert.equal(!result.ok && result.error, "level_too_low");
      assert.equal(await walletOf(a), 100_000);
    });

    test("clicking twice at once pays for one upgrade only", async () => {
      const a = user(23);
      await setLevel(a, 3);
      const item = await give(a, "weapon_common_1");
      await fund(a, 100_000);
      await stock(a, 1000);

      const results = await Promise.all(
        Array.from({ length: 8 }, () => rpg.upgradeItem(GUILD, a, item)),
      );
      const done = results.filter((r) => r.ok).length;
      const row = await prisma.rpgItem.findUniqueOrThrow({ where: { id: item } });
      // level 3 allows +1 (needs level 3) but not +2 (level 5), so exactly one gets through
      assert.equal(done, row.upgrade);
      assert.equal(row.upgrade, 1);
      assert.equal(await walletOf(a), 100_000 - 100);
      assert.equal((await materialsOf(a)).shards, 998);
    });

    test("an item stops at +10 and the cores are needed from +6", async () => {
      const a = user(24);
      await setLevel(a, 100);
      const item = await give(a, "ring_common_1");
      await fund(a, 1_000_000);
      await stock(a, 10_000, 0);
      await prisma.rpgItem.update({ where: { id: item }, data: { upgrade: 5 } });

      const noCores = await rpg.upgradeItem(GUILD, a, item);
      assert.equal(!noCores.ok && noCores.error, "insufficient_materials");

      await stock(a, 0, 100);
      for (let n = 6; n <= 10; n++) {
        const step = await rpg.upgradeItem(GUILD, a, item);
        assert.ok(step.ok, `+${n}`);
      }
      const max = await rpg.upgradeItem(GUILD, a, item);
      assert.equal(!max.ok && max.error, "max");
      // cores for +6..+10: 1+2+3+4+5
      assert.equal((await materialsOf(a)).cores, 100 - 15);
    });

    test("a worn item stays worn and its stat follows the upgrade", async () => {
      const a = user(25);
      await setLevel(a, 10);
      const item = await give(a, "weapon_common_1");
      await rpg.equipItem(GUILD, a, item);
      await fund(a, 1000);
      await stock(a, 10);
      await rpg.upgradeItem(GUILD, a, item);
      assert.equal((await rpg.getSheet(GUILD, a)).stats.attack, 5.5);
    });
  });

  describe("selling", () => {
    test("pays 40 % of the price and removes the item; a worn one cannot be sold", async () => {
      const a = user(30);
      const item = await give(a, "ring_rare_1");
      await setLevel(a, 5);
      await rpg.equipItem(GUILD, a, item);
      assert.deepEqual(await rpg.sellItem(GUILD, a, item), { ok: false, error: "equipped" });

      await rpg.unequipItem(GUILD, a, item);
      assert.deepEqual(await rpg.sellItem(GUILD, a, item), { ok: true, price: 600 });
      assert.equal(await walletOf(a), 600);
      assert.deepEqual(await rpg.sellItem(GUILD, a, item), { ok: false, error: "not_found" });
    });

    test("selling the same item at once pays once", async () => {
      const a = user(31);
      const item = await give(a, "weapon_common_1");
      const results = await Promise.all(
        Array.from({ length: 6 }, () => rpg.sellItem(GUILD, a, item)),
      );
      assert.equal(results.filter((r) => r.ok).length, 1);
      assert.equal(await walletOf(a), 120);
    });

    test("an item is kept when the wallet cannot hold the money", async () => {
      const a = user(32);
      const item = await give(a, "weapon_common_1");
      await fund(a, wallet.WALLET_MAX);
      assert.deepEqual(await rpg.sellItem(GUILD, a, item), { ok: false, error: "overflow" });
      assert.equal((await rpg.getSheet(GUILD, a)).items.length, 1);
    });
  });

  describe("experience", () => {
    test("levels up to the cap of the server without the level system", async () => {
      const a = user(40); // levelsEnabled is false: cap = fallback_cap (30)
      const result = await rpg.grantXp(GUILD, a, 350);
      assert.equal(result.level, 2);
      assert.equal(result.xp, 0);

      const huge = await rpg.grantXp(GUILD, a, 10_000_000);
      assert.equal(huge.level, 30);
      assert.ok(huge.xp > 0, "experience at the cap is kept");
    });

    test("the cap is twice the chat level, and the experience that waited pays off when it rises", async () => {
      const b = user(41);
      await prisma.guild.update({ where: { id: LEVELS_GUILD }, data: { levelsEnabled: true } });
      await wallet.ensureUserRow(prisma, LEVELS_GUILD, b);
      await prisma.user.update({
        where: { userId_guildId: { userId: b, guildId: LEVELS_GUILD } },
        data: { level: 3 },
      });

      const capped = await rpg.grantXp(LEVELS_GUILD, b, 1_000_000);
      assert.equal(capped.level, 6);

      await prisma.user.update({
        where: { userId_guildId: { userId: b, guildId: LEVELS_GUILD } },
        data: { level: 4 },
      });
      const sheet = await rpg.getSheet(LEVELS_GUILD, b);
      assert.equal(sheet.cap, 8);
      assert.equal(sheet.character.level, 8, "settled by looking at the character");

      // the level never goes down when the chat level does
      await prisma.user.update({
        where: { userId_guildId: { userId: b, guildId: LEVELS_GUILD } },
        data: { level: 1 },
      });
      assert.equal((await rpg.getSheet(LEVELS_GUILD, b)).character.level, 8);
    });

    test("experience granted at the same time is not lost", async () => {
      const a = user(42);
      await Promise.all(Array.from({ length: 20 }, () => rpg.grantXp(GUILD, a, 100)));
      const { character } = await rpg.getSheet(GUILD, a);
      // 2000 xp: 350 + 500 + 650 = 1500 → level 4 with 500 left (850 needed for the next)
      assert.equal(character.level, 4);
      assert.equal(character.xp, 500);
    });
  });

  describe("materials", () => {
    test("are added up under concurrency and never go negative", async () => {
      const a = user(50);
      await Promise.all(Array.from({ length: 15 }, () => stock(a, 2)));
      assert.equal((await materialsOf(a)).shards, 30);
      await assert.rejects(
        prisma.rpgMaterial.updateMany({ where: { guildId: GUILD, userId: a }, data: { qty: -1 } }),
      );
    });
  });
});
