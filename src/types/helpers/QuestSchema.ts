import { asRecord, clampInt } from "./NormalizeUtil";

/** What a quest asks for. Every type has a hook somewhere in the bot (`helpers/quests/tracker.ts`). */
export const QUEST_TYPES = [
  "messages",
  "voice_minutes",
  "work",
  "claim",
  "pay",
  "reactions",
] as const;

export type QuestType = (typeof QUEST_TYPES)[number];

export function isQuestType(value: unknown): value is QuestType {
  return typeof value === "string" && (QUEST_TYPES as readonly string[]).includes(value);
}

/**
 * Settings of the daily quests, stored in `Guild.questSettings` (`economy.quests`).
 * See `docs/QUESTS.md`.
 */
export interface QuestSettings {
  enabled: boolean;
  /** How many quests a member gets every day. */
  per_day: number;
  /** What a quest of average difficulty pays (easier ones pay less, harder ones more). */
  reward: number;
  /** What finishing every quest of the day pays on top. */
  bonus: number;
  /** Hours added to UTC to find where a day starts and ends on this server. */
  utc_offset: number;
  /** The kinds of quests that may be drawn. */
  types: QuestType[];
  /** Extra bonus, in percent, for every earlier day in a row on which the whole day was finished. 0 = no streaks. */
  streak_percent: number;
  /** How many earlier days count towards the streak bonus. */
  streak_max_days: number;
}

export const QUEST_LIMITS = {
  per_day: { min: 1, max: 5 },
  reward: { min: 1, max: 1_000_000 },
  bonus: { min: 0, max: 10_000_000 },
  utc_offset: { min: -12, max: 14 },
  streak_percent: { min: 0, max: 100 },
  streak_max_days: { min: 1, max: 30 },
};

export const DEFAULT_QUEST_SETTINGS: QuestSettings = {
  enabled: false,
  per_day: 3,
  reward: 200,
  bonus: 500,
  utc_offset: 0,
  types: [...QUEST_TYPES],
  streak_percent: 10,
  streak_max_days: 7,
};

/** Fills the gaps of a stored value and keeps the numbers in range. */
export function normalizeQuestSettings(raw: unknown): QuestSettings {
  const value = asRecord(raw);
  const defaults = DEFAULT_QUEST_SETTINGS;
  const limits = QUEST_LIMITS;

  // An empty list would leave nothing to draw: it falls back to every type.
  const types = Array.isArray(value.types)
    ? QUEST_TYPES.filter((type) => (value.types as unknown[]).includes(type))
    : [];

  return {
    enabled: value.enabled === true,
    per_day: clampInt(value.per_day, limits.per_day.min, limits.per_day.max, defaults.per_day),
    reward: clampInt(value.reward, limits.reward.min, limits.reward.max, defaults.reward),
    bonus: clampInt(value.bonus, limits.bonus.min, limits.bonus.max, defaults.bonus),
    utc_offset: clampInt(
      value.utc_offset,
      limits.utc_offset.min,
      limits.utc_offset.max,
      defaults.utc_offset,
    ),
    types: types.length > 0 ? types : [...QUEST_TYPES],
    streak_percent: clampInt(
      value.streak_percent,
      limits.streak_percent.min,
      limits.streak_percent.max,
      defaults.streak_percent,
    ),
    streak_max_days: clampInt(
      value.streak_max_days,
      limits.streak_max_days.min,
      limits.streak_max_days.max,
      defaults.streak_max_days,
    ),
  };
}
