import { prisma } from "../../database/prisma";
import type { QuestType } from "../../types/helpers/QuestSchema";
import { dayKey } from "./rules";
import {
  QUEST_GUILD_SELECT,
  addQuestProgress,
  ensureQuestDay,
  questInfoFromRow,
  type QuestGuildInfo,
} from "./service";

/**
 * Counting what members do toward their quests.
 *
 * Messages and reactions arrive all the time, so a call to `trackQuest` costs a map lookup and
 * nothing else: it adds to a buffer that `flushQuestProgress` writes every few seconds, one
 * statement per member and type. Servers with quests on are kept in memory and reloaded every
 * minute, which is also how long a settings change takes to reach the counting.
 */
const RELOAD_MS = 60_000;

/** A member counts at most once in this time for these types, so spamming earns nothing. */
const THROTTLE_MS: Partial<Record<QuestType, number>> = {
  messages: 10_000,
  reactions: 3_000,
};

/** Messages shorter than this do not count. */
export const MIN_MESSAGE_LENGTH = 5;

interface Pending {
  guildId: string;
  userId: string;
  type: QuestType;
  amount: number;
}

let guilds = new Map<string, QuestGuildInfo>();
let loadedAt = 0;
let loading: Promise<void> | null = null;

const pending = new Map<string, Pending>();
const lastCounted = new Map<string, number>();
const readyDay = new Map<string, string>();
let flushing: Promise<void> | null = null;

async function load(): Promise<void> {
  const rows = await prisma.guild.findMany({
    where: { questSettings: { path: ["enabled"], equals: true } },
    select: QUEST_GUILD_SELECT,
  });
  guilds = new Map(rows.map((row) => [row.id, questInfoFromRow(row)]));
  loadedAt = Date.now();
}

/** Reload the servers with quests on; concurrent callers share one query. */
export function reloadQuestGuilds(): Promise<void> {
  if (!loading) {
    loading = load()
      .catch((error) => console.error("[Quests] Failed to load the settings:", error))
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

/** Settings of a server whose quests are on, `null` otherwise. May be up to a minute old. */
export function cachedQuestInfo(guildId: string): QuestGuildInfo | null {
  if (Date.now() - loadedAt > RELOAD_MS) void reloadQuestGuilds();
  return guilds.get(guildId) ?? null;
}

/**
 * Count `amount` of `type` for a member. Does nothing unless the server has quests on and this
 * type among them. Safe to call from any event; never throws and never waits for the database.
 */
export function trackQuest(
  guildId: string | null | undefined,
  userId: string,
  type: QuestType,
  amount = 1,
  now = Date.now(),
): void {
  if (!guildId || amount <= 0) return;

  const info = cachedQuestInfo(guildId);
  if (!info || !info.settings.types.includes(type)) return;

  const throttle = THROTTLE_MS[type];
  if (throttle) {
    const key = `${guildId}:${userId}:${type}`;
    if (now - (lastCounted.get(key) ?? 0) < throttle) return;
    lastCounted.set(key, now);
  }

  const key = `${guildId}:${userId}:${type}`;
  const entry = pending.get(key);
  if (entry) entry.amount += amount;
  else pending.set(key, { guildId, userId, type, amount });
}

async function flushOnce(): Promise<void> {
  const batch = [...pending.values()];
  pending.clear();

  for (const entry of batch) {
    // Progress is whole numbers; the part of a minute left over waits for the next flush.
    const whole = Math.floor(entry.amount + 1e-9);
    const rest = entry.amount - whole;
    if (rest > 1e-9) {
      const key = `${entry.guildId}:${entry.userId}:${entry.type}`;
      const waiting = pending.get(key);
      if (waiting) waiting.amount += rest;
      else pending.set(key, { ...entry, amount: rest });
    }
    if (whole <= 0) continue;

    try {
      const info = guilds.get(entry.guildId);
      if (!info) continue;

      const now = Date.now();
      const today = dayKey(now, info.settings.utc_offset);
      const memberKey = `${entry.guildId}:${entry.userId}`;
      if (readyDay.get(memberKey) !== today) {
        await ensureQuestDay(entry.guildId, entry.userId, info, now);
        readyDay.set(memberKey, today);
      }

      await addQuestProgress(entry.guildId, entry.userId, today, entry.type, whole);
    } catch (error) {
      console.error("[Quests] Failed to save progress:", error);
    }
  }

  // The maps only matter for today; do not let them grow for ever on a big bot.
  if (readyDay.size > 50_000) readyDay.clear();
  if (lastCounted.size > 50_000) lastCounted.clear();
}

/** Write the buffered progress. Calls made while a flush runs wait for it, then run their own. */
export function flushQuestProgress(): Promise<void> {
  const run = (flushing ?? Promise.resolve()).then(flushOnce).finally(() => {
    if (flushing === run) flushing = null;
  });
  flushing = run;
  return run;
}
