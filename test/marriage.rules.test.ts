import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkProposal,
  isFreshMilestone,
  milestoneProgress,
  milestonesUpTo,
  nextMilestone,
  pendingMilestone,
  previousMilestone,
  togetherFor,
} from "../src/helpers/marriage/rules";
import {
  DEFAULT_MARRIAGE_SETTINGS,
  normalizeMarriageSettings,
} from "../src/types/helpers/MarriageSchema";

const utc = (y: number, m: number, d: number, h = 0) => new Date(Date.UTC(y, m - 1, d, h));

test("a stored value is repaired", () => {
  assert.deepEqual(normalizeMarriageSettings(null), DEFAULT_MARRIAGE_SETTINGS);

  const fixed = normalizeMarriageSettings({
    enabled: true,
    cost: -10,
    divorce_cost: 1.4,
    role_id: "not a role",
    announce_channel: "123456789012345678",
  });
  assert.equal(fixed.cost, 0);
  assert.equal(fixed.divorce_cost, 1);
  assert.equal(fixed.role_id, null, "only a snowflake is a role");
  assert.equal(fixed.announce_channel, "123456789012345678");
});

test("the time together is counted in calendar years, months and days", () => {
  assert.deepEqual(togetherFor(utc(2026, 1, 1), utc(2026, 1, 1)), {
    years: 0,
    months: 0,
    days: 0,
    totalDays: 0,
  });
  assert.deepEqual(togetherFor(utc(2026, 1, 1), utc(2026, 1, 8)), {
    years: 0,
    months: 0,
    days: 7,
    totalDays: 7,
  });
  assert.deepEqual(togetherFor(utc(2025, 11, 20), utc(2026, 12, 11)), {
    years: 1,
    months: 0,
    days: 21,
    totalDays: 386,
  });
  assert.deepEqual(togetherFor(utc(2025, 12, 31), utc(2026, 3, 1)), {
    years: 0,
    months: 2,
    days: 1,
    totalDays: 60,
  });
});

test("a clock that went backwards does not give negative time", () => {
  assert.deepEqual(togetherFor(utc(2026, 5, 1), utc(2026, 4, 1)), {
    years: 0,
    months: 0,
    days: 0,
    totalDays: 0,
  });
});

test("milestones: a week, a month, 100 days, half a year, a year, then every year", () => {
  assert.deepEqual(milestonesUpTo(6), []);
  assert.deepEqual(milestonesUpTo(100), [7, 30, 100]);
  assert.deepEqual(milestonesUpTo(365), [7, 30, 100, 180, 365]);
  assert.deepEqual(milestonesUpTo(1100), [7, 30, 100, 180, 365, 730, 1095]);

  assert.equal(nextMilestone(0), 7);
  assert.equal(nextMilestone(7), 30);
  assert.equal(nextMilestone(364), 365);
  assert.equal(nextMilestone(365), 730);
  assert.equal(nextMilestone(800), 1095);
});

test("only the latest milestone not announced yet is pending", () => {
  assert.equal(pendingMilestone(3, 0), null);
  assert.equal(pendingMilestone(7, 0), 7);
  assert.equal(pendingMilestone(7, 7), null, "already announced");
  assert.equal(pendingMilestone(45, 7), 30);
  assert.equal(pendingMilestone(400, 0), 365, "several at once collapse into the latest");
  assert.equal(pendingMilestone(400, 365), null);
});

test("an old milestone is not worth a message", () => {
  assert.equal(isFreshMilestone(30, 30), true);
  assert.equal(isFreshMilestone(31, 30), true);
  assert.equal(isFreshMilestone(32, 30), false);
});

test("a proposal is refused for the obvious reasons, in order", () => {
  const ok = {
    proposerId: "1",
    targetId: "2",
    targetIsBot: false,
    proposerMarried: false,
    targetMarried: false,
  };
  assert.equal(checkProposal(ok), null);
  assert.equal(checkProposal({ ...ok, targetId: "1" }), "self");
  assert.equal(checkProposal({ ...ok, targetIsBot: true }), "bot");
  assert.equal(
    checkProposal({ ...ok, proposerMarried: true, targetMarried: true }),
    "proposer_married",
  );
  assert.equal(checkProposal({ ...ok, targetMarried: true }), "target_married");
});

test("on any pair of dates the parts are sane and add up to the total", () => {
  let seed = 12345;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 5000; i++) {
    const from = new Date(Date.UTC(2020, 0, 1) + Math.floor(random() * 2200) * 86_400_000);
    const to = new Date(from.getTime() + Math.floor(random() * 1500 * 86_400_000));
    const result = togetherFor(from, to);

    assert.ok(result.days >= 0 && result.days <= 31, `days ${result.days} for ${from} -> ${to}`);
    assert.ok(result.months >= 0 && result.months <= 11, `months ${result.months}`);
    assert.ok(result.years >= 0);
    assert.equal(result.totalDays, Math.floor((to.getTime() - from.getTime()) / 86_400_000));
    // The parts never claim more time than has passed.
    assert.ok(result.years * 365 + result.months * 28 + result.days <= result.totalDays + 1);
  }
});

test("the previous milestone is the last one reached", () => {
  assert.equal(previousMilestone(0), 0);
  assert.equal(previousMilestone(6), 0);
  assert.equal(previousMilestone(7), 7);
  assert.equal(previousMilestone(364), 180);
  assert.equal(previousMilestone(365), 365);
  assert.equal(previousMilestone(500), 365);
  assert.equal(previousMilestone(800), 730);
});

test("progress to the next milestone stays between 0 and 1 and grows with the days", () => {
  assert.equal(milestoneProgress(0), 0);
  assert.equal(milestoneProgress(7), 0, "just reached a milestone: the next stretch starts");
  assert.ok(Math.abs(milestoneProgress(18) - 11 / 23) < 1e-9);
  let last = -1;
  for (let days = 0; days < 3000; days++) {
    const value = milestoneProgress(days);
    assert.ok(value >= 0 && value < 1, `day ${days}: ${value}`);
    const reset = days > 0 && milestonesUpTo(days).includes(days);
    if (!reset) assert.ok(value >= last, `day ${days} went back`);
    last = value;
  }
});
