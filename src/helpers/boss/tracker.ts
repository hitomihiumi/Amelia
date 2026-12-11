import { type Message } from "discord.js";
import { prisma } from "../../database/prisma";
import { normalizeBossSettings, type BossSettings } from "../../types/helpers/BossSchema";
import { itemDef } from "../rpg/catalog";
import { characterStats, type CharacterStats } from "../rpg/rules";
import { recordActive } from "./activity";
import { applyDamage } from "./service";
import { contributionCap, duplicateKey, hitDamage, messageAllowed } from "./rules";

/**
 * Turning messages into damage.
 *
 * `trackBossMessage` is called for every message and costs a map lookup unless the server has a
 * boss fight on. A hit only adds to a buffer; `flushBossDamage` writes it every few seconds, one
 * statement per fighter (`applyDamage`, which cuts it to the HP and the cap). A restart loses a few
 * seconds of damage and nothing else.
 */
const RELOAD_MS = 30_000;
const PROFILE_MS = 60_000;
const FEED_SIZE = 20;

export interface CachedFight {
  id: string;
  maxHp: number;
  endsAt: number;
  channelId: string | null;
}

interface GuildState {
  settings: BossSettings;
  fight: CachedFight | null;
}

export interface FeedEntry {
  userId: string;
  damage: number;
  crit: boolean;
}

let guilds = new Map<string, GuildState>();
let loadedAt = 0;
let loading: Promise<void> | null = null;

async function load(): Promise<void> {
  const rows = await prisma.guild.findMany({
    where: {
      AND: [
        { bossSettings: { path: ["enabled"], equals: true } },
        { rpgSettings: { path: ["enabled"], equals: true } },
      ],
    },
    select: { id: true, bossSettings: true },
  });
  const fights = await prisma.bossFight.findMany({
    where: { status: "active", guildId: { in: rows.map((row) => row.id) } },
    select: { id: true, guildId: true, maxHp: true, endsAt: true, channelId: true },
  });
  guilds = new Map(
    rows.map((row) => {
      const fight = fights.find((candidate) => candidate.guildId === row.id);
      return [
        row.id,
        {
          settings: normalizeBossSettings(row.bossSettings),
          fight: fight
            ? {
                id: fight.id,
                maxHp: fight.maxHp,
                endsAt: fight.endsAt.getTime(),
                channelId: fight.channelId,
              }
            : null,
        },
      ];
    }),
  );
  loadedAt = Date.now();
}

/** Reload the servers that have a boss on; concurrent callers share one query. */
export function reloadBossGuilds(): Promise<void> {
  if (!loading) {
    loading = load()
      .catch((error) => console.error("[Boss] Failed to load the settings:", error))
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

/** State of a server whose boss is on, `null` otherwise. May be up to half a minute old. */
export function cachedBoss(guildId: string): GuildState | null {
  if (Date.now() - loadedAt > RELOAD_MS) void reloadBossGuilds();
  return guilds.get(guildId) ?? null;
}

/** Tell the counting a fight started or ended, without waiting for the next reload. */
export function setCachedFight(
  guildId: string,
  fight: CachedFight | null,
  settings?: BossSettings,
): void {
  const state = guilds.get(guildId);
  if (state) {
    state.fight = fight;
    if (settings) state.settings = settings;
  } else if (settings) {
    guilds.set(guildId, { settings, fight });
  }
}

// ---- The profile of a fighter ----

interface Profile {
  level: number;
  stats: CharacterStats;
  at: number;
}

const profiles = new Map<string, Profile>();

async function profileOf(guildId: string, userId: string): Promise<Profile> {
  const key = `${guildId}:${userId}`;
  const cached = profiles.get(key);
  if (cached && Date.now() - cached.at < PROFILE_MS) return cached;

  const [character, items] = await Promise.all([
    prisma.rpgCharacter.findUnique({ where: { guildId_userId: { guildId, userId } } }),
    prisma.rpgItem.findMany({ where: { guildId, userId, equippedSlot: { not: null } } }),
  ]);
  const gear = items.flatMap((item) => {
    const def = itemDef(item.key);
    return def ? [{ ...def, upgrade: item.upgrade }] : [];
  });
  const profile = { level: character?.level ?? 1, stats: characterStats(gear), at: Date.now() };
  if (profiles.size > 20_000) profiles.clear();
  profiles.set(key, profile);
  return profile;
}

// ---- Counting ----

interface Pending {
  fightId: string;
  guildId: string;
  userId: string;
  damage: number;
  hits: number;
}

const pending = new Map<string, Pending>();
/** What the database knows of each fighter, to stop buffering past the cap. */
const known = new Map<string, number>();
const lastHit = new Map<string, { at: number; text: string }>();
const feeds = new Map<string, FeedEntry[]>();
const dirty = new Set<string>();
let flushing: Promise<unknown> | null = null;

/** The channel a message counts for: a thread counts as its parent. */
function channelOf(message: Message): string {
  const channel = message.channel;
  return channel.isThread() && channel.parentId ? channel.parentId : message.channelId;
}

/**
 * Count a message toward the boss of its server. Does nothing unless a fight is on; never throws
 * and never waits for the database.
 */
export function trackBossMessage(message: Message, now = Date.now()): void {
  try {
    const guildId = message.guildId;
    if (!guildId || message.author.bot || !message.member) return;
    const state = cachedBoss(guildId);
    if (!state) return;

    const { settings } = state;
    if (
      !messageAllowed(
        settings,
        channelOf(message),
        message.member.roles.cache.keys(),
        message.content,
      )
    )
      return;

    // Counted for the scaling of the next boss even when no fight is on.
    recordActive(guildId, message.author.id, now);

    const fight = state.fight;
    if (!fight || fight.endsAt <= now) return;

    const memberKey = `${guildId}:${message.author.id}`;
    const text = duplicateKey(message.content);
    const before = lastHit.get(memberKey);
    if (before && now - before.at < settings.cooldown_s * 1000) return;
    if (before && before.text === text) return;
    lastHit.set(memberKey, { at: now, text });
    if (lastHit.size > 50_000) lastHit.clear();

    void hit(fight, settings, guildId, message.author.id).catch((error) =>
      console.error("[Boss] Failed to count a hit:", error),
    );
  } catch (error) {
    console.error("[Boss] Failed to track a message:", error);
  }
}

async function hit(
  fight: CachedFight,
  settings: BossSettings,
  guildId: string,
  userId: string,
): Promise<void> {
  const profile = await profileOf(guildId, userId);
  const { damage, crit } = hitDamage(profile.level, profile.stats);

  const key = `${fight.id}:${userId}`;
  const cap = contributionCap(fight.maxHp, settings);
  const entry = pending.get(key);
  if ((known.get(key) ?? 0) + (entry?.damage ?? 0) >= cap) return;

  if (entry) {
    entry.damage += damage;
    entry.hits += 1;
  } else {
    pending.set(key, { fightId: fight.id, guildId, userId, damage, hits: 1 });
  }

  const feed = feeds.get(guildId) ?? [];
  feed.push({ userId, damage, crit });
  if (feed.length > FEED_SIZE) feed.shift();
  feeds.set(guildId, feed);
  dirty.add(guildId);
}

/** The latest hits of a server, oldest first. */
export function recentFeed(guildId: string, size: number): FeedEntry[] {
  return (feeds.get(guildId) ?? []).slice(-size);
}

export function clearFeed(guildId: string): void {
  feeds.delete(guildId);
  dirty.delete(guildId);
}

/** The servers whose boss took damage since the last call. */
export function takeDirty(): string[] {
  const list = [...dirty];
  dirty.clear();
  return list;
}

export function markDirty(guildId: string): void {
  dirty.add(guildId);
}

export interface FinishedFight {
  fightId: string;
  guildId: string;
}

async function flushOnce(): Promise<FinishedFight[]> {
  const batch = [...pending.values()];
  pending.clear();
  const finished: FinishedFight[] = [];
  const done = new Set<string>();

  for (const entry of batch) {
    if (done.has(entry.fightId)) continue;
    const state = guilds.get(entry.guildId);
    try {
      const cap = state?.fight
        ? contributionCap(state.fight.maxHp, state.settings)
        : Number.MAX_SAFE_INTEGER;
      const result = await applyDamage({
        fightId: entry.fightId,
        userId: entry.userId,
        damage: entry.damage,
        hits: entry.hits,
        cap,
      });
      if (!result) {
        done.add(entry.fightId);
        continue;
      }
      known.set(`${entry.fightId}:${entry.userId}`, result.userTotal);
      if (known.size > 100_000) known.clear();
      if (result.finished) {
        finished.push({ fightId: entry.fightId, guildId: entry.guildId });
        done.add(entry.fightId);
        if (state) state.fight = null;
      }
    } catch (error) {
      console.error("[Boss] Failed to save damage:", error);
    }
  }
  return finished;
}

/** Write the buffered damage. Returns the fights this brought down. Calls made during a flush wait for it. */
export function flushBossDamage(): Promise<FinishedFight[]> {
  const run = (flushing ?? Promise.resolve()).then(flushOnce);
  const tracked = run.finally(() => {
    if (flushing === tracked) flushing = null;
  });
  flushing = tracked;
  return run;
}
