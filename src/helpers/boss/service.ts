import type { BossDef, BossFight } from "@prisma/client";
import { prisma } from "../../database/prisma";
import {
  type BossSettings,
  type BossTier,
  BUILTIN_BOSSES,
  isBossTier,
  normalizeBossSettings,
} from "../../types/helpers/BossSchema";
import { type MaterialKey } from "../rpg/catalog";
import { characterStats } from "../rpg/rules";
import { grantItem, grantMaterial, grantXpIn, lockMember } from "../rpg/service";
import { creditWallet } from "../wallet";
import {
  BOSS,
  type BossOutcome,
  builtinTier,
  contributionCap,
  itemFallbackCoins,
  pickItemKey,
  planCoins,
  planLoot,
  ranked,
  scaledHp,
} from "./rules";
import { itemDef } from "../rpg/catalog";

export async function readBossSettings(guildId: string): Promise<BossSettings> {
  const row = await prisma.guild.findUnique({
    where: { id: guildId },
    select: { bossSettings: true },
  });
  return normalizeBossSettings(row?.bossSettings);
}

export async function writeBossSettings(guildId: string, settings: BossSettings): Promise<void> {
  await prisma.guild.upsert({
    where: { id: guildId },
    update: { bossSettings: settings as any },
    create: { id: guildId, bossSettings: settings as any },
  });
}

// ---- Choosing and starting a boss ----

export interface BossChoice {
  /** A built-in key or `def:<id>`. */
  key: string;
  tier: BossTier;
  baseHp: number;
  pool: number;
  /** The name of a custom boss; built-in ones are named by the locales. */
  customName: string | null;
  defId: string | null;
}

export function builtinChoice(key: string): BossChoice | null {
  const tier = builtinTier(key);
  if (!tier) return null;
  return {
    key,
    tier,
    baseHp: BOSS.tiers[tier].hp,
    pool: BOSS.tiers[tier].pool,
    customName: null,
    defId: null,
  };
}

export function defChoice(
  def: Pick<BossDef, "id" | "name" | "tier" | "baseHp" | "pool">,
): BossChoice | null {
  if (!isBossTier(def.tier)) return null;
  return {
    key: `def:${def.id}`,
    tier: def.tier,
    baseHp: def.baseHp,
    pool: def.pool,
    customName: def.name,
    defId: def.id,
  };
}

/**
 * The boss to send: the one asked for (a built-in key, or the name of a custom boss), otherwise one
 * of the enabled ones at random. `null` when there is none to pick from.
 */
export async function chooseBoss(
  guildId: string,
  settings: BossSettings,
  wanted?: { builtin?: string | null; custom?: string | null },
  roll: () => number = Math.random,
): Promise<BossChoice | null> {
  if (wanted?.builtin) return builtinChoice(wanted.builtin);

  const defs = await prisma.bossDef.findMany({ where: { guildId }, orderBy: { createdAt: "asc" } });
  if (wanted?.custom) {
    const needle = wanted.custom.trim().toLowerCase();
    const found = defs.find((def) => def.name.toLowerCase() === needle);
    return found ? defChoice(found) : null;
  }

  const pool: BossChoice[] = [
    ...settings.builtin.map((key) => builtinChoice(key)),
    ...defs.filter((def) => def.enabled).map((def) => defChoice(def)),
  ].filter((choice): choice is BossChoice => choice !== null);
  if (pool.length === 0) return null;
  return pool[Math.min(pool.length - 1, Math.floor(roll() * pool.length))];
}

export type SpawnResult = { ok: true; fight: BossFight } | { ok: false; error: "active" };

/** Start a fight. The partial unique index lets only one run per server, however many ask at once. */
export async function createFight(input: {
  guildId: string;
  choice: BossChoice;
  name: string;
  active: number;
  durationHours: number;
  channelId: string | null;
  now?: number;
}): Promise<SpawnResult> {
  const maxHp = scaledHp(input.choice.baseHp, input.active);
  const now = input.now ?? Date.now();
  try {
    const fight = await prisma.bossFight.create({
      data: {
        guildId: input.guildId,
        bossKey: input.choice.key,
        name: input.name.slice(0, 80),
        tier: input.choice.tier,
        maxHp,
        hp: maxHp,
        pool: input.choice.pool,
        endsAt: new Date(now + input.durationHours * 3_600_000),
        channelId: input.channelId,
      },
    });
    return { ok: true, fight };
  } catch (error: any) {
    if (error?.code === "P2002") return { ok: false, error: "active" };
    throw error;
  }
}

export async function getActiveFight(guildId: string): Promise<BossFight | null> {
  return prisma.bossFight.findFirst({ where: { guildId, status: "active" } });
}

export async function setFightMessage(
  fightId: string,
  channelId: string,
  messageId: string | null,
) {
  await prisma.bossFight.update({ where: { id: fightId }, data: { channelId, messageId } });
}

// ---- Damage ----

export interface DamageResult {
  /** What was taken off the boss (less than asked when the cap or the HP stood in the way). */
  applied: number;
  hp: number;
  /** All the damage of this member in this fight. */
  userTotal: number;
  finished: "won" | null;
}

/**
 * Add the damage of one member to a fight. One transaction under a lock on the fight: the damage is
 * cut to the HP that is left and to the cap of the member, and the hit that brings the HP to zero
 * also ends the fight, so a kill and a deadline can never both pay out.
 */
export async function applyDamage(input: {
  fightId: string;
  userId: string;
  damage: number;
  hits: number;
  cap: number;
}): Promise<DamageResult | null> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ hp: number }>>`
      SELECT "hp" FROM "BossFight"
      WHERE "id" = ${input.fightId} AND "status" = 'active' AND "endsAt" > now()
      FOR UPDATE`;
    if (rows.length === 0) return null;

    const hp = rows[0].hp;
    const existing = await tx.bossDamage.findUnique({
      where: { fightId_userId: { fightId: input.fightId, userId: input.userId } },
    });
    const have = existing?.damage ?? 0;
    const applied = Math.max(0, Math.min(input.damage, input.cap - have, hp));
    if (applied <= 0) return { applied: 0, hp, userTotal: have, finished: null };

    await tx.bossDamage.upsert({
      where: { fightId_userId: { fightId: input.fightId, userId: input.userId } },
      update: { damage: { increment: applied }, hits: { increment: input.hits } },
      create: { fightId: input.fightId, userId: input.userId, damage: applied, hits: input.hits },
    });

    const left = hp - applied;
    await tx.bossFight.update({
      where: { id: input.fightId },
      data: {
        hp: left,
        lastHitUserId: input.userId,
        ...(left === 0 ? { status: "won", endedAt: new Date() } : {}),
      },
    });
    return { applied, hp: left, userTotal: have + applied, finished: left === 0 ? "won" : null };
  });
}

export async function topDamage(fightId: string, limit: number) {
  return prisma.bossDamage.findMany({
    where: { fightId },
    orderBy: [{ damage: "desc" }, { userId: "asc" }],
    take: limit,
  });
}

export async function participants(fightId: string): Promise<number> {
  return prisma.bossDamage.count({ where: { fightId } });
}

export async function damageOf(fightId: string, userId: string): Promise<number> {
  const row = await prisma.bossDamage.findUnique({
    where: { fightId_userId: { fightId, userId } },
  });
  return row?.damage ?? 0;
}

// ---- Ending a fight ----

/** The fights whose time is up become `escaped`; one conditional statement, so a kill that came first wins. */
export async function expireDueFights(): Promise<Array<{ id: string; guildId: string }>> {
  return prisma.$queryRaw<Array<{ id: string; guildId: string }>>`
    UPDATE "BossFight" SET "status" = 'escaped', "endedAt" = now()
    WHERE "status" = 'active' AND "endsAt" <= now()
    RETURNING "id", "guildId"`;
}

/** End a fight without rewards. `false` when there was none running. */
export async function stopFight(guildId: string): Promise<BossFight | null> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    UPDATE "BossFight" SET "status" = 'stopped', "endedAt" = now()
    WHERE "guildId" = ${guildId} AND "status" = 'active'
    RETURNING "id"`;
  return rows[0] ? prisma.bossFight.findUnique({ where: { id: rows[0].id } }) : null;
}

/** Fights that ended but were not paid (the bot stopped in between). */
export async function unpaidFights(): Promise<BossFight[]> {
  return prisma.bossFight.findMany({
    where: { status: { in: ["won", "escaped"] }, rewardedAt: null },
    orderBy: { endedAt: "asc" },
    take: 50,
  });
}

export interface PaidReward {
  userId: string;
  damage: number;
  coins: number;
  shards: number;
  cores: number;
  xp: number;
  itemKey: string | null;
  level: number;
}

export type PayoutResult =
  | {
      ok: true;
      fight: BossFight;
      outcome: BossOutcome;
      rewards: PaidReward[];
      /** The best fighter of a won fight, who gets the role. */
      roleUserId: string | null;
      paid: number;
    }
  | { ok: false; error: "already" | "not_found" };

/**
 * Pay a finished fight: coins, materials, items and experience of every participant and the record
 * of it, all in one transaction. The first thing it does is the conditional `UPDATE` that sets
 * `rewardedAt`, so however many callers there are, one of them pays.
 */
export async function payoutFight(
  fightId: string,
  settings: BossSettings,
  roll: () => number = Math.random,
): Promise<PayoutResult> {
  return prisma.$transaction(
    async (tx): Promise<PayoutResult> => {
      const claimed = await tx.bossFight.updateMany({
        where: { id: fightId, status: { in: ["won", "escaped"] }, rewardedAt: null },
        data: { rewardedAt: new Date() },
      });
      if (claimed.count !== 1) return { ok: false, error: "already" };

      const fight = await tx.bossFight.findUnique({ where: { id: fightId } });
      if (!fight) return { ok: false, error: "not_found" };
      const outcome: BossOutcome = fight.status === "won" ? "won" : "escaped";
      const tier: BossTier = isBossTier(fight.tier) ? fight.tier : "light";

      const damages = await tx.bossDamage.findMany({ where: { fightId } });
      const total = damages.reduce((sum, row) => sum + row.damage, 0);
      const plan = planCoins({
        outcome,
        pool: fight.pool,
        maxHp: fight.maxHp,
        fighters: damages.map((row) => ({ userId: row.userId, damage: row.damage })),
        lastHitUserId: outcome === "won" ? fight.lastHitUserId : null,
        settings,
      });

      // Everybody is paid in the same order, so two payouts never wait for each other in a circle.
      const order = [...plan.eligible].sort((a, b) => (a.userId < b.userId ? -1 : 1));
      const worn = await tx.rpgItem.findMany({
        where: {
          guildId: fight.guildId,
          userId: { in: order.map((f) => f.userId) },
          equippedSlot: { not: null },
        },
      });

      const rewards: PaidReward[] = [];
      for (const fighter of order) {
        const gear = worn
          .filter((item) => item.userId === fighter.userId)
          .flatMap((item) => {
            const def = itemDef(item.key);
            return def ? [{ ...def, upgrade: item.upgrade }] : [];
          });
        const loot = planLoot({
          outcome,
          tier,
          share: total > 0 ? fighter.damage / total : 0,
          luck: characterStats(gear).luck,
          roll,
        });

        await lockMember(tx, fight.guildId, fighter.userId);

        let coins = plan.coins.get(fighter.userId) ?? 0;
        let itemKey: string | null = null;
        if (loot.itemRarity) {
          const key = pickItemKey(loot.itemRarity, roll);
          const given = await grantItem(tx, fight.guildId, fighter.userId, key);
          // A full inventory turns the item into the coins the armory would pay for it.
          if (given.ok) itemKey = key;
          else coins += itemFallbackCoins(loot.itemRarity);
        }

        // A wallet that cannot hold the coins is left as it was; the record says nothing was paid.
        if (!(await creditWallet(tx, fight.guildId, fighter.userId, coins))) coins = 0;

        await grantMaterial(
          tx,
          fight.guildId,
          fighter.userId,
          "shards" as MaterialKey,
          loot.shards,
        );
        await grantMaterial(tx, fight.guildId, fighter.userId, "cores" as MaterialKey, loot.cores);
        const level = (await grantXpIn(tx, fight.guildId, fighter.userId, loot.xp)).level;

        await tx.bossReward.create({
          data: {
            fightId,
            userId: fighter.userId,
            coins,
            shards: loot.shards,
            cores: loot.cores,
            xp: loot.xp,
            itemKey,
          },
        });
        rewards.push({
          userId: fighter.userId,
          damage: fighter.damage,
          coins,
          shards: loot.shards,
          cores: loot.cores,
          xp: loot.xp,
          itemKey,
          level,
        });
      }

      let roleUserId: string | null = null;
      if (outcome === "won" && settings.role_id && plan.eligible[0]) {
        roleUserId = plan.eligible[0].userId;
        const expiresAt = new Date(Date.now() + settings.role_days * 86_400_000);
        await tx.bossRoleGrant.upsert({
          where: {
            guildId_userId_roleId: {
              guildId: fight.guildId,
              userId: roleUserId,
              roleId: settings.role_id,
            },
          },
          update: { expiresAt },
          create: {
            guildId: fight.guildId,
            userId: roleUserId,
            roleId: settings.role_id,
            expiresAt,
          },
        });
      }

      const order2 = ranked(rewards.map((r) => ({ ...r })));
      return {
        ok: true,
        fight,
        outcome,
        rewards: order2,
        roleUserId,
        paid: rewards.reduce((sum, r) => sum + r.coins, 0),
      };
    },
    { timeout: 120_000, maxWait: 20_000 },
  );
}

// ---- Role grants ----

export async function dueRoleGrants(limit = 100) {
  return prisma.bossRoleGrant.findMany({ where: { expiresAt: { lte: new Date() } }, take: limit });
}

export async function deleteRoleGrant(id: string): Promise<void> {
  await prisma.bossRoleGrant.deleteMany({ where: { id } });
}

/** Take the share of the schedule slot: `true` for the one caller whose update changed the row. */
export async function claimScheduleSlot(guildId: string, slot: string): Promise<boolean> {
  const { count } = await prisma.guild.updateMany({
    where: { id: guildId, OR: [{ bossLastSlot: null }, { bossLastSlot: { not: slot } }] },
    data: { bossLastSlot: slot },
  });
  return count === 1;
}

export { BUILTIN_BOSSES, contributionCap };
