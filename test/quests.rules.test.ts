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
