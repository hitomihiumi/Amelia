import { test } from "node:test";
import assert from "node:assert/strict";
import {
  QUEST_TEMPLATES,
  availableQuestTypes,
  dayKey,
  drawQuests,
  hashSeed,
  nextResetMs,
  progressBar,
  rewardFor,
  seededRandom,
  previousDay,
  streakBefore,
  streakBonusFor,
} from "../src/helpers/quests/rules";
import {
  DEFAULT_QUEST_SETTINGS,
  QUEST_TYPES,
  normalizeQuestSettings,
} from "../src/types/helpers/QuestSchema";

const settings = { ...DEFAULT_QUEST_SETTINGS, enabled: true };
const everything = { levels: true, work: true, claim: true, transfers: true };

test("a stored value is repaired", () => {
  assert.deepEqual(normalizeQuestSettings(undefined), DEFAULT_QUEST_SETTINGS);

  const fixed = normalizeQuestSettings({
    enabled: true,
    per_day: 99,
    reward: 0,
    bonus: -1,
    utc_offset: 40,
    types: ["pay", "nonsense", "pay"],
  });
  assert.equal(fixed.per_day, 5);
  assert.equal(fixed.reward, 1);
  assert.equal(fixed.bonus, 0);
  assert.equal(fixed.utc_offset, 14);
  assert.deepEqual(fixed.types, ["pay"], "unknown and repeated types are dropped");
});

test("streak settings are repaired, and old settings without them get the defaults", () => {
  const old = normalizeQuestSettings({ enabled: true, per_day: 2 });
  assert.equal(old.streak_percent, DEFAULT_QUEST_SETTINGS.streak_percent);
  assert.equal(old.streak_max_days, DEFAULT_QUEST_SETTINGS.streak_max_days);

  const fixed = normalizeQuestSettings({ streak_percent: 900, streak_max_days: 0 });
  assert.equal(fixed.streak_percent, 100);
  assert.equal(fixed.streak_max_days, 1);
  assert.equal(normalizeQuestSettings({ streak_percent: 0 }).streak_percent, 0, "0 turns it off");
});

test("an empty or broken list of types falls back to every type", () => {
  assert.deepEqual(normalizeQuestSettings({ types: [] }).types, [...QUEST_TYPES]);
  assert.deepEqual(normalizeQuestSettings({ types: ["x"] }).types, [...QUEST_TYPES]);
  assert.deepEqual(normalizeQuestSettings({ types: "messages" }).types, [...QUEST_TYPES]);
});

test("a quest is only drawn when the server can finish it", () => {
  assert.deepEqual(availableQuestTypes(settings, everything), [...QUEST_TYPES]);

  const bare = { levels: false, work: false, claim: false, transfers: false };
  assert.deepEqual(availableQuestTypes(settings, bare), ["messages", "reactions"]);

  const onlyPay = { ...settings, types: ["pay" as const] };
  assert.deepEqual(availableQuestTypes(onlyPay, bare), [], "nothing left to draw");
  assert.deepEqual(availableQuestTypes(onlyPay, everything), ["pay"]);
});

test("the same seed always draws the same quests, another seed draws others", () => {
  const a = drawQuests("g:u:2026-12-11", [...QUEST_TYPES], settings);
  const b = drawQuests("g:u:2026-12-11", [...QUEST_TYPES], settings);
  assert.deepEqual(a, b);

  const days = new Set(
    Array.from({ length: 30 }, (_, i) =>
      JSON.stringify(drawQuests(`g:u:day${i}`, [...QUEST_TYPES], settings)),
    ),
  );
  assert.ok(days.size > 20, "different days differ");
});

test("a day has per_day quests of different types, targets inside their template", () => {
  for (let i = 0; i < 200; i++) {
    const quests = drawQuests(`seed${i}`, [...QUEST_TYPES], { ...settings, per_day: 4 });
    assert.equal(quests.length, 4);
    assert.equal(new Set(quests.map((q) => q.type)).size, 4, "no repeated type");
    assert.deepEqual(
      quests.map((q) => q.slot),
      [0, 1, 2, 3],
    );

    for (const quest of quests) {
      const { min, max, step } = QUEST_TEMPLATES[quest.type];
      assert.ok(quest.target >= min && quest.target <= max, `${quest.type} ${quest.target}`);
      assert.equal((quest.target - min) % step, 0);
      assert.ok(quest.reward >= 1);
    }
  }
});

test("a server with fewer possible types than per_day gets what exists", () => {
  const quests = drawQuests("s", ["messages", "reactions"], { ...settings, per_day: 5 });
  assert.equal(quests.length, 2);
  assert.deepEqual(drawQuests("s", [], settings), []);
});

test("every type shows up over many draws", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 100; i++) {
    for (const quest of drawQuests(`x${i}`, [...QUEST_TYPES], settings)) seen.add(quest.type);
  }
  assert.equal(seen.size, QUEST_TYPES.length);
});

test("rewards grow with the target, from 60 % to 140 % of the base", () => {
  assert.equal(rewardFor("messages", 20, 200), 120);
  assert.equal(rewardFor("messages", 60, 200), 200);
  assert.equal(rewardFor("messages", 100, 200), 280);
  assert.equal(rewardFor("claim", 1, 200), 200, "a fixed target pays the base");
  assert.equal(rewardFor("work", 1, 3), 2, "a tiny base is not rounded to fives");
  assert.equal(rewardFor("work", 1, 1), 1, "never zero");
});

test("the seeded generator is stable and covers [0, 1)", () => {
  assert.equal(hashSeed("abc"), hashSeed("abc"));
  assert.notEqual(hashSeed("abc"), hashSeed("abd"));

  const random = seededRandom(42);
  const first = [random(), random(), random()];
  const again = seededRandom(42);
  assert.deepEqual([again(), again(), again()], first);
  assert.ok(first.every((n) => n >= 0 && n < 1));
});

test("the day follows the clock of the server", () => {
  const noon = Date.UTC(2026, 11, 11, 12, 0, 0);
  const lateEvening = Date.UTC(2026, 11, 11, 23, 30, 0);

  assert.equal(dayKey(noon, 0), "2026-12-11");
  assert.equal(dayKey(lateEvening, 0), "2026-12-11");
  assert.equal(dayKey(lateEvening, 1), "2026-12-12", "UTC+1 is already tomorrow");
  assert.equal(dayKey(Date.UTC(2026, 11, 11, 0, 30, 0), -5), "2026-12-10");
});

test("the next reset is the next midnight of that clock", () => {
  const noon = Date.UTC(2026, 11, 11, 12, 0, 0);
  assert.equal(nextResetMs(noon, 0), Date.UTC(2026, 11, 12, 0, 0, 0));
  assert.equal(
    nextResetMs(noon, 3),
    Date.UTC(2026, 11, 11, 21, 0, 0),
    "UTC+3 midnight is 21:00 UTC",
  );
  assert.equal(nextResetMs(noon, -5), Date.UTC(2026, 11, 12, 5, 0, 0));

  for (const offset of [-12, -5, 0, 3, 14]) {
    const reset = nextResetMs(noon, offset);
    assert.ok(reset > noon && reset - noon <= 24 * 3600_000);
    assert.notEqual(dayKey(reset - 1, offset), dayKey(reset, offset), "the day flips at the reset");
  }
});

test("the progress bar fills in whole cells and never overflows", () => {
  assert.equal(progressBar(0, 10), "▱▱▱▱▱▱▱▱▱▱");
  assert.equal(progressBar(3, 10), "▰▰▰▱▱▱▱▱▱▱");
  assert.equal(progressBar(10, 10), "▰▰▰▰▰▰▰▰▰▰");
  assert.equal(progressBar(99, 10), "▰▰▰▰▰▰▰▰▰▰");
  assert.equal(progressBar(0, 0), "▰▰▰▰▰▰▰▰▰▰");
});

test("the day before crosses month and year borders", () => {
  assert.equal(previousDay("2026-03-01"), "2026-02-28");
  assert.equal(previousDay("2024-03-01"), "2024-02-29");
  assert.equal(previousDay("2027-01-01"), "2026-12-31");
});

test("a streak counts the days in a row that end yesterday", () => {
  const days = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"];
  assert.equal(streakBefore(days, "2026-12-11"), 4);
  assert.equal(streakBefore([...days].reverse(), "2026-12-11"), 4, "order does not matter");
  assert.equal(streakBefore(days, "2026-12-12"), 0, "yesterday is missing");
  assert.equal(
    streakBefore(["2026-12-11", "2026-12-12"], "2026-12-11"),
    0,
    "today and later are ignored",
  );
  assert.equal(streakBefore(["2026-12-10", "2026-12-08"], "2026-12-11"), 1, "a gap ends it");
  assert.equal(streakBefore([], "2026-12-11"), 0);
});

test("the streak bonus is a share of the bonus per day, up to a limit", () => {
  const rules = { streak_percent: 10, streak_max_days: 3 };
  assert.equal(streakBonusFor(500, 0, rules), 0);
  assert.equal(streakBonusFor(500, 1, rules), 50);
  assert.equal(streakBonusFor(500, 3, rules), 150);
  assert.equal(streakBonusFor(500, 30, rules), 150);
  assert.equal(streakBonusFor(5, 1, rules), 0, "rounds down");
  assert.equal(streakBonusFor(500, 5, { ...rules, streak_percent: 0 }), 0);
  assert.equal(streakBonusFor(0, 5, rules), 0);
  assert.equal(streakBonusFor(500, -2, rules), 0);
});
