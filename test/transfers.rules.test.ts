import { test } from "node:test";
import assert from "node:assert/strict";
import { checkTransfer, feeFor, remainingToday } from "../src/helpers/transfers/rules";
import {
  DEFAULT_TRANSFER_SETTINGS,
  normalizeTransferSettings,
  type TransferSettings,
} from "../src/types/helpers/TransferSchema";

const on: TransferSettings = { ...DEFAULT_TRANSFER_SETTINGS, enabled: true };

const base = {
  settings: on,
  amount: 100,
  senderId: "1",
  targetId: "2",
  targetIsBot: false,
  sentToday: 0,
};

test("a stored value is repaired: gaps filled, numbers clamped, junk ignored", () => {
  assert.deepEqual(normalizeTransferSettings(null), DEFAULT_TRANSFER_SETTINGS);
  assert.deepEqual(normalizeTransferSettings("nonsense"), DEFAULT_TRANSFER_SETTINGS);
  assert.deepEqual(normalizeTransferSettings([1, 2]), DEFAULT_TRANSFER_SETTINGS);

  const repaired = normalizeTransferSettings({
    enabled: "yes",
    min_amount: -5,
    max_amount: 9e15,
    fee_percent: 90,
    daily_limit: 12.6,
  });
  assert.equal(repaired.enabled, false, "only a real true switches it on");
  assert.equal(repaired.min_amount, 1);
  assert.equal(repaired.max_amount, 1_000_000_000);
  assert.equal(repaired.fee_percent, 50);
  assert.equal(repaired.daily_limit, 13);
});

test("a maximum below the minimum means no limit instead of forbidding everything", () => {
  const settings = normalizeTransferSettings({ enabled: true, min_amount: 100, max_amount: 10 });
  assert.equal(settings.max_amount, 0);
});

test("the fee is rounded down and never above the amount", () => {
  assert.equal(feeFor(100, 0), 0);
  assert.equal(feeFor(100, 5), 5);
  assert.equal(feeFor(99, 5), 4);
  assert.equal(feeFor(1, 50), 0);
  assert.equal(feeFor(1000, 50), 500);
});

test("a plain transfer pays the receiver the amount minus the fee", () => {
  assert.deepEqual(checkTransfer(base), { ok: true, fee: 0, received: 100 });
  assert.deepEqual(checkTransfer({ ...base, settings: { ...on, fee_percent: 10 } }), {
    ok: true,
    fee: 10,
    received: 90,
  });
});

test("it is refused when the feature is off", () => {
  const result = checkTransfer({ ...base, settings: DEFAULT_TRANSFER_SETTINGS });
  assert.deepEqual(result, { ok: false, error: "disabled" });
});

test("members cannot pay themselves or a bot", () => {
  assert.equal((checkTransfer({ ...base, targetId: "1" }) as any).error, "self");
  assert.equal((checkTransfer({ ...base, targetIsBot: true }) as any).error, "bot");
});

test("only whole positive amounts pass", () => {
  for (const amount of [0, -3, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal((checkTransfer({ ...base, amount }) as any).error, "invalid_amount", `${amount}`);
  }
});

test("the minimum and the maximum of one transfer are enforced and reported", () => {
  const settings = { ...on, min_amount: 50, max_amount: 500 };
  assert.deepEqual(checkTransfer({ ...base, settings, amount: 49 }), {
    ok: false,
    error: "too_small",
    limit: 50,
  });
  assert.equal(checkTransfer({ ...base, settings, amount: 50 }).ok, true);
  assert.equal(checkTransfer({ ...base, settings, amount: 500 }).ok, true);
  assert.deepEqual(checkTransfer({ ...base, settings, amount: 501 }), {
    ok: false,
    error: "too_large",
    limit: 500,
  });
});

test("the daily limit counts what was already sent and says what is left", () => {
  const settings = { ...on, daily_limit: 1000 };
  assert.equal(remainingToday(settings, 400), 600);
  assert.equal(remainingToday(settings, 5000), 0);
  assert.equal(remainingToday(on, 123456), null, "0 means no limit");

  assert.equal(checkTransfer({ ...base, settings, amount: 600, sentToday: 400 }).ok, true);
  assert.deepEqual(checkTransfer({ ...base, settings, amount: 601, sentToday: 400 }), {
    ok: false,
    error: "daily_limit",
    limit: 600,
  });
});
