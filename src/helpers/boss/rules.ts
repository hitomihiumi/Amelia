import { RARITIES, SLOTS, VARIANTS, type Rarity } from "../rpg/catalog";
import { baseHitDamage, type CharacterStats, RPG } from "../rpg/rules";
import {
  type BossSettings,
  type BossTier,
  BOSS_LIMITS,
  BUILTIN_BOSSES,
} from "../../types/helpers/BossSchema";

/**
 * The numbers of the raid boss, in one place so the balance can change without touching the logic.
 * `hp` and `pool` are for a server of 20 active members; `shardsPool` is what a member who did
 * all the damage would get on top of the 3 everybody gets.
 */
export const BOSS = {
  tiers: {
    light: { hp: 5_000, pool: 2_000, xp: 100, shardsPool: 20, rarity: [70, 25, 5, 0] },
    medium: { hp: 12_000, pool: 5_000, xp: 250, shardsPool: 40, rarity: [50, 35, 13, 2] },
    heavy: { hp: 30_000, pool: 12_000, xp: 600, shardsPool: 80, rarity: [30, 40, 22, 8] },
  } satisfies Record<
    BossTier,
    { hp: number; pool: number; xp: number; shardsPool: number; rarity: number[] }
  >,
  /** HP is scaled by (active members / this), kept between the two limits below. */
  referenceActive: 20,
  minScale: 0.5,
  maxScale: 5,
  /** Used when nobody was counted (the counter lives in Redis and may be gone). */
  defaultActive: 20,
  /** One member never gets more than this share of the coins. */
  coinCapPercent: 30,
  /** Split of the "top 3" share between the first, second and third place. */
  top3Weights: [10, 3, 2],
  shardsBase: 3,
  escapeShardsFactor: 0.5,
  xpBase: 0.25,
  xpFromShare: 0.75,
  /** Damage share at which the experience reaches its full value (×10 of the share). */
  xpShareFactor: 10,
  winXpFactor: 1.5,
  escapeXpFactor: 0.5,
  itemBaseChance: 0.2,
  itemShareFactor: 5,
  itemWinFactor: 1.5,
  itemMaxChance: 0.95,
  coreBaseChance: 0.2,
  coreMaxChance: 0.9,
  /** How many hits the message of the boss lists. */
  feedSize: 4,
  topSize: 5,
  /** Days a counter of active members lives. */
  activeWindowDays: 7,
};

export type BossOutcome = "won" | "escaped";

/** The HP a boss of this base HP has on a server with this many active members. */
export function scaledHp(baseHp: number, active: number): number {
  const scale = Math.min(
    BOSS.maxScale,
    Math.max(
      BOSS.minScale,
      (Number.isFinite(active) ? active : BOSS.defaultActive) / BOSS.referenceActive,
    ),
  );
  return Math.max(1, Math.round(baseHp * scale));
}

/** The text of a message as far as it counts: no links, mentions or custom emoji, no extra spaces. */
export function messageText(content: string): string {
  return content
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/<a?:\w+:\d+>/g, " ")
    .replace(/<(?:@[!&]?|#)\d+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Length of a message for the minimum: letters and the like, spaces not counted. */
export function messageLength(content: string): number {
  return [...messageText(content).replace(/\s/g, "")].length;
}

/** What two messages must differ in not to be the same one. */
export function duplicateKey(content: string): string {
  return messageText(content).toLowerCase();
}

export interface Hit {
  damage: number;
  crit: boolean;
}

/** The damage of one message: `10 + attack + level`, a critical hit does more. Length does not matter. */
export function hitDamage(
  level: number,
  stats: CharacterStats,
  roll: () => number = Math.random,
): Hit {
  const base = baseHitDamage(level, stats.attack);
  const crit = roll() * 100 < stats.critChance;
  return { damage: crit ? Math.floor(base * stats.critMultiplier) : base, crit };
}

/** The most one member may take off a boss. */
export function contributionCap(
  maxHp: number,
  settings: Pick<BossSettings, "contribution_cap_percent">,
): number {
  return Math.max(1, Math.floor((maxHp * settings.contribution_cap_percent) / 100));
}

/** The least damage that makes a member count as a participant (at least 1). */
export function participationThreshold(
  maxHp: number,
  settings: Pick<BossSettings, "participation_permille">,
): number {
  return Math.max(1, Math.ceil((maxHp * settings.participation_permille) / 1000));
}

export interface Fighter {
  userId: string;
  damage: number;
}

/** Fighters from the most damage down; equal damage is ordered by id so the order never flips. */
export function ranked<T extends Fighter>(fighters: T[]): T[] {
  return [...fighters].sort((a, b) => b.damage - a.damage || (a.userId < b.userId ? -1 : 1));
}

export interface CoinPlan {
  /** Coins by member, participants only. */
  coins: Map<string, number>;
  /** The members who count as participants, strongest first. */
  eligible: Fighter[];
  paid: number;
}

/**
 * How the pool is shared. Won: proportional share, a bonus for the top three, one for the last hit
 * and an equal part for every participant. Fled: `escape_percent` of the pool, proportional only.
 * Nobody gets more than 30 % of the pool; what that cuts off (and what rounding leaves) stays unpaid.
 */
export function planCoins(input: {
  outcome: BossOutcome;
  pool: number;
  maxHp: number;
  fighters: Fighter[];
  lastHitUserId: string | null;
  settings: BossSettings;
}): CoinPlan {
  const { outcome, pool, maxHp, settings } = input;
  const fighters = input.fighters.filter((fighter) => fighter.damage > 0);
  const total = fighters.reduce((sum, fighter) => sum + fighter.damage, 0);
  const threshold = participationThreshold(maxHp, settings);
  const eligible = ranked(fighters.filter((fighter) => fighter.damage >= threshold));
  const coins = new Map<string, number>(eligible.map((fighter) => [fighter.userId, 0]));
  if (eligible.length === 0 || total === 0 || pool <= 0) return { coins, eligible, paid: 0 };

  const add = (userId: string, amount: number) => {
    if (coins.has(userId) && amount > 0) coins.set(userId, (coins.get(userId) ?? 0) + amount);
  };

  if (outcome === "won") {
    const proportional = (pool * settings.share_proportional) / 100;
    for (const fighter of eligible)
      add(fighter.userId, Math.floor((proportional * fighter.damage) / total));

    const weightSum = BOSS.top3Weights.reduce((a, b) => a + b, 0);
    eligible.slice(0, 3).forEach((fighter, place) => {
      const budget = (pool * settings.share_top3) / 100;
      add(fighter.userId, Math.floor((budget * BOSS.top3Weights[place]) / weightSum));
    });

    if (input.lastHitUserId)
      add(input.lastHitUserId, Math.floor((pool * settings.share_last_hit) / 100));

    const equal = Math.floor((pool * settings.share_equal) / 100 / eligible.length);
    for (const fighter of eligible) add(fighter.userId, equal);
  } else {
    const budget = (pool * settings.escape_percent) / 100;
    for (const fighter of eligible)
      add(fighter.userId, Math.floor((budget * fighter.damage) / total));
  }

  const cap = Math.floor((pool * BOSS.coinCapPercent) / 100);
  let paid = 0;
  for (const [userId, amount] of coins) {
    const capped = Math.min(amount, cap);
    coins.set(userId, capped);
    paid += capped;
  }
  return { coins, eligible, paid };
}

export interface MaterialsAndXp {
  shards: number;
  cores: number;
  xp: number;
  itemRarity: Rarity | null;
}

/**
 * What a participant gets besides coins. `share` is their part of the damage (0..1) and `luck` the
 * luck of their ring in percent. A fled boss gives half the shards and experience, no cores, no items.
 */
export function planLoot(input: {
  outcome: BossOutcome;
  tier: BossTier;
  share: number;
  luck: number;
  roll?: () => number;
}): MaterialsAndXp {
  const roll = input.roll ?? Math.random;
  const tier = BOSS.tiers[input.tier];
  const won = input.outcome === "won";
  const share = Math.min(1, Math.max(0, input.share));

  let shards = BOSS.shardsBase + Math.round(share * tier.shardsPool);
  if (!won) shards = Math.floor(shards * BOSS.escapeShardsFactor);

  let cores = 0;
  if (won && input.tier === "heavy") {
    const chance = Math.min(BOSS.coreMaxChance, BOSS.coreBaseChance + share);
    if (roll() < chance) cores = 1;
  }

  let itemRarity: Rarity | null = null;
  if (won) {
    const chance = Math.min(
      BOSS.itemMaxChance,
      BOSS.itemBaseChance *
        (1 + Math.max(0, input.luck) / 100) *
        (0.5 + share * BOSS.itemShareFactor) *
        BOSS.itemWinFactor,
    );
    if (roll() < chance) itemRarity = pickRarity(tier.rarity, roll());
  }

  const xpShare = BOSS.xpBase + BOSS.xpFromShare * Math.min(1, share * BOSS.xpShareFactor);
  const xp = Math.round(tier.xp * xpShare * (won ? BOSS.winXpFactor : BOSS.escapeXpFactor));

  return { shards, cores, xp, itemRarity };
}

/** A rarity by the weights of a tier; `point` is a number in [0, 1). */
export function pickRarity(weights: number[], point: number): Rarity {
  const sum = weights.reduce((a, b) => a + b, 0);
  let left = point * sum;
  for (let i = 0; i < RARITIES.length; i++) {
    left -= weights[i] ?? 0;
    if (left < 0 && (weights[i] ?? 0) > 0) return RARITIES[i];
  }
  // Only reached by rounding at the very end: the rarest that has a weight.
  for (let i = RARITIES.length - 1; i >= 0; i--) if ((weights[i] ?? 0) > 0) return RARITIES[i];
  return RARITIES[0];
}

/** A piece of gear of this rarity, its slot and name drawn at random. */
export function pickItemKey(rarity: Rarity, roll: () => number = Math.random): string {
  const slot = SLOTS[Math.min(SLOTS.length - 1, Math.floor(roll() * SLOTS.length))];
  const variant = Math.min(VARIANTS, Math.floor(roll() * VARIANTS) + 1);
  return `${slot}_${rarity}_${variant}`;
}

/** The coins an item turns into when the inventory has no room: what the armory would pay for it. */
export function itemFallbackCoins(rarity: Rarity): number {
  return Math.floor(RPG.basePrice[rarity] * RPG.sellShare);
}

/** `█████░░░░░` with `width` cells. */
export function hpBar(hp: number, maxHp: number, width = 12): string {
  const ratio = maxHp > 0 ? Math.min(1, Math.max(0, hp / maxHp)) : 0;
  // A boss that is alive shows at least one cell, a dead one none.
  const filled = hp > 0 ? Math.max(1, Math.round(ratio * width)) : 0;
  return "█".repeat(filled) + "░".repeat(width - filled);
}

/** The slot (`YYYY-MM-DDTHH` in the time of the server) a schedule fires in at `now`, or null when it does not. */
export function scheduleSlot(
  now: number,
  settings: Pick<BossSettings, "schedule_days" | "schedule_hour" | "utc_offset">,
): string | null {
  if (settings.schedule_days.length === 0) return null;
  const local = new Date(now + settings.utc_offset * 3_600_000);
  if (!settings.schedule_days.includes(local.getUTCDay())) return null;
  if (local.getUTCHours() !== settings.schedule_hour) return null;
  return local.toISOString().slice(0, 13);
}

/** How many custom bosses a server may have. */
export function customBossLimit(premium: boolean): number {
  return premium ? BOSS_LIMITS.customBosses.premium : BOSS_LIMITS.customBosses.free;
}

export function builtinTier(key: string): BossTier | null {
  return BUILTIN_BOSSES.find((boss) => boss.key === key)?.tier ?? null;
}

/** Whether a message may hurt the boss, apart from the cooldown and the duplicate check. */
export function messageAllowed(
  settings: BossSettings,
  channelId: string,
  roleIds: Iterable<string>,
  content: string,
): boolean {
  if (settings.channels_blacklist.includes(channelId)) return false;
  if (settings.channels_whitelist.length > 0 && !settings.channels_whitelist.includes(channelId))
    return false;
  for (const roleId of roleIds) if (settings.roles_blacklist.includes(roleId)) return false;
  return messageLength(content) >= settings.min_length;
}
