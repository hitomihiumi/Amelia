import { type Prisma, type RpgCharacter, type RpgItem } from "@prisma/client";
import { prisma } from "../../database/prisma";
import { type RpgSettings, normalizeRpgSettings } from "../../types/helpers/RpgSchema";
import { creditWallet, debitWallet } from "../wallet";
import {
  type ItemDef,
  type MaterialKey,
  MATERIALS,
  STARTER_ITEMS,
  type Slot,
  itemDef,
} from "./catalog";
import {
  RPG,
  type CharacterStats,
  applyXp,
  characterStats,
  levelCap,
  requiredLevel,
  sellPrice,
  upgradeCost,
} from "./rules";

export type Tx = Prisma.TransactionClient;

/** Thrown inside a transaction to undo everything it did so far. */
class Rollback<T> extends Error {
  constructor(public readonly result: T) {
    super("rollback");
  }
}

/** Run `work` in a transaction; returning a failure from `work` is not enough to undo it, throwing is. */
async function transact<T extends { ok: boolean }>(work: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await prisma.$transaction(work);
  } catch (error) {
    if (error instanceof Rollback) return error.result as T;
    throw error;
  }
}

/** One member's gear, level and materials change one at a time. */
export async function lockMember(tx: Tx, guildId: string, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rpg:${guildId}:${userId}`}))`;
}

export async function readRpgSettings(guildId: string): Promise<RpgSettings> {
  const row = await prisma.guild.findUnique({
    where: { id: guildId },
    select: { rpgSettings: true },
  });
  return normalizeRpgSettings(row?.rpgSettings);
}

export async function writeRpgSettings(guildId: string, settings: RpgSettings): Promise<void> {
  await prisma.guild.upsert({
    where: { id: guildId },
    update: { rpgSettings: settings as any },
    create: { id: guildId, rpgSettings: settings as any },
  });
}

/** The highest level the member can reach right now. */
export async function levelCapFor(
  db: Pick<typeof prisma, "guild" | "user">,
  guildId: string,
  userId: string,
): Promise<number> {
  const [guild, user] = await Promise.all([
    db.guild.findUnique({
      where: { id: guildId },
      select: { levelsEnabled: true, rpgSettings: true },
    }),
    db.user.findUnique({
      where: { userId_guildId: { userId, guildId } },
      select: { level: true },
    }),
  ]);
  const settings = normalizeRpgSettings(guild?.rpgSettings);
  return levelCap(user?.level ?? 1, guild?.levelsEnabled ?? false, settings.fallback_cap);
}

/** The character of a member, created on first use. */
export async function ensureCharacter(
  db: Pick<Tx, "rpgCharacter">,
  guildId: string,
  userId: string,
): Promise<RpgCharacter> {
  return db.rpgCharacter.upsert({
    where: { guildId_userId: { guildId, userId } },
    update: {},
    create: { guildId, userId },
  });
}

/**
 * Give experience (the bosses do) and level up as far as the cap allows. Experience gathered at the
 * cap is kept, so it pays off when the cap rises (`getSheet` settles it).
 */
export async function grantXp(
  guildId: string,
  userId: string,
  gained: number,
): Promise<{ level: number; xp: number; levelsGained: number }> {
  return prisma.$transaction((tx) => grantXpIn(tx, guildId, userId, gained));
}

/** `grantXp` inside the caller's transaction (the boss pays everybody in one). */
export async function grantXpIn(
  tx: Tx,
  guildId: string,
  userId: string,
  gained: number,
): Promise<{ level: number; xp: number; levelsGained: number }> {
  await lockMember(tx, guildId, userId);
  const cap = await levelCapFor(tx, guildId, userId);
  const character = await ensureCharacter(tx, guildId, userId);
  const next = applyXp(character.level, character.xp, gained, cap);
  if (next.level !== character.level || next.xp !== character.xp) {
    await tx.rpgCharacter.update({
      where: { id: character.id },
      data: { level: next.level, xp: next.xp },
    });
  }
  return next;
}

export interface Sheet {
  character: RpgCharacter;
  /** The highest level the member can reach right now. */
  cap: number;
  items: Array<RpgItem & { def: ItemDef }>;
  worn: Array<RpgItem & { def: ItemDef }>;
  materials: Record<MaterialKey, number>;
  wallet: number;
  stats: CharacterStats;
}

/** Everything the screens need about one member. Settles experience that waited for a higher cap. */
export async function getSheet(guildId: string, userId: string): Promise<Sheet> {
  const cap = await levelCapFor(prisma, guildId, userId);
  let character = await ensureCharacter(prisma, guildId, userId);

  if (character.level < cap) {
    const settled = await grantXp(guildId, userId, 0);
    character = { ...character, level: settled.level, xp: settled.xp };
  }

  const [rows, materialRows, user] = await Promise.all([
    prisma.rpgItem.findMany({ where: { guildId, userId }, orderBy: { createdAt: "asc" } }),
    prisma.rpgMaterial.findMany({ where: { guildId, userId } }),
    prisma.user.findUnique({
      where: { userId_guildId: { userId, guildId } },
      select: { wallet: true },
    }),
  ]);

  const items = rows.flatMap((row) => {
    const def = itemDef(row.key);
    return def ? [{ ...row, def }] : [];
  });
  const worn = items.filter((item) => item.equippedSlot);
  const materials = Object.fromEntries(MATERIALS.map((key) => [key, 0])) as Record<
    MaterialKey,
    number
  >;
  for (const row of materialRows) {
    if ((MATERIALS as readonly string[]).includes(row.key))
      materials[row.key as MaterialKey] = row.qty;
  }

  return {
    character,
    cap,
    items,
    worn,
    materials,
    wallet: user?.wallet ?? 0,
    stats: characterStats(worn.map((item) => ({ ...item.def, upgrade: item.upgrade }))),
  };
}

// ---- Gear ----

export type GrantResult = { ok: true; itemId: string } | { ok: false; error: "full" };

/** Put a piece of gear into the inventory (the bosses do). Runs inside the caller's transaction. */
export async function grantItem(
  tx: Tx,
  guildId: string,
  userId: string,
  key: string,
): Promise<GrantResult> {
  await lockMember(tx, guildId, userId);
  const owned = await tx.rpgItem.count({ where: { guildId, userId } });
  if (owned >= RPG.inventoryLimit) return { ok: false, error: "full" };
  const item = await tx.rpgItem.create({ data: { guildId, userId, key } });
  return { ok: true, itemId: item.id };
}

/** Add to a stack of materials, creating it when needed. */
export async function grantMaterial(
  tx: Tx,
  guildId: string,
  userId: string,
  key: MaterialKey,
  qty: number,
): Promise<void> {
  if (qty <= 0) return;
  await tx.$executeRaw`
    INSERT INTO "RpgMaterial" ("id", "guildId", "userId", "key", "qty")
    VALUES (${`m_${guildId}_${userId}_${key}`}, ${guildId}, ${userId}, ${key}, ${qty})
    ON CONFLICT ("guildId", "userId", "key")
    DO UPDATE SET "qty" = LEAST(2000000000, "RpgMaterial"."qty" + ${qty})`;
}

/** Take materials; one conditional `UPDATE`, so nothing can go below zero. */
async function spendMaterial(
  tx: Tx,
  guildId: string,
  userId: string,
  key: MaterialKey,
  qty: number,
): Promise<boolean> {
  if (qty <= 0) return true;
  const { count } = await tx.rpgMaterial.updateMany({
    where: { guildId, userId, key, qty: { gte: qty } },
    data: { qty: { decrement: qty } },
  });
  return count === 1;
}

export type BuyResult =
  | { ok: true; itemId: string; price: number }
  | { ok: false; error: "unknown" | "full" | "insufficient"; price?: number };

/** Buy a piece of starter gear in the armory. */
export async function buyStarter(
  guildId: string,
  userId: string,
  key: string,
  price: number,
): Promise<BuyResult> {
  if (!STARTER_ITEMS.some((item) => item.key === key)) return { ok: false, error: "unknown" };

  return transact(async (tx): Promise<BuyResult> => {
    await lockMember(tx, guildId, userId);
    await ensureCharacter(tx, guildId, userId);
    if ((await tx.rpgItem.count({ where: { guildId, userId } })) >= RPG.inventoryLimit) {
      throw new Rollback({ ok: false, error: "full" } as const);
    }
    if (!(await debitWallet(tx, guildId, userId, price))) {
      throw new Rollback({ ok: false, error: "insufficient", price } as const);
    }
    const item = await tx.rpgItem.create({ data: { guildId, userId, key } });
    return { ok: true, itemId: item.id, price };
  });
}

export type EquipResult =
  | { ok: true }
  | { ok: false; error: "not_found" | "level_too_low" | "busy"; required?: number };

/** Wear an item; the one worn in the same slot goes back to the inventory. */
export async function equipItem(
  guildId: string,
  userId: string,
  itemId: string,
): Promise<EquipResult> {
  return transact(async (tx): Promise<EquipResult> => {
    await lockMember(tx, guildId, userId);
    const item = await tx.rpgItem.findFirst({ where: { id: itemId, guildId, userId } });
    const def = item ? itemDef(item.key) : undefined;
    if (!item || !def) throw new Rollback({ ok: false, error: "not_found" } as const);
    if (item.equippedSlot) return { ok: true };

    const character = await ensureCharacter(tx, guildId, userId);
    const required = requiredLevel(def.rarity, item.upgrade);
    if (character.level < required) {
      throw new Rollback({ ok: false, error: "level_too_low", required } as const);
    }

    await tx.rpgItem.updateMany({
      where: { guildId, userId, equippedSlot: def.slot },
      data: { equippedSlot: null },
    });
    const { count } = await tx.rpgItem.updateMany({
      where: { id: item.id, guildId, userId, equippedSlot: null },
      data: { equippedSlot: def.slot },
    });
    if (count !== 1) throw new Rollback({ ok: false, error: "busy" } as const);
    return { ok: true };
  }).catch((error) => {
    // Two requests wearing different items of one slot at once: the unique index refuses the second.
    if (error?.code === "P2002") return { ok: false, error: "busy" } as EquipResult;
    throw error;
  });
}

export async function unequipItem(
  guildId: string,
  userId: string,
  itemId: string,
): Promise<boolean> {
  const { count } = await prisma.rpgItem.updateMany({
    where: { id: itemId, guildId, userId, equippedSlot: { not: null } },
    data: { equippedSlot: null },
  });
  return count === 1;
}

export type UpgradeResult =
  | { ok: true; upgrade: number; cost: ReturnType<typeof upgradeCost> }
  | {
      ok: false;
      error:
        | "not_found"
        | "max"
        | "level_too_low"
        | "insufficient_coins"
        | "insufficient_materials"
        | "busy";
      cost?: ReturnType<typeof upgradeCost>;
    };

/**
 * Upgrade an item by one level. The coins and the materials are spent and the level is raised in
 * one transaction, and the member is locked, so two clicks at once cost and give one upgrade.
 */
export async function upgradeItem(
  guildId: string,
  userId: string,
  itemId: string,
): Promise<UpgradeResult> {
  return transact(async (tx): Promise<UpgradeResult> => {
    await lockMember(tx, guildId, userId);
    const item = await tx.rpgItem.findFirst({ where: { id: itemId, guildId, userId } });
    const def = item ? itemDef(item.key) : undefined;
    if (!item || !def) throw new Rollback({ ok: false, error: "not_found" } as const);
    if (item.upgrade >= RPG.maxUpgrade) throw new Rollback({ ok: false, error: "max" } as const);

    const cost = upgradeCost(def.rarity, item.upgrade);
    const character = await ensureCharacter(tx, guildId, userId);
    if (character.level < cost.level) {
      throw new Rollback({ ok: false, error: "level_too_low", cost } as const);
    }
    if (!(await debitWallet(tx, guildId, userId, cost.coins))) {
      throw new Rollback({ ok: false, error: "insufficient_coins", cost } as const);
    }
    if (
      !(await spendMaterial(tx, guildId, userId, "shards", cost.shards)) ||
      !(await spendMaterial(tx, guildId, userId, "cores", cost.cores))
    ) {
      throw new Rollback({ ok: false, error: "insufficient_materials", cost } as const);
    }

    const { count } = await tx.rpgItem.updateMany({
      where: { id: item.id, guildId, userId, upgrade: item.upgrade },
      data: { upgrade: { increment: 1 } },
    });
    if (count !== 1) throw new Rollback({ ok: false, error: "busy" } as const);
    return { ok: true, upgrade: item.upgrade + 1, cost };
  });
}

export type SellResult =
  | { ok: true; price: number }
  | { ok: false; error: "not_found" | "equipped" | "overflow" };

/** Sell a piece of gear that is not worn to the armory. */
export async function sellItem(
  guildId: string,
  userId: string,
  itemId: string,
): Promise<SellResult> {
  return transact(async (tx): Promise<SellResult> => {
    await lockMember(tx, guildId, userId);
    const item = await tx.rpgItem.findFirst({ where: { id: itemId, guildId, userId } });
    const def = item ? itemDef(item.key) : undefined;
    if (!item || !def) throw new Rollback({ ok: false, error: "not_found" } as const);
    if (item.equippedSlot) throw new Rollback({ ok: false, error: "equipped" } as const);

    const { count } = await tx.rpgItem.deleteMany({
      where: { id: item.id, guildId, userId, equippedSlot: null },
    });
    if (count !== 1) throw new Rollback({ ok: false, error: "not_found" } as const);

    const price = sellPrice(def.rarity);
    if (!(await creditWallet(tx, guildId, userId, price))) {
      throw new Rollback({ ok: false, error: "overflow" } as const);
    }
    return { ok: true, price };
  });
}

export type { Slot };
