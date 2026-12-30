/**
 * Members who left: the rows are kept, the boards skip them.
 *
 * The pure planning always runs. The part against a real PostgreSQL (the flag, the boards, the sync after a
 * start with thousands of rows) is skipped unless `AMELIA_TEST_DATABASE_URL` points at a database with the
 * migrations applied. It writes to `Guild`/`User` rows of a test guild and removes them at the end.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { isCompleteMemberList, planPresence } from "../src/helpers/members/presence";

const row = (userId: string, left = false) => ({ userId, leftAt: left ? new Date(1) : null });

describe("planning who left", () => {
  test("marks the ones that are gone and unmarks the ones that are back", () => {
    const plan = planPresence([row("a"), row("b"), row("c", true), row("d", true)], new Set(["a", "c"]));
    assert.deepEqual(plan.leave, ["b"]);
    assert.deepEqual(plan.back, ["c"]);
  });

  test("changes nothing when the rows already match", () => {
    const plan = planPresence([row("a"), row("b", true)], new Set(["a"]));
    assert.deepEqual(plan, { leave: [], back: [] });
  });

  test("a member that has no row yet is not touched", () => {
    assert.deepEqual(planPresence([row("a")], new Set(["a", "x", "y"])), { leave: [], back: [] });
  });
});

describe("trusting a fetched member list", () => {
  test("an empty list is never believed", () => {
    assert.equal(isCompleteMemberList(0, 0), false);
    assert.equal(isCompleteMemberList(0, 500), false);
  });
  test("a list close to the member count is", () => {
    assert.equal(isCompleteMemberList(500, 500), true);
    assert.equal(isCompleteMemberList(492, 500), true);
  });
  test("a list much shorter than the member count is not", () => {
    assert.equal(isCompleteMemberList(300, 500), false);
  });
});

const url = process.env.AMELIA_TEST_DATABASE_URL;
const GUILD = "980000000000000001";
const OTHER = "980000000000000002";
const BIG = "980000000000000003";
const uid = (n: number) => `98100000000${String(n).padStart(7, "0")}`;

describe(
  "members who left, on PostgreSQL",
  { skip: url ? false : "AMELIA_TEST_DATABASE_URL not set" },
  () => {
    let prisma: typeof import("../src/database/prisma").prisma;
    let presence: typeof import("../src/helpers/members/presence");
    let board: typeof import("../src/helpers/leaderboard");

    const seed = (guildId: string, n: number, extra: Partial<{ totalXp: number; voiceTime: number; wallet: number; bank: number }> = {}) =>
      prisma.user.create({
        data: { guildId, userId: uid(n), balanceNumber: `n${n}`, ...extra },
      });
    const leftAtOf = async (guildId: string, n: number) =>
      (await prisma.user.findUnique({ where: { userId_guildId: { userId: uid(n), guildId } } }))?.leftAt ?? null;
    const ids = (r: { results: { userId: string }[] }) => r.results.map((e) => e.userId);

    before(async () => {
      process.env.DATABASE_URL = url;
      ({ prisma } = await import("../src/database/prisma"));
      presence = await import("../src/helpers/members/presence");
      board = await import("../src/helpers/leaderboard");
      for (const id of [GUILD, OTHER, BIG]) await prisma.guild.upsert({ where: { id }, update: {}, create: { id } });
    });

    after(async () => {
      await prisma.user.deleteMany({ where: { guildId: { in: [GUILD, OTHER, BIG] } } });
      await prisma.guild.deleteMany({ where: { id: { in: [GUILD, OTHER, BIG] } } });
      await prisma.$disconnect();
    });

    test("a member who left stays out of every board and out of the total, and keeps their data", async () => {
      await seed(GUILD, 1, { totalXp: 900, voiceTime: 10, wallet: 5, bank: 5 });
      await seed(GUILD, 2, { totalXp: 800, voiceTime: 90, wallet: 500, bank: 500 });
      await seed(GUILD, 3, { totalXp: 700, voiceTime: 50, wallet: 50, bank: 50 });
      await seed(OTHER, 2, { totalXp: 9999, voiceTime: 9999, wallet: 9999 });

      assert.equal((await board.leaderboardPage(GUILD, "level", 0, 10)).total, 3);
      assert.equal(await presence.markLeft(GUILD, uid(1)), true);

      for (const sort of ["level", "voice", "coins"] as const) {
        const page = await board.leaderboardPage(GUILD, sort, 0, 10);
        assert.equal(page.total, 2, sort);
        assert.ok(!ids(page).includes(uid(1)), sort);
      }
      assert.deepEqual(ids(await board.leaderboardPage(GUILD, "level", 0, 10)), [uid(2), uid(3)]);

      const kept = await prisma.user.findUnique({ where: { userId_guildId: { userId: uid(1), guildId: GUILD } } });
      assert.equal(kept?.totalXp, 900);
      assert.equal(kept?.wallet, 5);
    });

    test("pages are cut from the members who are still there", async () => {
      assert.deepEqual(ids(await board.leaderboardPage(GUILD, "level", 0, 1)), [uid(2)]);
      assert.deepEqual(ids(await board.leaderboardPage(GUILD, "level", 1, 1)), [uid(3)]);
      assert.deepEqual(ids(await board.leaderboardPage(GUILD, "level", 2, 1)), []);
    });

    test("marking twice changes nothing, and the same member in another server is untouched", async () => {
      assert.equal(await presence.markLeft(GUILD, uid(1)), false);
      assert.equal(await leftAtOf(OTHER, 2), null);
      assert.equal((await board.leaderboardPage(OTHER, "level", 0, 10)).total, 1);
    });

    test("a member who comes back is on the boards again with what they had", async () => {
      assert.equal(await presence.markPresent(GUILD, uid(1)), true);
      assert.equal(await presence.markPresent(GUILD, uid(1)), false);
      const page = await board.leaderboardPage(GUILD, "level", 0, 10);
      assert.deepEqual(ids(page), [uid(1), uid(2), uid(3)]);
      assert.equal(page.results[0].totalXp, 900);
    });

    test("the sync after a start marks those who left while the bot was off and unmarks those who returned", async () => {
      await presence.markLeft(GUILD, uid(3)); // marked, but is on the server again
      const result = await presence.reconcilePresence(GUILD, new Set([uid(1), uid(3)])); // uid(2) is gone
      assert.deepEqual(result, { left: 1, back: 1 });
      assert.notEqual(await leftAtOf(GUILD, 2), null);
      assert.equal(await leftAtOf(GUILD, 3), null);
      assert.equal(await leftAtOf(GUILD, 1), null);
      // running it again finds nothing to do
      assert.deepEqual(await presence.reconcilePresence(GUILD, new Set([uid(1), uid(3)])), { left: 0, back: 0 });
    });

    test("thousands of rows are updated in chunks", async () => {
      await prisma.user.createMany({
        data: Array.from({ length: 2300 }, (_, i) => ({ guildId: BIG, userId: uid(10_000 + i), balanceNumber: `b${i}` })),
      });
      const stay = new Set(Array.from({ length: 100 }, (_, i) => uid(10_000 + i)));
      assert.deepEqual(await presence.reconcilePresence(BIG, stay), { left: 2200, back: 0 });
      assert.equal(await prisma.user.count({ where: { guildId: BIG, leftAt: null } }), 100);
      assert.equal((await board.leaderboardPage(BIG, "level", 0, 10)).total, 100);
    });

    test("a short member list is not applied and an unavailable server is skipped", async () => {
      const fake = (available: boolean, size: number, memberCount: number) =>
        ({
          id: BIG,
          available,
          memberCount,
          members: { fetch: async () => new Map(Array.from({ length: size }, (_, i) => [uid(10_000 + i), {}])) },
        }) as never;

      assert.deepEqual(await presence.syncGuildMembers(fake(true, 3, 2300)), { left: 0, back: 0, skipped: "incomplete" });
      assert.deepEqual(await presence.syncGuildMembers(fake(false, 2300, 2300)), { left: 0, back: 0, skipped: "unavailable" });
      assert.equal(await prisma.user.count({ where: { guildId: BIG, leftAt: null } }), 100);

      // a complete list brings everyone back
      assert.deepEqual(await presence.syncGuildMembers(fake(true, 2300, 2300)), { left: 0, back: 2200 });
      assert.equal(await prisma.user.count({ where: { guildId: BIG, leftAt: null } }), 2300);
    });

    test("the start-up handler indexes every server once the bot is ready", async () => {
      require("@hitomihiumi/colors.ts");
      const { EventEmitter } = await import("node:events");
      const stay = new Set(Array.from({ length: 50 }, (_, i) => uid(10_000 + i)));
      const guild = {
        id: BIG,
        available: true,
        memberCount: 50,
        members: { fetch: async () => new Map([...stay].map((id) => [id, {}])) },
      };
      const client = Object.assign(new EventEmitter(), { guilds: { cache: new Map([[BIG, guild]]) } });
      // A new row for someone who is not on the server: the sync must mark them as well.
      await seed(BIG, 99_000);

      require("../src/handlers/memberPresence")(client);
      client.emit("clientReady");

      const deadline = Date.now() + 8_000;
      let present = -1;
      while (Date.now() < deadline) {
        present = await prisma.user.count({ where: { guildId: BIG, leftAt: null } });
        if (present === 50) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.equal(present, 50);
    });
  },
);
