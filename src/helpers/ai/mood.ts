import { RedisService } from "../../database/redis";
import {
  EPISODE_RESET_SECONDS,
  levelOf,
  OFFENCES_BEFORE_IGNORE,
  type MoodEvent,
  type MoodLevel,
  type MoodState,
  stepMood,
} from "./moodRules";

export * from "./moodRules";

/**
 * How Amelia feels about a member of one server.
 *
 * The model decides whether a member was rude and whether they made up for it, and says so with
 * the markers `[[offended]]` and `[[forgive]]` at the end of an answer. Everything else is the
 * bot's: the steps, how long each lasts, and that nothing lasts forever.
 *
 *  normal  →  hurt  (answers shortly and coldly, waits for an apology; passes by itself)
 *  hurt    →  ignoring  (the third rude message in a row; no answers at all for a while)
 *  ignoring →  hurt  (when the time is up; a new offence sends her back at once)
 *
 * An apology takes her from hurt back to normal. A member who keeps coming back to ignoring on
 * the same server is ignored for longer each time.
 */

// ── Storage ─────────────────────────────────────────────────────────────────────

const PREFIX = "ai:mood";

const stateKey = (guildId: string, userId: string) => `${PREFIX}:${guildId}:${userId}`;
const episodesKey = (guildId: string, userId: string) => `${PREFIX}:episodes:${guildId}:${userId}`;

function redis() {
  return RedisService.getClient();
}

export async function loadMood(guildId: string, userId: string): Promise<MoodState | null> {
  const raw = await redis().get(stateKey(guildId, userId));
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<MoodState>;
    return {
      offences: Number(value.offences) || 0,
      hurtUntil: Number(value.hurtUntil) || 0,
      ignoreUntil: Number(value.ignoreUntil) || 0,
    };
  } catch {
    return null;
  }
}

async function saveMood(guildId: string, userId: string, state: MoodState | null): Promise<void> {
  const key = stateKey(guildId, userId);
  if (!state) {
    await redis().del(key);
    return;
  }
  const until = Math.max(state.hurtUntil, state.ignoreUntil);
  const ttl = Math.ceil((until - Date.now()) / 1000);
  if (ttl <= 0) {
    await redis().del(key);
    return;
  }
  await redis().set(key, JSON.stringify(state), "EX", ttl + 60);
}

export interface MoodStatus {
  level: MoodLevel;
  /** When the current step ends: the end of ignoring, or of being hurt. Null when she is at ease. */
  until: number | null;
  offences: number;
}

export async function getMood(guildId: string, userId: string): Promise<MoodStatus> {
  const state = await loadMood(guildId, userId);
  const level = levelOf(state);
  return {
    level,
    until: !state
      ? null
      : level === "ignoring"
        ? state.ignoreUntil
        : level === "hurt"
          ? state.hurtUntil
          : null,
    offences: level === "normal" ? 0 : (state?.offences ?? 0),
  };
}

/** Count one more ignoring of the member on the server; the count starts over after a quiet week. */
async function nextEpisode(guildId: string, userId: string): Promise<number> {
  const key = episodesKey(guildId, userId);
  const count = await redis().incr(key);
  await redis().expire(key, EPISODE_RESET_SECONDS);
  return count;
}

export interface MoodChange {
  event: MoodEvent;
  level: MoodLevel;
}

/**
 * Apply what the model reported about the member. The ignoring step is counted here, so a member
 * who is back to ignoring for the third time on a server is ignored for a day.
 */
export async function applyMood(
  guildId: string,
  userId: string,
  markers: { offended: boolean; forgive: boolean },
): Promise<MoodChange> {
  if (!markers.offended && !markers.forgive) {
    return { event: "none", level: levelOf(await loadMood(guildId, userId)) };
  }

  const now = Date.now();
  const state = await loadMood(guildId, userId);

  // Count the episode only when this offence is the one that tips her over.
  const tips =
    markers.offended &&
    levelOf(state, now) === "hurt" &&
    (state?.offences ?? 0) + 1 >= OFFENCES_BEFORE_IGNORE;
  const episode = tips ? await nextEpisode(guildId, userId) : 1;

  const next = stepMood(state, markers, now, episode);
  await saveMood(guildId, userId, next.state);
  return { event: next.event, level: levelOf(next.state, now) };
}

/** Take the offence away on one server. The history of the member is not touched. */
export async function clearMood(guildId: string, userId: string): Promise<void> {
  await redis().del(stateKey(guildId, userId));
}
