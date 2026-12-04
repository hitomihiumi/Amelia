import { test } from "node:test";
import assert from "node:assert/strict";
import {
  USER_FLAG_SPAMMER,
  type AccountSnapshot,
  type StoredEvidence,
  canConfirm,
  crossGuildWeight,
  guildsOf,
  profileSignals,
  scoreOf,
  worthStoring,
} from "../src/helpers/antiScraper/signals";
import {
  normalizeAntiScraperSettings,
  normalizeScraperConfig,
  scraperLevel,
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
