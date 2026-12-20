import type { TransferSettings } from "../../types/helpers/TransferSchema";

/** Why a transfer was refused before any money moved. */
export type TransferError =
  | "disabled"
  | "self"
  | "bot"
  | "invalid_amount"
  | "too_small"
  | "too_large"
  | "daily_limit";

export interface TransferInput {
  settings: TransferSettings;
  amount: number;
  senderId: string;
  targetId: string;
  targetIsBot: boolean;
  /** What the sender has already sent in the last 24 hours. */
  sentToday: number;
}

export type TransferCheck =
  | { ok: true; fee: number; received: number }
  | { ok: false; error: TransferError; limit?: number };

/** The server's share of a transfer, rounded down. */
export function feeFor(amount: number, feePercent: number): number {
  return Math.floor((amount * feePercent) / 100);
}

/** What the sender may still send today, or `null` when there is no daily limit. */
export function remainingToday(settings: TransferSettings, sentToday: number): number | null {
  if (settings.daily_limit <= 0) return null;
  return Math.max(0, settings.daily_limit - sentToday);
}

/**
 * Everything about a transfer that does not need the wallets: the switch, who it goes to, the
 * bounds of one transfer and the daily limit. The sender pays `amount`; the receiver gets
 * `amount - fee`.
 */
export function checkTransfer(input: TransferInput): TransferCheck {
  const { settings, amount, senderId, targetId, targetIsBot, sentToday } = input;

  if (!settings.enabled) return { ok: false, error: "disabled" };
  if (senderId === targetId) return { ok: false, error: "self" };
  if (targetIsBot) return { ok: false, error: "bot" };
  if (!Number.isSafeInteger(amount) || amount <= 0) return { ok: false, error: "invalid_amount" };

  if (amount < settings.min_amount) {
    return { ok: false, error: "too_small", limit: settings.min_amount };
  }
  if (settings.max_amount > 0 && amount > settings.max_amount) {
    return { ok: false, error: "too_large", limit: settings.max_amount };
  }

  const left = remainingToday(settings, sentToday);
  if (left !== null && amount > left) return { ok: false, error: "daily_limit", limit: left };

  const fee = feeFor(amount, settings.fee_percent);
  return { ok: true, fee, received: amount - fee };
}
