import { asRecord, clampInt } from "./NormalizeUtil";

/**
 * Settings of the transfers between members (`/pay`), stored in `Guild.transferSettings`
 * (`economy.transfers`). See `docs/TRANSFERS.md`.
 */
export interface TransferSettings {
  enabled: boolean;
  /** Smallest amount one transfer may carry. */
  min_amount: number;
  /** Largest amount one transfer may carry; 0 means no limit. */
  max_amount: number;
  /** Share of the amount the server keeps (the money disappears), in percent. */
  fee_percent: number;
  /** How much one member may send in 24 hours; 0 means no limit. */
  daily_limit: number;
}

export const TRANSFER_LIMITS = {
  amount: { min: 1, max: 1_000_000_000 },
  fee_percent: { min: 0, max: 50 },
};

export const DEFAULT_TRANSFER_SETTINGS: TransferSettings = {
  enabled: false,
  min_amount: 1,
  max_amount: 0,
  fee_percent: 0,
  daily_limit: 0,
};

/** Fills the gaps of a stored value and keeps the numbers in range. */
export function normalizeTransferSettings(raw: unknown): TransferSettings {
  const value = asRecord(raw);
  const defaults = DEFAULT_TRANSFER_SETTINGS;
  const { amount, fee_percent } = TRANSFER_LIMITS;

  const min = clampInt(value.min_amount, amount.min, amount.max, defaults.min_amount);
  let max = clampInt(value.max_amount, 0, amount.max, defaults.max_amount);
  // A maximum below the minimum would forbid every transfer: it means "no limit" instead.
  if (max !== 0 && max < min) max = 0;

  return {
    enabled: value.enabled === true,
    min_amount: min,
    max_amount: max,
    fee_percent: clampInt(
      value.fee_percent,
      fee_percent.min,
      fee_percent.max,
      defaults.fee_percent,
    ),
    daily_limit: clampInt(value.daily_limit, 0, amount.max, defaults.daily_limit),
  };
}
