import { test } from "node:test";
import assert from "node:assert/strict";
import {
  USER_FLAG_SPAMMER,
  type AccountSnapshot,
  type StoredEvidence,
  canConfirm,
  crossGuildWeight,
  findCohort,
  guildsOf,
  profileSignals,
  scoreOf,
  worthStoring,
} from "../src/helpers/antiScraper/signals";
import {
  normalizeAntiScraperSettings,
  normalizeScraperConfig,
  scraperLevel,
  usernameShape,
} from "../src/types/helpers/AntiScraperSchema";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-04T12:00:00Z");

function account(overrides: Partial<AccountSnapshot> = {}): AccountSnapshot {
  return {
    id: "1",
    username: "someone",
    avatar: "a_hash",
    flags: 0n,
    createdAt: new Date(now.getTime() - 400 * DAY),
    bot: false,
    ...overrides,
  };
}

function evidence(overrides: Partial<StoredEvidence> = {}): StoredEvidence {
  return {
    kind: "cross_guild_join",
    weight: 20,
    automatic: true,
    guildId: null,
    data: {},
    createdAt: new Date(now.getTime() - DAY),
    expiresAt: new Date(now.getTime() + DAY),
    ...overrides,
  };
}

test("an old account with an avatar and no flags has no signals", () => {
  assert.deepEqual(profileSignals(account(), now), []);
});

test("young account without an avatar only gets supporting signals, never a record", () => {
  const signals = profileSignals(
    account({ avatar: null, createdAt: new Date(now.getTime() - 2 * DAY) }),
    now,
  );
  assert.deepEqual(
    signals.map((s) => [s.kind, s.weight]),
    [
      ["young_account", 10],
      ["default_avatar", 5],
    ],
  );
  assert.equal(worthStoring(signals), false);
});

test("an account between 7 and 30 days old weighs less", () => {
  const [signal] = profileSignals(account({ createdAt: new Date(now.getTime() - 20 * DAY) }), now);
  assert.equal(signal.kind, "young_account");
  assert.equal(signal.weight, 5);
});

test("the spammer flag is strong enough to store the account", () => {
  const signals = profileSignals(account({ flags: USER_FLAG_SPAMMER }), now);
  assert.deepEqual(
    signals.map((s) => s.kind),
    ["spammer_flag"],
  );
  assert.equal(worthStoring(signals), true);
});

test("a burst counts from the third server: 20 per server from there", () => {
  assert.equal(crossGuildWeight(1, 3), 0);
  assert.equal(crossGuildWeight(2, 3), 0);
  assert.equal(crossGuildWeight(3, 3), 20);
  assert.equal(crossGuildWeight(4, 3), 40);
  assert.equal(crossGuildWeight(5, 3), 60);
});

test("expired evidence no longer counts", () => {
  const items = [evidence(), evidence({ weight: 40, expiresAt: new Date(now.getTime() - 1) })];
  assert.equal(scoreOf(items, now, null), 20);
});

test("after a clearing only newer evidence counts", () => {
  const clearedAt = new Date(now.getTime() - 2 * DAY);
  const items = [
    evidence({ createdAt: new Date(now.getTime() - 3 * DAY) }),
    evidence({ createdAt: new Date(now.getTime() - DAY), weight: 15 }),
  ];
  assert.equal(scoreOf(items, now, clearedAt), 15);
});

test("reports alone are not enough to confirm, nor are supporting signals", () => {
  const report = evidence({ kind: "report", automatic: false, weight: 15 });
  const inactive = evidence({ kind: "inactive", weight: 10 });
  assert.equal(canConfirm([report, inactive], now), false);
  assert.equal(canConfirm([report, inactive, evidence()], now), true);
  assert.equal(
    canConfirm([report, evidence({ expiresAt: new Date(now.getTime() - 1) })], now),
    false,
  );
});

test("servers are collected from the evidence and from bursts", () => {
  const guilds = guildsOf([
    evidence({ guildId: "g1", kind: "report" }),
    evidence({ data: { guilds: ["g1", "g2", "g3"] } }),
  ]);
  assert.deepEqual([...guilds].sort(), ["g1", "g2", "g3"]);
});

test("levels follow the thresholds and the review status", () => {
  assert.equal(scraperLevel("suspected", 39), "clear");
  assert.equal(scraperLevel("suspected", 40), "watch");
  assert.equal(scraperLevel("suspected", 80), "high");
  assert.equal(scraperLevel("confirmed", 0), "confirmed");
  assert.equal(scraperLevel("cleared", 100), "cleared");
  assert.equal(scraperLevel(null, 55), "watch");
});

test("settings are filled in and kept in range", () => {
  const settings = normalizeAntiScraperSettings({
    enabled: true,
    mode: "ban",
    alert_threshold: 5,
    inactive_after_days: 99,
  });
  assert.equal(settings.enabled, true);
  assert.equal(settings.mode, "shadow");
  assert.equal(settings.alert_threshold, 40);
  assert.equal(settings.inactive_after_days, 30);
  assert.equal(settings.share_to_global, false);
  assert.deepEqual(normalizeScraperConfig(null), { window_minutes: 60, min_guilds: 3 });
});

test("supporting signals add up to 30 at most", () => {
  const quiet = ["g1", "g2", "g3", "g4"].flatMap((guildId) => [
    evidence({ kind: "inactive", weight: 10, guildId }),
    evidence({ kind: "onboarding", weight: 10, guildId }),
  ]);
  assert.equal(scoreOf([evidence({ weight: 40 }), ...quiet], now, null), 70);
});

test("usernames made from one template share a shape, ordinary names do not", () => {
  assert.equal(usernameShape("bot_1234"), usernameShape("bot_9876"));
  assert.equal(usernameShape("xk29fj11"), usernameShape("qa83lp20"));
  assert.notEqual(usernameShape("alice"), usernameShape("bob1987"));
  assert.notEqual(usernameShape("ab12"), usernameShape("abcdefgh12345678"));
});

test("three fresh accounts named alike joining together form a batch, two do not", () => {
  const created = now.getTime() - 2 * DAY;
  const entry = (id: string, shape = "a0:2", c = created, at = now.getTime()) => ({
    id,
    created: c,
    shape,
    at,
  });
  assert.equal(findCohort([entry("1"), entry("2")], entry("2")), null);
  const batch = findCohort(
    [entry("1", "a0:2", created, 1), entry("2", "a0:2", created, 2)],
    entry("3", "a0:2", created, 3),
  );
  assert.deepEqual(
    batch?.map((item) => item.id),
    ["1", "2", "3"],
  );
  // A different naming scheme, or an account created long before, is not part of it.
  assert.equal(findCohort([entry("1"), entry("2", "a:1")], entry("3")), null);
  assert.equal(findCohort([entry("1"), entry("2", "a0:2", created - 30 * DAY)], entry("3")), null);
  // The same account joining twice counts once.
  assert.equal(findCohort([entry("1"), entry("1")], entry("1")), null);
});

test("trap settings survive normalization only when complete", () => {
  const full = normalizeAntiScraperSettings({
    honeypot: { channel_id: "1", message_id: "2", beacon: "t", created_at: "x" },
  });
  assert.deepEqual(full.honeypot, {
    channel_id: "1",
    message_id: "2",
    beacon: "t",
    created_at: "x",
  });
  assert.equal(normalizeAntiScraperSettings({ honeypot: { channel_id: "1" } }).honeypot, null);
});

test("imports are manual: a list alone never allows confirming", () => {
  assert.equal(
    canConfirm([evidence({ kind: "import", automatic: false, weight: 60 })], now),
    false,
  );
});
