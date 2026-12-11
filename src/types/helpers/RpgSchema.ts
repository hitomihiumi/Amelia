import { asRecord, clampInt } from "./NormalizeUtil";

/**
 * Settings of the RPG, stored in `Guild.rpgSettings`. See `docs/RPG.md`.
 */
export interface RpgSettings {
  enabled: boolean;
  /** The highest level a character can reach on a server that has the level system switched off. */
  fallback_cap: number;
  /** What a piece of starter gear costs in the armory. */
  starter_price: number;
}

export const RPG_LIMITS = {
  fallback_cap: { min: 5, max: 200 },
  starter_price: { min: 1, max: 1_000_000 },
};

export const DEFAULT_RPG_SETTINGS: RpgSettings = {
  enabled: false,
  fallback_cap: 20,
  starter_price: 300,
};

/** Fills the gaps of a stored value and keeps the numbers in range. */
export function normalizeRpgSettings(raw: unknown): RpgSettings {
  const value = asRecord(raw);
  const defaults = DEFAULT_RPG_SETTINGS;
  const limits = RPG_LIMITS;

  return {
    enabled: value.enabled === true,
    fallback_cap: clampInt(
      value.fallback_cap,
      limits.fallback_cap.min,
      limits.fallback_cap.max,
      defaults.fallback_cap,
    ),
    starter_price: clampInt(
      value.starter_price,
      limits.starter_price.min,
      limits.starter_price.max,
      defaults.starter_price,
    ),
  };
}
