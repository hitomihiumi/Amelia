/**
 * Transfers, quests and marriages against a real PostgreSQL.
 *
 * The money is moved with conditional SQL and advisory locks, which only a real database can
 * prove. Skipped unless `AMELIA_TEST_DATABASE_URL` points at a database with the migrations
 * applied (`npx prisma migrate deploy`); it writes to `Guild`/`User` rows with a test prefix and
 * removes them at the end.
 *
 *   AMELIA_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:5432/amelia_test npm run test:unit
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";

const url = process.env.AMELIA_TEST_DATABASE_URL;
const GUILD = "990000000000000001";
const OTHER_GUILD = "990000000000000002";
const QUEST_GUILD = "990000000000000003";
const MARRY_GUILD = "990000000000000004";
const ALL_GUILDS = [GUILD, OTHER_GUILD, QUEST_GUILD, MARRY_GUILD];
const user = (n: number) => `99100000000000${String(n).padStart(4, "0")}`;

describe(
  "economy extras on PostgreSQL",
  { skip: url ? false : "AMELIA_TEST_DATABASE_URL not set" },
  () => {
    let prisma: typeof import("../src/database/prisma").prisma;
    let transfers: typeof import("../src/helpers/transfers");
    let wallet: typeof import("../src/helpers/wallet");
    let schemas: typeof import("../src/types/helpers/TransferSchema");
    let quests: typeof import("../src/helpers/quests");
    let questSchema: typeof import("../src/types/helpers/QuestSchema");
    let marriage: typeof import("../src/helpers/marriage");

    const walletOf = async (userId: string, guildId = GUILD) =>
      (await prisma.user.findUnique({ where: { userId_guildId: { userId, guildId } } }))?.wallet ??
      0;

    const fund = async (userId: string, amount: number, guildId = GUILD) => {
      await wallet.ensureUserRow(prisma, guildId, userId);
      await prisma.user.update({
        where: { userId_guildId: { userId, guildId } },
        data: { wallet: amount },
      });
    };

    before(async () => {
      process.env.DATABASE_URL = url;
      ({ prisma } = await import("../src/database/prisma"));
      transfers = await import("../src/helpers/transfers");
      wallet = await import("../src/helpers/wallet");
      schemas = await import("../src/types/helpers/TransferSchema");
      quests = await import("../src/helpers/quests");
      questSchema = await import("../src/types/helpers/QuestSchema");
      marriage = await import("../src/helpers/marriage");
      for (const id of ALL_GUILDS) {
        await prisma.guild.upsert({ where: { id }, update: {}, create: { id } });
      }
    });

    after(async () => {
      if (!prisma) return;
      await prisma.guild.deleteMany({ where: { id: { in: ALL_GUILDS } } });
      await prisma.user.deleteMany({ where: { guildId: { in: ALL_GUILDS } } });
      await prisma.$disconnect();
    });

    describe("transfers", () => {
      const settings = (
        over: Partial<import("../src/types/helpers/TransferSchema").TransferSettings> = {},
      ) => schemas.normalizeTransferSettings({ enabled: true, ...over });

      const send = (from: string, to: string, amount: number, over = {}, guildId = GUILD) =>
        transfers.transferMoney({
          guildId,
          senderId: from,
          targetId: to,
          targetIsBot: false,
          amount,
          settings: settings(over),
        });

      test("moves the money, keeps the fee out of the receiver's share and logs it", async () => {
        const [a, b] = [user(1), user(2)];
        await fund(a, 1000);
        const result = await send(a, b, 300, { fee_percent: 10 });

        assert.deepEqual(result, { ok: true, amount: 300, fee: 30, received: 270, balance: 700 });
        assert.equal(await walletOf(a), 700);
        assert.equal(await walletOf(b), 270);

        const log = await prisma.transfer.findMany({ where: { guildId: GUILD, fromId: a } });
        assert.equal(log.length, 1);
        assert.equal(log[0].fee, 30);
      });

      test("a member without a wallet row cannot send and nothing changes", async () => {
        const [a, b] = [user(3), user(4)];
        const result = await send(a, b, 10);
        assert.equal((result as any).error, "insufficient");
        assert.equal(await walletOf(b), 0);
        assert.equal(await prisma.transfer.count({ where: { guildId: GUILD, fromId: a } }), 0);
      });

      test("the wallet never goes below zero when transfers are sent together", async () => {
        const [a, b] = [user(5), user(6)];
        await fund(a, 100);
        const results = await Promise.all(Array.from({ length: 12 }, () => send(a, b, 100)));

        assert.equal(results.filter((r) => r.ok).length, 1, "only one of them could be paid");
        assert.equal(await walletOf(a), 0);
        assert.equal(await walletOf(b), 100);
      });

      test("the daily limit holds even when transfers are sent together", async () => {
        const [a, b] = [user(7), user(8)];
        await fund(a, 10_000);
        const results = await Promise.all(
          Array.from({ length: 10 }, () => send(a, b, 100, { daily_limit: 500 })),
        );

        assert.equal(results.filter((r) => r.ok).length, 5);
        assert.equal(results.filter((r) => !r.ok && r.error === "daily_limit").length, 5);
        assert.equal(await walletOf(b), 500);
        assert.equal(await transfers.sentInLastDay(GUILD, a), 500);
      });

      test("the daily limit looks back 24 hours, not to midnight", async () => {
        const [a, b] = [user(9), user(10)];
        await fund(a, 1000);
        await prisma.transfer.create({
          data: {
            guildId: GUILD,
            fromId: a,
            toId: b,
            amount: 500,
            fee: 0,
            createdAt: new Date(Date.now() - 25 * 3600_000),
          },
        });
        assert.equal(
          (await send(a, b, 500, { daily_limit: 500 })).ok,
          true,
          "25 hours ago is free",
        );
        assert.equal((await send(a, b, 1, { daily_limit: 500 })).ok, false, "just spent the limit");
      });

      test("a receiver who cannot hold that much refuses it and the sender keeps the coins", async () => {
        const [a, b] = [user(11), user(12)];
        await fund(a, 1000);
        await fund(b, wallet.WALLET_MAX - 10);

        const result = await send(a, b, 100);
        assert.equal((result as any).error, "overflow");
        assert.equal(await walletOf(a), 1000);
        assert.equal(await walletOf(b), wallet.WALLET_MAX - 10);
        assert.equal(await prisma.transfer.count({ where: { guildId: GUILD, fromId: a } }), 0);
      });

      test("balances of one server are not touched by a transfer on another", async () => {
        const [a, b] = [user(13), user(14)];
        await fund(a, 500, GUILD);
        await fund(a, 500, OTHER_GUILD);
        await send(a, b, 200);
        assert.equal(await walletOf(a, OTHER_GUILD), 500);
        assert.equal(await walletOf(b, OTHER_GUILD), 0);
      });
    });

    describe("quests", () => {
      const features = { levels: true, work: true, claim: true, transfers: true };
      const info = (over: Record<string, unknown> = {}) => ({
        settings: questSchema.normalizeQuestSettings({
          enabled: true,
          per_day: 2,
          reward: 100,
          bonus: 50,
          types: ["messages", "reactions"],
          ...over,
        }),
        features,
      });
      const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);
      const questsOf = (userId: string, day = "2026-12-11") =>
        prisma.quest.findMany({
          where: { guildId: QUEST_GUILD, userId, day },
          orderBy: { slot: "asc" },
        });

      /** Finish every quest of a member by writing the progress the tracker would. */
      const finish = (userId: string, day = "2026-12-11") =>
        prisma.$executeRaw`UPDATE "Quest" SET "progress" = "target" WHERE "guildId" = ${QUEST_GUILD} AND "userId" = ${userId} AND "day" = ${day}`;

      test("a day is created once, even when it is asked for many times at once", async () => {
        const u = user(100);
        await Promise.all(
          Array.from({ length: 8 }, () => quests.ensureQuestDay(QUEST_GUILD, u, info(), NOW)),
        );
        const rows = await questsOf(u);
        assert.equal(rows.length, 2);
        assert.deepEqual(
          rows.map((r) => r.slot),
          [0, 1],
        );
        assert.equal(
          await prisma.questDay.count({ where: { guildId: QUEST_GUILD, userId: u } }),
          1,
        );
      });

      test("the quests of a member do not change when asked for again", async () => {
        const u = user(101);
        const first = await quests.getQuestDay(QUEST_GUILD, u, info(), NOW);
        const again = await quests.getQuestDay(QUEST_GUILD, u, info(), NOW + 3600_000);
        assert.deepEqual(
          again.quests.map((q) => [q.type, q.target, q.reward]),
          first.quests.map((q) => [q.type, q.target, q.reward]),
        );
        assert.equal(first.resetsAt, Date.UTC(2026, 11, 12));
      });

      test("a new day brings new quests and keeps the old ones", async () => {
        const u = user(102);
        await quests.ensureQuestDay(QUEST_GUILD, u, info(), NOW);
        await quests.ensureQuestDay(QUEST_GUILD, u, info(), NOW + 24 * 3600_000);
        assert.equal((await questsOf(u, "2026-12-11")).length, 2);
        assert.equal((await questsOf(u, "2026-12-12")).length, 2);
      });

      test("progress stops at the target and only touches its own type", async () => {
        const u = user(103);
        const day = await quests.ensureQuestDay(
          QUEST_GUILD,
          u,
          info({ types: ["messages"], per_day: 1 }),
          NOW,
        );
        const [quest] = await questsOf(u);
        assert.equal(quest.type, "messages");

        await quests.addQuestProgress(QUEST_GUILD, u, day, "reactions", 5);
        assert.equal((await questsOf(u))[0].progress, 0);

        await quests.addQuestProgress(QUEST_GUILD, u, day, "messages", 1);
        assert.equal((await questsOf(u))[0].progress, 1);
        await quests.addQuestProgress(QUEST_GUILD, u, day, "messages", 100_000);
        assert.equal((await questsOf(u))[0].progress, quest.target);
      });

      test("nothing to claim until a quest is done", async () => {
        const u = user(104);
        await quests.ensureQuestDay(QUEST_GUILD, u, info(), NOW);
        const result = await quests.claimQuests(QUEST_GUILD, u, info(), NOW);
        assert.deepEqual(result, { ok: false, error: "nothing" });
        assert.equal(await walletOf(u, QUEST_GUILD), 0);
      });

      test("finished quests pay, and the bonus comes with the last one only", async () => {
        const u = user(105);
        await quests.ensureQuestDay(QUEST_GUILD, u, info(), NOW);
        const [first, second] = await questsOf(u);

        await prisma.quest.update({ where: { id: first.id }, data: { progress: first.target } });
        const part = await quests.claimQuests(QUEST_GUILD, u, info(), NOW);
        assert.deepEqual(part, {
          ok: true,
          claimed: 1,
          reward: first.reward,
          bonus: 0,
          streak: 0,
          streakBonus: 0,
        });
        assert.equal(await walletOf(u, QUEST_GUILD), first.reward);

        await prisma.quest.update({ where: { id: second.id }, data: { progress: second.target } });
        const rest = await quests.claimQuests(QUEST_GUILD, u, info(), NOW);
        assert.deepEqual(rest, {
          ok: true,
          claimed: 1,
          reward: second.reward,
          bonus: 50,
          streak: 0,
          streakBonus: 0,
        });
        assert.equal(await walletOf(u, QUEST_GUILD), first.reward + second.reward + 50);

        assert.deepEqual(await quests.claimQuests(QUEST_GUILD, u, info(), NOW), {
          ok: false,
          error: "nothing",
        });
      });

      test("pressing claim many times at once pays exactly once", async () => {
        const u = user(106);
        await quests.ensureQuestDay(QUEST_GUILD, u, info(), NOW);
        await finish(u);
        const rows = await questsOf(u);
        const expected = rows.reduce((sum, q) => sum + q.reward, 0) + 50;

        const results = await Promise.all(
          Array.from({ length: 10 }, () => quests.claimQuests(QUEST_GUILD, u, info(), NOW)),
        );
        assert.equal(results.filter((r) => r.ok).length, 1);
        assert.equal(await walletOf(u, QUEST_GUILD), expected);
      });

      test("a wallet that cannot hold the reward leaves the quests unclaimed", async () => {
        const u = user(107);
        await quests.ensureQuestDay(QUEST_GUILD, u, info(), NOW);
        await finish(u);
        await fund(u, wallet.WALLET_MAX - 1, QUEST_GUILD);

        const result = await quests.claimQuests(QUEST_GUILD, u, info(), NOW);
        assert.deepEqual(result, { ok: false, error: "overflow" });
        assert.equal(await walletOf(u, QUEST_GUILD), wallet.WALLET_MAX - 1);
        assert.equal((await questsOf(u)).filter((q) => q.claimedAt).length, 0);
        const day = await prisma.questDay.findFirst({ where: { guildId: QUEST_GUILD, userId: u } });
        assert.equal(day?.bonusClaimedAt, null);
      });

      /** Finish and claim a whole day, `n` days after `NOW`. */
      const playDay = async (u: string, n: number, over: Record<string, unknown> = {}) => {
        const at = NOW + n * 24 * 3600_000;
        const day = await quests.ensureQuestDay(QUEST_GUILD, u, info(over), at);
        await finish(u, day);
        return quests.claimQuests(QUEST_GUILD, u, info(over), at);
      };
      const streakPart = (result: Awaited<ReturnType<typeof quests.claimQuests>>) =>
        result.ok ? [result.streak, result.streakBonus] : result;

      test("days in a row add to the bonus, a missed day starts it over", async () => {
        const u = user(120);
        const over = { streak_percent: 10, streak_max_days: 7 };
        assert.deepEqual(streakPart(await playDay(u, 0, over)), [0, 0]);
        assert.deepEqual(streakPart(await playDay(u, 1, over)), [1, 5]); // 10 % of 50
        assert.deepEqual(streakPart(await playDay(u, 2, over)), [2, 10]);
        assert.deepEqual(streakPart(await playDay(u, 4, over)), [0, 0]); // day 3 was missed
        assert.deepEqual(streakPart(await playDay(u, 5, over)), [1, 5]);
      });

      test("the streak bonus stops growing at the limit and is paid with the day", async () => {
        const u = user(121);
        const over = { streak_percent: 20, streak_max_days: 2 };
        await playDay(u, 0, over);
        await playDay(u, 1, over);
        await playDay(u, 2, over);
        const before = await walletOf(u, QUEST_GUILD);
        const fourth = await playDay(u, 3, over);
        assert.deepEqual(streakPart(fourth), [3, 20]); // 2 days count: 2 × 20 % of 50
        if (!fourth.ok) throw new Error("not paid");
        assert.equal((await walletOf(u, QUEST_GUILD)) - before, fourth.reward + 50 + 20);
      });

      test("a server that turns streaks off pays no extra, and the streak is still counted", async () => {
        const u = user(122);
        await playDay(u, 0, { streak_percent: 0 });
        assert.deepEqual(streakPart(await playDay(u, 1, { streak_percent: 0 })), [1, 0]);
        const view = await quests.getQuestDay(QUEST_GUILD, u, info(), NOW + 2 * 24 * 3600_000);
        assert.equal(view.streak, 2);
      });

      test("yesterday's quests cannot be claimed today", async () => {
        const u = user(108);
        await quests.ensureQuestDay(QUEST_GUILD, u, info(), NOW);
        await finish(u);
        const result = await quests.claimQuests(QUEST_GUILD, u, info(), NOW + 24 * 3600_000);
        assert.deepEqual(result, { ok: false, error: "nothing" });
      });

      test("the tracker counts what members do and writes it in a batch", async () => {
        await prisma.guild.update({
          where: { id: QUEST_GUILD },
          data: {
            questSettings: {
              enabled: true,
              per_day: 1,
              reward: 100,
              bonus: 0,
              types: ["messages"],
            },
          },
        });
        await quests.reloadQuestGuilds();

        const u = user(109);
        const t0 = Date.now();
        quests.trackQuest(QUEST_GUILD, u, "messages", 1, t0);
        quests.trackQuest(QUEST_GUILD, u, "messages", 1, t0 + 1_000); // inside the 10 s throttle
        quests.trackQuest(QUEST_GUILD, u, "messages", 1, t0 + 11_000);
        quests.trackQuest(QUEST_GUILD, u, "reactions", 1, t0); // not among the enabled types
        quests.trackQuest("990000000000009999", u, "messages", 1, t0); // a server without quests
        await quests.flushQuestProgress();

        const day = new Date().toISOString().slice(0, 10);
        const rows = await prisma.quest.findMany({
          where: { guildId: QUEST_GUILD, userId: u, day },
        });
        assert.equal(rows.length, 1);
        assert.equal(rows[0].type, "messages");
        assert.equal(rows[0].progress, 2, "the second call was throttled");
        assert.equal(await prisma.quest.count({ where: { guildId: "990000000000009999" } }), 0);
      });

      test("minutes of voice that are not whole add up instead of being lost", async () => {
        await prisma.guild.update({
          where: { id: QUEST_GUILD },
          data: {
            levelsEnabled: true,
            questSettings: {
              enabled: true,
              per_day: 1,
              reward: 100,
              bonus: 0,
              types: ["voice_minutes"],
            },
          },
        });
        await quests.reloadQuestGuilds();

        const u = user(110);
        quests.trackQuest(QUEST_GUILD, u, "voice_minutes", 0.6);
        await quests.flushQuestProgress();
        quests.trackQuest(QUEST_GUILD, u, "voice_minutes", 0.6);
        await quests.flushQuestProgress();

        const day = new Date().toISOString().slice(0, 10);
        const [row] = await prisma.quest.findMany({
          where: { guildId: QUEST_GUILD, userId: u, day },
        });
        assert.equal(row.type, "voice_minutes");
        assert.equal(row.progress, 1, "0.6 + 0.6 minutes is one whole minute with 0.2 left over");
      });
    });

    describe("marriage", () => {
      const marry = (a: string, b: string, cost = 0, guildId = MARRY_GUILD) =>
        marriage.createMarriage({ guildId, proposerId: a, targetId: b, cost });

      test("two members marry and each finds the other", async () => {
        const [a, b] = [user(200), user(201)];
        const result = await marry(a, b);
        assert.equal(result.ok, true);

        const ofA = await marriage.findMarriage(MARRY_GUILD, a);
        const ofB = await marriage.findMarriage(MARRY_GUILD, b);
        assert.ok(ofA && ofB);
        assert.equal(ofA.id, ofB.id);
        assert.equal(marriage.partnerOf(ofA, a), b);
        assert.equal(marriage.partnerOf(ofB, b), a);
      });

      test("a member can only be married once, and who is already married is told", async () => {
        const [a, b, c] = [user(202), user(203), user(204)];
        await marry(a, b);

        assert.deepEqual(await marry(a, c), { ok: false, error: "proposer_married" });
        assert.deepEqual(await marry(c, b), { ok: false, error: "target_married" });
        assert.equal(
          await marriage.findMarriage(MARRY_GUILD, c),
          null,
          "the failed wedding left nothing",
        );
        assert.equal((await prisma.marriage.count({ where: { guildId: MARRY_GUILD } })) >= 1, true);
      });

      test("weddings that race for the same member produce exactly one marriage", async () => {
        const [a, b, c, d] = [user(205), user(206), user(207), user(208)];
        const results = await Promise.all([marry(a, b), marry(c, b), marry(d, b), marry(a, c)]);
        const married = results.filter((r) => r.ok).length;

        // b can be in one marriage only; a/c can win the last one if they were not taken by b's.
        assert.ok(married >= 1 && married <= 2);
        const members = await prisma.marriageMember.findMany({
          where: { guildId: MARRY_GUILD, userId: { in: [a, b, c, d] } },
        });
        const perUser = new Map<string, number>();
        for (const member of members)
          perUser.set(member.userId, (perUser.get(member.userId) ?? 0) + 1);
        assert.ok(
          [...perUser.values()].every((count) => count === 1),
          "nobody is in two marriages",
        );
      });

      test("the price is paid by the proposer, and a poor proposer is not married", async () => {
        const [a, b, c] = [user(209), user(210), user(211)];
        await fund(a, 100, MARRY_GUILD);

        assert.deepEqual(await marry(c, b, 500), { ok: false, error: "insufficient" });
        assert.equal(await marriage.findMarriage(MARRY_GUILD, b), null);

        assert.equal((await marry(a, b, 80)).ok, true);
        assert.equal(await walletOf(a, MARRY_GUILD), 20);
      });

      test("a failed wedding gives the price back", async () => {
        const [a, b, c] = [user(212), user(213), user(214)];
        await marry(b, c);
        await fund(a, 1000, MARRY_GUILD);

        const result = await marry(a, b, 300);
        assert.deepEqual(result, { ok: false, error: "target_married" });
        assert.equal(await walletOf(a, MARRY_GUILD), 1000, "nothing was taken");
      });

      test("the same pair can marry on another server", async () => {
        const [a, b] = [user(215), user(216)];
        assert.equal((await marry(a, b)).ok, true);
        assert.equal((await marry(a, b, 0, OTHER_GUILD)).ok, true);
      });

      test("a divorce ends it for both, costs the one who files and cannot be repeated", async () => {
        const [a, b] = [user(217), user(218)];
        await marry(a, b);
        await fund(b, 500, MARRY_GUILD);

        const result = await marriage.divorce({ guildId: MARRY_GUILD, userId: b, cost: 120 });
        assert.equal(result.ok, true);
        assert.equal(await walletOf(b, MARRY_GUILD), 380);
        assert.equal(await marriage.findMarriage(MARRY_GUILD, a), null);
        assert.equal(await marriage.findMarriage(MARRY_GUILD, b), null);

        assert.deepEqual(await marriage.divorce({ guildId: MARRY_GUILD, userId: a, cost: 0 }), {
          ok: false,
          error: "not_married",
        });
        assert.equal((await marry(a, b)).ok, true, "free to marry again");
      });

      test("a divorce that cannot be paid for changes nothing", async () => {
        const [a, b] = [user(219), user(220)];
        await marry(a, b);
        const result = await marriage.divorce({ guildId: MARRY_GUILD, userId: a, cost: 999 });
        assert.deepEqual(result, { ok: false, error: "insufficient" });
        assert.ok(await marriage.findMarriage(MARRY_GUILD, a));
      });

      test("a member who leaves takes the marriage with them, for free", async () => {
        const [a, b] = [user(221), user(222)];
        await marry(a, b);
        const ended = await marriage.endMarriageOfLeaver(MARRY_GUILD, a);
        assert.ok(ended);
        assert.equal(marriage.partnerOf(ended, a), b);
        assert.equal(await marriage.findMarriage(MARRY_GUILD, b), null);
        assert.equal(await marriage.endMarriageOfLeaver(MARRY_GUILD, a), null);
      });

      test("a milestone is recorded once, even when two checks run together", async () => {
        const [a, b] = [user(223), user(224)];
        const wed = await marry(a, b);
        assert.ok(wed.ok);
        const id = wed.ok ? wed.marriage.id : "";

        const runs = await Promise.all(
          [30, 30, 30].map((days) => marriage.recordMilestone(id, days)),
        );
        assert.equal(runs.filter(Boolean).length, 1);
        assert.equal(await marriage.recordMilestone(id, 7), false, "never goes back");
        assert.equal(await marriage.recordMilestone(id, 100), true);
      });

      test("removing a server removes its marriages", async () => {
        const guildId = "990000000000000099";
        await prisma.guild.upsert({ where: { id: guildId }, update: {}, create: { id: guildId } });
        await marry(user(225), user(226), 0, guildId);
        await prisma.guild.delete({ where: { id: guildId } });
        assert.equal(await prisma.marriage.count({ where: { guildId } }), 0);
        assert.equal(await prisma.marriageMember.count({ where: { guildId } }), 0);
      });
    });
  },
);
