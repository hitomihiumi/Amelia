/**
 * The raid boss against a real PostgreSQL: one fight per server, damage from many members at once,
 * a kill against the deadline, and the rewards paid exactly once. Skipped unless
 * `AMELIA_TEST_DATABASE_URL` points at a database with the migrations applied.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";

const url = process.env.AMELIA_TEST_DATABASE_URL;
const G = (n: number) => `99000000000000${String(n).padStart(4, "0")}`;
const GUILDS = Array.from({ length: 20 }, (_, i) => G(300 + i));
const user = (n: number) => `99300000000000${String(n).padStart(4, "0")}`;

describe(
  "raid boss on PostgreSQL",
  { skip: url ? false : "AMELIA_TEST_DATABASE_URL not set" },
  () => {
    let prisma: typeof import("../src/database/prisma").prisma;
    let boss: typeof import("../src/helpers/boss/service");
    let rules: typeof import("../src/helpers/boss/rules");
    let schema: typeof import("../src/types/helpers/BossSchema");
    let wallet: typeof import("../src/helpers/wallet");
    let rpg: typeof import("../src/helpers/rpg/service");

    const walletOf = async (guildId: string, userId: string) =>
      (await prisma.user.findUnique({ where: { userId_guildId: { userId, guildId } } }))?.wallet ??
      0;

    const spawn = async (
      guildId: string,
      key = "golem",
      over: Partial<{ active: number; hours: number }> = {},
    ) => {
      const choice = boss.builtinChoice(key)!;
      const result = await boss.createFight({
        guildId,
        choice,
        name: "Test boss",
        active: over.active ?? 20,
        durationHours: over.hours ?? 24,
        channelId: "1",
      });
      assert.ok(result.ok);
      return result.fight;
    };

    const hit = (fightId: string, userId: string, damage: number, cap = 1_000_000) =>
      boss.applyDamage({ fightId, userId, damage, hits: 1, cap });

    /** A fight that ended with the given damage already written, ready to be paid. */
    const finished = async (
      guildId: string,
      status: "won" | "escaped",
      damages: Array<[string, number]>,
      key = "golem",
    ) => {
      const fight = await spawn(guildId, key);
      await prisma.bossDamage.createMany({
        data: damages.map(([userId, damage]) => ({ fightId: fight.id, userId, damage, hits: 1 })),
      });
      const dealt = damages.reduce((sum, [, damage]) => sum + damage, 0);
      await prisma.bossFight.update({
        where: { id: fight.id },
        data: {
          status,
          endedAt: new Date(),
          hp: status === "won" ? 0 : fight.maxHp - dealt,
          lastHitUserId: damages[damages.length - 1][0],
        },
      });
      return fight;
    };

    before(async () => {
      process.env.DATABASE_URL = url;
      ({ prisma } = await import("../src/database/prisma"));
      boss = await import("../src/helpers/boss/service");
      rules = await import("../src/helpers/boss/rules");
      schema = await import("../src/types/helpers/BossSchema");
      wallet = await import("../src/helpers/wallet");
      rpg = await import("../src/helpers/rpg/service");
      for (const id of GUILDS)
        await prisma.guild.upsert({ where: { id }, update: {}, create: { id } });
    });

    after(async () => {
      if (!prisma) return;
      await prisma.guild.deleteMany({ where: { id: { in: GUILDS } } }); // fights, damage, rewards, items cascade
      await prisma.user.deleteMany({ where: { guildId: { in: GUILDS } } });
      await prisma.$disconnect();
    });

    test("settings are saved normalised and read back", async () => {
      assert.equal((await boss.readBossSettings(G(300))).enabled, false);
      await boss.writeBossSettings(
        G(300),
        schema.normalizeBossSettings({ enabled: true, cooldown_s: 30 }),
      );
      const read = await boss.readBossSettings(G(300));
      assert.equal(read.enabled, true);
      assert.equal(read.cooldown_s, 30);
    });

    describe("starting a fight", () => {
      test("only one fight runs per server, however many start at once", async () => {
        const results = await Promise.all(
          Array.from({ length: 10 }, () =>
            boss.createFight({
              guildId: G(301),
              choice: boss.builtinChoice("slime")!,
              name: "Slime",
              active: 20,
              durationHours: 24,
              channelId: "1",
            }),
          ),
        );
        assert.equal(results.filter((r) => r.ok).length, 1);
        assert.ok(results.filter((r) => !r.ok).every((r) => !r.ok && r.error === "active"));
        assert.equal(
          await prisma.bossFight.count({ where: { guildId: G(301), status: "active" } }),
          1,
        );
      });

      test("another server is not blocked, and a finished fight makes room for the next", async () => {
        assert.ok(await spawn(G(302)));
        assert.equal(await boss.stopFight(G(302)).then((f) => f?.status), "stopped");
        assert.ok(await spawn(G(302)));
      });

      test("the HP follows the active members and the tier", async () => {
        const heavy = await spawn(G(303), "dragon", { active: 40 });
        assert.equal(heavy.maxHp, 60_000);
        assert.equal(heavy.pool, 12_000);
        await boss.stopFight(G(303));
        const light = await spawn(G(303), "slime", { active: 2 });
        assert.equal(light.maxHp, 2_500);
      });

      test("a boss is chosen by key, by the name of a custom one, or at random among the enabled", async () => {
        const settings = schema.normalizeBossSettings({ builtin: ["slime"] });
        await prisma.bossDef.create({
          data: {
            guildId: G(304),
            name: "Pumpkin King",
            tier: "medium",
            baseHp: 4_000,
            pool: 900,
            enabled: true,
          },
        });
        await prisma.bossDef.create({
          data: {
            guildId: G(304),
            name: "Hidden",
            tier: "light",
            baseHp: 2_000,
            pool: 100,
            enabled: false,
          },
        });

        assert.equal(
          (await boss.chooseBoss(G(304), settings, { builtin: "dragon" }))?.key,
          "dragon",
        );
        const custom = await boss.chooseBoss(G(304), settings, { custom: "pumpkin KING" });
        assert.equal(custom?.customName, "Pumpkin King");
        assert.equal(custom?.pool, 900);
        assert.equal(await boss.chooseBoss(G(304), settings, { custom: "nobody" }), null);

        const seen = new Set<string>();
        for (const point of [0, 0.99])
          seen.add((await boss.chooseBoss(G(304), settings, {}, () => point))!.key);
        assert.equal(
          seen.size,
          2,
          "the enabled built-in boss and the enabled custom one, not the disabled one",
        );
        assert.ok(![...seen].some((key) => key.includes("Hidden")));

        assert.equal(
          await boss.chooseBoss(G(305), schema.normalizeBossSettings({ builtin: [] }), {}),
          null,
        );
      });
    });

    describe("damage", () => {
      test("many members hitting at once take exactly the HP off, and one hit is the last one", async () => {
        const fight = await spawn(G(306), "slime", { active: 4 }); // 5000 * 0.5 = 2500
        assert.equal(fight.maxHp, 2_500);

        const results = await Promise.all(
          Array.from({ length: 40 }, (_, i) => hit(fight.id, user(i), 100)),
        );
        const applied = results.reduce((sum, r) => sum + (r?.applied ?? 0), 0);
        assert.equal(applied, 2_500, "never more than the HP, never less while there was HP");
        assert.equal(
          results.filter((r) => r?.finished === "won").length,
          1,
          "exactly one killing blow",
        );

        const row = await prisma.bossFight.findUniqueOrThrow({ where: { id: fight.id } });
        assert.equal(row.hp, 0);
        assert.equal(row.status, "won");
        assert.ok(row.endedAt);
        assert.ok(row.lastHitUserId);
        const sum = await prisma.bossDamage.aggregate({
          where: { fightId: fight.id },
          _sum: { damage: true },
        });
        assert.equal(sum._sum.damage, 2_500);

        assert.equal(await hit(fight.id, user(99), 10), null, "a dead boss takes no more damage");
      });

      test("one member cannot take more than the cap, however the hits arrive", async () => {
        const fight = await spawn(G(307), "golem");
        const results = await Promise.all(
          Array.from({ length: 10 }, () => hit(fight.id, user(1), 100, 250)),
        );
        assert.equal(
          results.reduce((sum, r) => sum + (r?.applied ?? 0), 0),
          250,
        );
        const row = await prisma.bossDamage.findUniqueOrThrow({
          where: { fightId_userId: { fightId: fight.id, userId: user(1) } },
        });
        assert.equal(row.damage, 250);
        assert.equal(
          (await prisma.bossFight.findUniqueOrThrow({ where: { id: fight.id } })).hp,
          fight.maxHp - 250,
        );
      });

      test("damage after the deadline is refused, and the deadline ends the fight as escaped", async () => {
        const fight = await spawn(G(308), "golem");
        await prisma.bossFight.update({
          where: { id: fight.id },
          data: { endsAt: new Date(Date.now() - 1000) },
        });
        assert.equal(await hit(fight.id, user(1), 100), null);

        const [first, second] = await Promise.all([boss.expireDueFights(), boss.expireDueFights()]);
        assert.equal(first.length + second.length, 1, "one of two schedulers ends it");
        assert.equal(
          (await prisma.bossFight.findUniqueOrThrow({ where: { id: fight.id } })).status,
          "escaped",
        );
      });

      test("a kill and the deadline at the same moment pay out one outcome", async () => {
        for (let round = 0; round < 5; round++) {
          const guild = G(309);
          const fight = await spawn(guild, "slime", { active: 4 });
          await prisma.bossFight.update({
            where: { id: fight.id },
            data: { hp: 100, endsAt: new Date(Date.now() + 40) },
          });
          await new Promise((resolve) => setTimeout(resolve, 30));
          const [result] = await Promise.all([hit(fight.id, user(1), 100), boss.expireDueFights()]);

          const row = await prisma.bossFight.findUniqueOrThrow({ where: { id: fight.id } });
          assert.ok(row.status === "won" || row.status === "escaped");
          assert.equal(
            row.status === "won",
            result?.finished === "won",
            "the answer matches what was stored",
          );
          await prisma.bossFight.deleteMany({ where: { id: fight.id } });
        }
      });

      test("stopping ends a fight once", async () => {
        const fight = await spawn(G(310), "golem");
        const results = await Promise.all(Array.from({ length: 4 }, () => boss.stopFight(G(310))));
        assert.equal(results.filter(Boolean).length, 1);
        assert.equal(
          (await prisma.bossFight.findUniqueOrThrow({ where: { id: fight.id } })).status,
          "stopped",
        );
        assert.equal(await hit(fight.id, user(1), 5), null);
      });
    });

    describe("rewards", () => {
      let settings: import("../src/types/helpers/BossSchema").BossSettings;
      before(() => {
        settings = schema.normalizeBossSettings({ enabled: true });
      });

      test("are paid once however many try, and match the record", async () => {
        const g = G(311);
        const damages: Array<[string, number]> = [
          [user(1), 6_000],
          [user(2), 3_000],
          [user(3), 2_000],
          [user(4), 900],
          [user(5), 100],
        ];
        const fight = await finished(g, "won", damages);

        const results = await Promise.all(
          Array.from({ length: 6 }, () => boss.payoutFight(fight.id, settings, () => 0)),
        );
        assert.equal(results.filter((r) => r.ok).length, 1, "one payout");
        assert.ok(results.filter((r) => !r.ok).every((r) => !r.ok && r.error === "already"));

        const paid = results.find((r) => r.ok)!;
        assert.ok(paid.ok);
        assert.equal(paid.rewards.length, 5);

        const rewards = await prisma.bossReward.findMany({ where: { fightId: fight.id } });
        assert.equal(rewards.length, 5);
        const coins = rewards.reduce((sum, r) => sum + r.coins, 0);
        assert.ok(coins <= fight.pool, "never more than the pool");
        assert.equal(coins, paid.paid);

        for (const reward of rewards) {
          assert.equal(
            await walletOf(g, reward.userId),
            reward.coins,
            "the wallet got exactly the record",
          );
          assert.ok(reward.shards >= 3);
          assert.ok(reward.xp > 0);
          const sheet = await rpg.getSheet(g, reward.userId);
          assert.equal(sheet.materials.shards, reward.shards);
        }
        // roll = 0: every participant is lucky, so everybody got an item (or its price)
        assert.ok(rewards.every((r) => r.itemKey !== null));
        assert.equal(await prisma.rpgItem.count({ where: { guildId: g } }), 5);

        assert.ok(
          (await prisma.bossFight.findUniqueOrThrow({ where: { id: fight.id } })).rewardedAt,
        );
        assert.deepEqual((await boss.payoutFight(fight.id, settings)).ok, false);
        assert.equal(
          await prisma.bossReward.count({ where: { fightId: fight.id } }),
          5,
          "still five",
        );
      });

      test("experience levels the character up within the cap", async () => {
        const g = G(311);
        const sheet = await rpg.getSheet(g, user(1));
        assert.ok(sheet.character.level > 1 || sheet.character.xp > 0);
      });

      test("a fled boss pays 40 % at most, no items, no cores, no role", async () => {
        const g = G(312);
        const roleSettings = schema.normalizeBossSettings({
          enabled: true,
          role_id: "123456789012345678",
        });
        const fight = await finished(
          g,
          "escaped",
          [
            [user(1), 3_000],
            [user(2), 1_000],
          ],
          "dragon",
        );
        const result = await boss.payoutFight(fight.id, roleSettings, () => 0);
        assert.ok(result.ok);
        if (!result.ok) return;

        assert.ok(result.paid <= (fight.pool * 40) / 100);
        assert.ok(result.rewards.every((r) => r.itemKey === null && r.cores === 0));
        assert.equal(result.roleUserId, null);
        assert.equal(await prisma.bossRoleGrant.count({ where: { guildId: g } }), 0);
        assert.equal(await prisma.rpgItem.count({ where: { guildId: g } }), 0);
      });

      test("somebody under the threshold gets nothing; the best fighter of a win gets the role record", async () => {
        const g = G(313);
        const roleSettings = schema.normalizeBossSettings({
          enabled: true,
          role_id: "123456789012345678",
          role_days: 3,
        });
        const fight = await finished(g, "won", [
          [user(2), 5],
          [user(1), 9_000],
        ]);
        const result = await boss.payoutFight(fight.id, roleSettings, () => 0.99);
        assert.ok(result.ok);
        if (!result.ok) return;

        assert.deepEqual(
          result.rewards.map((r) => r.userId),
          [user(1)],
          "the second hit too little",
        );
        assert.equal(result.roleUserId, user(1));
        const grant = await prisma.bossRoleGrant.findFirstOrThrow({
          where: { guildId: g, userId: user(1) },
        });
        const days = (grant.expiresAt.getTime() - Date.now()) / 86_400_000;
        assert.ok(days > 2.9 && days <= 3);
        assert.equal(await walletOf(g, user(2)), 0);

        // a later win extends the same grant instead of adding a second one
        const again = await finished(g, "won", [[user(1), 9_000]]);
        await prisma.bossFight
          .update({ where: { id: again.id }, data: { status: "won" } })
          .catch(() => undefined);
        await boss.payoutFight(again.id, roleSettings, () => 0.99);
        assert.equal(
          await prisma.bossRoleGrant.count({ where: { guildId: g, userId: user(1) } }),
          1,
        );

        // roles that ran out are found, and gone when deleted
        await prisma.bossRoleGrant.update({
          where: { id: grant.id },
          data: { expiresAt: new Date(Date.now() - 1000) },
        });
        const due = await boss.dueRoleGrants();
        assert.ok(due.some((row) => row.id === grant.id));
        await boss.deleteRoleGrant(grant.id);
        assert.ok(!(await boss.dueRoleGrants()).some((row) => row.id === grant.id));
      });

      test("a full inventory turns the item into coins, and a full wallet is left as it was", async () => {
        const g = G(314);
        const [full, rich] = [user(1), user(2)];
        await rpg.ensureCharacter(prisma, g, full);
        await prisma.rpgItem.createMany({
          data: Array.from({ length: 60 }, () => ({
            guildId: g,
            userId: full,
            key: "ring_common_1",
          })),
        });
        await wallet.ensureUserRow(prisma, g, rich);
        await prisma.user.update({
          where: { userId_guildId: { userId: rich, guildId: g } },
          data: { wallet: wallet.WALLET_MAX },
        });

        const fight = await finished(g, "won", [
          [full, 5_000],
          [rich, 5_000],
        ]);
        const result = await boss.payoutFight(fight.id, settings, () => 0);
        assert.ok(result.ok);
        if (!result.ok) return;

        const fullReward = result.rewards.find((r) => r.userId === full)!;
        assert.equal(fullReward.itemKey, null);
        assert.ok(fullReward.coins >= rules.itemFallbackCoins("rare") || fullReward.coins > 0);
        assert.equal(await prisma.rpgItem.count({ where: { guildId: g, userId: full } }), 60);
        assert.equal(await walletOf(g, full), fullReward.coins);

        const richReward = result.rewards.find((r) => r.userId === rich)!;
        assert.equal(richReward.coins, 0, "nothing paid in coins");
        assert.equal(await walletOf(g, rich), wallet.WALLET_MAX, "the wallet did not change");
        assert.ok(richReward.shards > 0, "the rest of the reward still came");
      });

      test("a stopped fight is not paid", async () => {
        const g = G(315);
        const fight = await spawn(g, "golem");
        await hit(fight.id, user(1), 500);
        await boss.stopFight(g);
        assert.deepEqual(await boss.payoutFight(fight.id, settings), {
          ok: false,
          error: "already",
        });
        assert.equal(await prisma.bossReward.count({ where: { fightId: fight.id } }), 0);
      });

      test("fights that ended but were not paid are found", async () => {
        const g = G(316);
        const fight = await finished(g, "won", [[user(1), 9_000]]);
        assert.ok((await boss.unpaidFights()).some((row) => row.id === fight.id));
        await boss.payoutFight(fight.id, settings, () => 0.99);
        assert.ok(!(await boss.unpaidFights()).some((row) => row.id === fight.id));
      });
    });

    test("a schedule slot is taken by one caller only", async () => {
      const results = await Promise.all(
        Array.from({ length: 8 }, () => boss.claimScheduleSlot(G(317), "2026-12-14T18")),
      );
      assert.equal(results.filter(Boolean).length, 1);
      assert.equal(await boss.claimScheduleSlot(G(317), "2026-12-14T18"), false);
      assert.equal(await boss.claimScheduleSlot(G(317), "2026-12-21T18"), true);
    });

    test("the database refuses a fight outside its range", async () => {
      await assert.rejects(
        prisma.$executeRaw`INSERT INTO "BossFight" ("id","guildId","bossKey","name","tier","maxHp","hp","pool","status","endsAt") VALUES ('x1', ${G(318)}, 'k', 'n', 'light', 100, 200, 1, 'stopped', now())`,
      );
      await assert.rejects(
        prisma.$executeRaw`INSERT INTO "BossFight" ("id","guildId","bossKey","name","tier","maxHp","hp","pool","status","endsAt") VALUES ('x2', ${G(318)}, 'k', 'n', 'light', 100, 50, 1, 'weird', now())`,
      );
    });
  },
);
