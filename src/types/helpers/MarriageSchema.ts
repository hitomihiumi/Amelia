import { asRecord, clampInt, snowflakeOrNull } from "./NormalizeUtil";

/**
 * Settings of the marriages, stored in `Guild.marriageSettings` (`economy.marriage`).
 * See `docs/MARRIAGE.md`.
 */
export interface MarriageSettings {
  enabled: boolean;
  /** Paid by the one who proposes, when the answer is yes. */
  cost: number;
  /** Paid by the one who files for divorce. */
  divorce_cost: number;
  /** Role both spouses get while they are married. */
  role_id: string | null;
  /** Where the weddings and the anniversaries are announced; nowhere when `null`. */
  announce_channel: string | null;
}

export const MARRIAGE_LIMITS = {
  cost: { min: 0, max: 1_000_000_000 },
};

export const DEFAULT_MARRIAGE_SETTINGS: MarriageSettings = {
  enabled: false,
  cost: 0,
  divorce_cost: 0,
  role_id: null,
  announce_channel: null,
};

/** Fills the gaps of a stored value and keeps the numbers in range. */
export function normalizeMarriageSettings(raw: unknown): MarriageSettings {
  const value = asRecord(raw);
  const defaults = DEFAULT_MARRIAGE_SETTINGS;
  const { cost } = MARRIAGE_LIMITS;

  return {
    enabled: value.enabled === true,
    cost: clampInt(value.cost, cost.min, cost.max, defaults.cost),
    divorce_cost: clampInt(value.divorce_cost, cost.min, cost.max, defaults.divorce_cost),
    role_id: snowflakeOrNull(value.role_id),
    announce_channel: snowflakeOrNull(value.announce_channel),
  };
}
