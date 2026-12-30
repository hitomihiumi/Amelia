import type { QuestSettings, QuestType } from "../../types/helpers/QuestSchema";

/** How big a quest of every type may be: a target from `min` to `max` in steps of `step`. */
export const QUEST_TEMPLATES: Record<QuestType, { min: number; max: number; step: number }> = {
  messages: { min: 20, max: 100, step: 10 },
  voice_minutes: { min: 15, max: 90, step: 15 },
  work: { min: 1, max: 3, step: 1 },
  // Any of /timely, /daily, /weekly: servers may have just one of them on, so it is a single claim.
  claim: { min: 1, max: 1, step: 1 },
  pay: { min: 1, max: 2, step: 1 },
  reactions: { min: 5, max: 20, step: 5 },
};

/** What the server has switched on elsewhere; a quest is only drawn when it can be done. */
export interface QuestFeatures {
  /** Voice time is only counted while the level system is on. */
  levels: boolean;
  work: boolean;
  /** At least one of /timely, /daily, /weekly. */
  claim: boolean;
  transfers: boolean;
}

/** The types that may be drawn on a server: switched on in the settings and possible to finish. */
export function availableQuestTypes(settings: QuestSettings, features: QuestFeatures): QuestType[] {
  const possible: Record<QuestType, boolean> = {
    messages: true,
    voice_minutes: features.levels,
    work: features.work,
    claim: features.claim,
    pay: features.transfers,
    reactions: true,
  };
  return settings.types.filter((type) => possible[type]);
}

/** 32-bit hash of a string (xmur3): turns the seed text into a number. */
export function hashSeed(text: string): number {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

/** A small seeded random number generator (mulberry32): the same seed gives the same numbers. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** The calendar day (`YYYY-MM-DD`) it is now on a server whose clock is `offsetHours` from UTC. */
export function dayKey(nowMs: number, offsetHours: number): string {
  return new Date(nowMs + offsetHours * HOUR_MS).toISOString().slice(0, 10);
}

/** When the current day ends (the next quests appear), as a timestamp in milliseconds. */
export function nextResetMs(nowMs: number, offsetHours: number): number {
  const local = nowMs + offsetHours * HOUR_MS;
  return (Math.floor(local / DAY_MS) + 1) * DAY_MS - offsetHours * HOUR_MS;
}

/** What a quest pays: the server's base reward, scaled from 60 % (smallest) to 140 % (biggest). */
export function rewardFor(type: QuestType, target: number, base: number): number {
  const { min, max } = QUEST_TEMPLATES[type];
  const ratio = max === min ? 0.5 : (target - min) / (max - min);
  const raw = base * (0.6 + 0.8 * ratio);
  return Math.max(1, base >= 20 ? Math.round(raw / 5) * 5 : Math.round(raw));
}

export interface DrawnQuest {
  slot: number;
  type: QuestType;
  target: number;
  reward: number;
}

/**
 * The quests of one member for one day. The same seed (`guild:member:day`) always gives the same
 * quests, so nothing has to be generated ahead of time and drawing twice does no harm.
 * Types never repeat inside a day.
 */
export function drawQuests(
  seed: string,
  types: QuestType[],
  settings: QuestSettings,
): DrawnQuest[] {
  const random = seededRandom(hashSeed(seed));
  const pool = [...types];

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  return pool.slice(0, settings.per_day).map((type, slot) => {
    const { min, max, step } = QUEST_TEMPLATES[type];
    const target = min + step * Math.floor(random() * ((max - min) / step + 1));
    return { slot, type, target, reward: rewardFor(type, target, settings.reward) };
  });
}

/** `▰▰▰▱▱▱▱▱▱▱` for 3 of 10. */
export function progressBar(progress: number, target: number, length = 10): string {
  const filled = target <= 0 ? length : Math.min(length, Math.floor((progress / target) * length));
  return "▰".repeat(filled) + "▱".repeat(length - filled);
}

/** The day before `day` (`YYYY-MM-DD`). */
export function previousDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
}

/**
 * How many days in a row, ending the day before `today`, a member finished the whole day.
 * `finished` may list the days in any order; days at or after `today` and repeats are ignored.
 */
export function streakBefore(finished: Iterable<string>, today: string): number {
  const days = new Set(finished);
  let streak = 0;
  for (let day = previousDay(today); days.has(day); day = previousDay(day)) streak++;
  return streak;
}

/** What the streak adds to the bonus of the day: `percent` of it for each earlier day, up to `maxDays` days. */
export function streakBonusFor(
  bonus: number,
  streak: number,
  settings: Pick<QuestSettings, "streak_percent" | "streak_max_days">,
): number {
  const days = Math.min(Math.max(0, streak), settings.streak_max_days);
  return Math.floor((bonus * days * settings.streak_percent) / 100);
}
